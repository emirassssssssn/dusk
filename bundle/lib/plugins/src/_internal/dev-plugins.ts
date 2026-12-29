import { noop } from '@duskcord/utils/callback'
import { formatVersion } from '../utils'
import { PluginFlags } from './constants'
import { getLinkedDependents } from './dependencies'
import { pEmitter } from './emitter'
import { runPluginLate, stopPlugin } from './lifecycles'
import {
    ApiDependencyId,
    DiscordDependencyId,
    isReservedDependency,
    isValidRange,
    ManifestFormat,
    parseBundleVersion,
    ReservedDependencyIds,
    satisfiesRange,
    VersionRegex,
} from './manifest'
import {
    isPluginEnabled,
    isPluginFailed,
    isPluginInternal,
    isPluginStartable,
    isPluginStopped,
} from './predicates'
import {
    getInternalPluginMeta,
    pList,
    registerPlugin,
    unregisterPlugin,
} from './registry'
import { createOptionsFactory } from './script'
import {
    ActiveSlot,
    adoptSlotFlags,
    BootSlot,
    isDefaultsOnlyBoot,
} from './state'
import type {
    PluginDependencyConstraint,
    PluginLifecycles,
    PluginManifest,
    PluginOptions,
    PluginOptionsFactory,
} from '../types'
import type { AnyPlugin } from './types'

/**
 * Plugins from the computer link, while a plugin is written there.
 *
 * The computer builds a plugin from its folder and sends its manifest and its script, again at each change. The
 * plugin runs from memory: native never hears of it, so nothing of it stays after the link but its storage, which
 * keeps its settings from one run to the next. One with the ID of an installed plugin takes that one's place, which
 * comes back after it, as it was. Turning it off on the phone ends its run.
 */

/** Why a plugin from the computer can't run, in words for the computer. */
export class DevPluginError extends Error {
    override name = 'DevPluginError'
}

/**
 * Who ended a plugin's run from the computer:
 * - `computer`: the computer stopped it.
 * - `phone`: it was turned off or uninstalled on the phone, or an installed plugin with its ID came.
 * - `link`: the link ended.
 */
export type DevPluginEnd = 'computer' | 'phone' | 'link'

interface DevEntry {
    plugin: AnyPlugin
    /** The installed plugin whose place it took, to give back as it was. */
    original?: {
        manifest: PluginManifest
        lifecycles: PluginLifecycles<any>
        SettingsComponent: AnyPlugin['SettingsComponent']
        options: PluginOptions<any>
        optionsFactory?: PluginOptionsFactory<any>
        wasRunning: boolean
        /** Whether it had failed, so that it doesn't start until a reload, as before. */
        failed: boolean
    }
    /** Running dependents that its stops stopped too, to start again after it. */
    dependents: Set<AnyPlugin>
}

const entries = new Map<string, DevEntry>()
const endListeners = new Set<(id: string, by: DevPluginEnd) => void>()

/** IDs of the plugins that run from the computer now. */
export const getDevPluginIds = () => [...entries.keys()]

export const isDevPlugin = (plugin: AnyPlugin) =>
    getInternalPluginMeta(plugin).dev !== undefined

/** Listens for the end of a plugin's run from the computer. */
export function onDevPluginEnded(
    listener: (id: string, by: DevPluginEnd) => void,
) {
    endListeners.add(listener)
    return () => void endListeners.delete(listener)
}

const IdRegex = /^[a-zA-Z0-9.-]+$/

const isValidId = (id: unknown): id is string =>
    typeof id === 'string' &&
    IdRegex.test(id) &&
    !id.includes('..') &&
    !id.startsWith('.')

const isStringList = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every(item => typeof item === 'string')

/**
 * The manifest of a plugin from the computer, as native makes it for an installed one. The computer checked it with
 * the rules of the repository, so this only checks what the phone depends on.
 */
export function readDevManifest(raw: Record<string, unknown>): PluginManifest {
    const { format, id, name, version, description, author, contributors } = raw
    if (format !== ManifestFormat)
        throw new DevPluginError(`"format" must be ${ManifestFormat}`)
    if (!isValidId(id) || isReservedDependency(id))
        throw new DevPluginError(
            `"${String(id)}" is no ID that a plugin can have`,
        )
    if (typeof name !== 'string' || !name.trim())
        throw new DevPluginError('"name" is missing')
    if (typeof version !== 'string' || !VersionRegex.test(version))
        throw new DevPluginError('"version" must look like "1.2.0"')
    if (description !== undefined && typeof description !== 'string')
        throw new DevPluginError('"description" must be a text')
    if (author !== undefined && typeof author !== 'string')
        throw new DevPluginError('"author" must be a text')
    if (contributors !== undefined && !isStringList(contributors))
        throw new DevPluginError('"contributors" must be a list of texts')
    if (raw.icon !== undefined && typeof raw.icon !== 'string')
        throw new DevPluginError('"icon" must be a text')

    const given = raw.dependencies
    if (typeof given !== 'object' || given === null || Array.isArray(given))
        throw new DevPluginError('"dependencies" is missing')

    const dependencies: Record<string, PluginDependencyConstraint> = {}
    for (const [depId, value] of Object.entries(given)) {
        const dependency = (value ?? {}) as Record<string, unknown>
        const range = dependency.version ?? '*'
        if (typeof range !== 'string' || !isValidRange(range))
            throw new DevPluginError(
                `Dependency "${depId}" must have a version like "*" or ">=1.0 <2"`,
            )
        dependencies[depId] = {
            version: range.trim(),
            optional: dependency.optional === true,
        }
    }
    for (const reserved of ReservedDependencyIds)
        if (!dependencies[reserved])
            throw new DevPluginError(`"dependencies" must hold "${reserved}"`)

    return {
        format: ManifestFormat,
        id,
        name,
        description: description ?? '',
        author: author ?? '',
        contributors: contributors ?? [],
        icon: typeof raw.icon === 'string' ? raw.icon : undefined,
        dependencies,
        version: parseBundleVersion(version),
    }
}

/** What a reserved dependency is, in words of the refusal. */
const ReservedNames: Record<string, string> = {
    [ApiDependencyId]: 'the plugin API, and Duskcord on the phone has',
    [DiscordDependencyId]: 'Discord, and the phone has',
}

/**
 * Refuses a plugin whose dependencies the phone doesn't have, as native refuses to install it. The reserved ones are
 * plugins of native too, which carry the versions of the plugin API and of Discord.
 */
function checkDependencies(manifest: PluginManifest) {
    for (const [depId, { version: range = '*', optional }] of Object.entries(
        manifest.dependencies ?? {},
    )) {
        const dependency = pList.get(depId)
        const reserved = ReservedNames[depId]

        if (reserved) {
            if (
                dependency &&
                !satisfiesRange(range, dependency.manifest.version)
            )
                throw new DevPluginError(
                    `It needs version ${range} of ${reserved} ${formatVersion(dependency.manifest.version)}.`,
                )
            continue
        }
        if (optional) continue

        if (!dependency || !isPluginEnabled(dependency))
            throw new DevPluginError(
                `It needs the plugin "${depId}", which isn't on, or isn't installed, on the phone.`,
            )
        if (!satisfiesRange(range, dependency.manifest.version))
            throw new DevPluginError(
                `It needs version ${range} of the plugin "${depId}", which has ${formatVersion(dependency.manifest.version)} on the phone.`,
            )
    }
}

/** Puts code in the place of the plugin's, which runs at its next start. */
function setCode(
    plugin: AnyPlugin,
    manifest: PluginManifest,
    factory: PluginOptionsFactory<any>,
) {
    const meta = getInternalPluginMeta(plugin)
    ;(plugin as { manifest: PluginManifest }).manifest = manifest
    plugin.lifecycles.preInit = undefined
    plugin.lifecycles.init = undefined
    plugin.lifecycles.start = undefined
    plugin.lifecycles.stop = undefined
    plugin.SettingsComponent = undefined
    meta.options = {}
    meta.optionsFactory = factory
    // The flag that the last code's error set, as this is new code
    adoptSlotFlags(BootSlot, manifest.id, meta.flags & ~PluginFlags.Failed)
    pEmitter.emit('metadataUpdate', plugin)
}

/** Longest start of a plugin from the computer. A longer one would hold up its next code and the end of the link. */
export const MaxDevStartTime = 15_000

/**
 * Starts the plugin. Returns why it failed: the plugin's own error, else why it couldn't start. An error that the
 * plugin only reported leaves it running, so that one shows in the console only. A start that doesn't end in
 * {@link MaxDevStartTime} is stopped, which leaves the plugin waiting for a reload, as its start may still go on.
 */
async function run({ plugin }: DevEntry): Promise<unknown> {
    // A start gives the plugin a new list of errors, so the errors of an earlier run aren't this one's
    const earlier = plugin.errors
    const ownError = () =>
        plugin.errors === earlier ? undefined : plugin.errors[0]

    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<'timeout'>(resolve => {
        timer = setTimeout(() => resolve('timeout'), MaxDevStartTime)
    })
    try {
        if (
            (await Promise.race([runPluginLate(plugin), timeout])) === 'timeout'
        ) {
            // Stops it while it still starts, which undoes what it did so far
            if (!isPluginStopped(plugin)) await stopPlugin(plugin).catch(noop)
            return new DevPluginError(
                `Its start didn't end in ${MaxDevStartTime / 1000} seconds, so it was stopped. Restart Discord before you run it again.`,
            )
        }
    } catch (error) {
        return ownError() ?? error
    } finally {
        clearTimeout(timer)
    }
    if (isPluginFailed(plugin))
        return ownError() ?? new DevPluginError("The plugin didn't start.")
}

/** Keeps the running dependents that a stop of the plugin stops too, with theirs. */
function noteDependents(entry: DevEntry) {
    const visit = (plugin: AnyPlugin) => {
        for (const dependent of getLinkedDependents(plugin))
            if (!entry.dependents.has(dependent)) {
                entry.dependents.add(dependent)
                visit(dependent)
            }
    }
    visit(entry.plugin)
}

/** Starts again the dependents that stops of the plugin stopped, as far as they can start. */
async function restartDependents(entry: DevEntry) {
    for (const dependent of [...entry.dependents]) {
        if (
            pList.get(dependent.manifest.id) === dependent &&
            isPluginStopped(dependent) &&
            isPluginStartable(dependent)
        )
            await runPluginLate(dependent).catch(noop)
        if (
            pList.get(dependent.manifest.id) !== dependent ||
            !isPluginStopped(dependent)
        )
            entry.dependents.delete(dependent)
    }
}

/** Takes the place of an installed plugin. */
function replace(plugin: AnyPlugin): DevEntry {
    const meta = getInternalPluginMeta(plugin)
    const { id } = plugin.manifest
    if (isPluginInternal(meta))
        throw new DevPluginError(
            `"${id}" is a plugin of Duskcord itself, so a plugin from the computer can't take its place.`,
        )
    if (!isPluginEnabled(plugin))
        throw new DevPluginError(
            `The plugin "${id}" is installed on the phone and turned off. Turn it on or uninstall it, then try again.`,
        )

    return {
        plugin,
        original: {
            manifest: plugin.manifest,
            lifecycles: { ...plugin.lifecycles },
            SettingsComponent: plugin.SettingsComponent,
            options: meta.options,
            optionsFactory: meta.optionsFactory,
            wasRunning: !isPluginStopped(plugin),
            failed: isPluginFailed(plugin),
        },
        dependents: new Set(),
    }
}

/** Registers a plugin that the phone hasn't got, for this run of the app only. */
function create(
    manifest: PluginManifest,
    factory: PluginOptionsFactory<any>,
): DevEntry {
    registerPlugin(manifest, factory, PluginFlags.Enabled)
    const plugin = pList.get(manifest.id)!
    // Flags of this run only, as native never hears of the plugin
    adoptSlotFlags(ActiveSlot, manifest.id, PluginFlags.Enabled)
    adoptSlotFlags(BootSlot, manifest.id, PluginFlags.Enabled)
    return { plugin, dependents: new Set() }
}

/** What runs for each ID, one after another, as each run waits for the plugin to stop and start. */
const queues = new Map<string, Promise<unknown>>()
/** IDs whose task runs now. */
const busy = new Set<string>()

function serial<T>(id: string, task: () => Promise<T>): Promise<T> {
    const result = (queues.get(id) ?? Promise.resolve()).then(async () => {
        busy.add(id)
        try {
            return await task()
        } finally {
            busy.delete(id)
        }
    })
    const settled = result.catch(noop)
    queues.set(id, settled)
    settled.then(() => {
        if (queues.get(id) === settled) queues.delete(id)
    })
    return result
}

export interface DevPluginRun {
    /** Whether it took the place of an installed plugin. */
    replaced: boolean
    /** Why it didn't start, `undefined` once it started. */
    error?: unknown
}

function startEntry(id: string, entry: DevEntry) {
    entries.set(id, entry)
    getInternalPluginMeta(entry.plugin).dev = {
        replaced: entry.original !== undefined,
        end(waitForTask = false) {
            const done = endDevPlugin(id, 'phone')
            // A plugin that turns itself off while it starts would wait for itself
            return busy.has(id) && !waitForTask ? Promise.resolve() : done
        },
    }
    pEmitter.emit('metadataUpdate', entry.plugin)
}

/**
 * Runs a plugin from the computer, or runs it again with new code: stops it, puts in the new code and starts it.
 * Rejects with {@link DevPluginError} for one that can't run on the phone.
 */
export function runDevPlugin(
    raw: Record<string, unknown>,
    script: string,
): Promise<DevPluginRun> {
    let manifest: PluginManifest
    try {
        if (isDefaultsOnlyBoot)
            throw new DevPluginError(
                'Discord runs with the default plugins of Duskcord only now. Restart Discord, then try again.',
            )
        manifest = readDevManifest(raw)
    } catch (error) {
        return Promise.reject(error)
    }
    const { id } = manifest
    const factory = createOptionsFactory(id, script)

    return serial(id, async () => {
        checkDependencies(manifest)

        let entry = entries.get(id)
        if (!entry) {
            const installed = pList.get(id)
            if (!installed) {
                entry = create(manifest, factory)
                startEntry(id, entry)
                const error = await run(entry)
                return error === undefined
                    ? { replaced: false }
                    : { replaced: false, error }
            }
            entry = replace(installed)
            startEntry(id, entry)
        }

        const { plugin } = entry
        noteDependents(entry)
        if (!isPluginStopped(plugin)) await stopPlugin(plugin)
        setCode(plugin, manifest, factory)
        const error = await run(entry)
        if (error === undefined) await restartDependents(entry)
        const replaced = entry.original !== undefined
        return error === undefined ? { replaced } : { replaced, error }
    })
}

/** Stops the plugin, and unregisters it or gives back the installed plugin whose place it took. */
async function end(id: string, by: DevPluginEnd) {
    const entry = entries.get(id)
    if (!entry) return
    entries.delete(id)

    const { plugin, original } = entry
    const meta = getInternalPluginMeta(plugin)

    // Still from the computer while it stops, so that native hears nothing of what its last stop does
    if (original) noteDependents(entry)
    try {
        if (!isPluginStopped(plugin)) await stopPlugin(plugin)
    } catch {}
    meta.dev = undefined

    if (!original) unregisterPlugin(plugin)
    else {
        ;(plugin as { manifest: PluginManifest }).manifest = original.manifest
        Object.assign(plugin.lifecycles, original.lifecycles)
        plugin.SettingsComponent = original.SettingsComponent
        meta.options = original.options
        meta.optionsFactory = original.optionsFactory
        adoptSlotFlags(
            BootSlot,
            id,
            original.failed
                ? meta.flags | PluginFlags.Failed
                : meta.flags & ~PluginFlags.Failed,
        )
        pEmitter.emit('metadataUpdate', plugin)

        if (
            original.wasRunning &&
            by !== 'phone' &&
            isPluginStartable(plugin)
        ) {
            await runPluginLate(plugin).catch(noop)
            if (!isPluginStopped(plugin)) await restartDependents(entry)
        }
    }

    for (const listener of endListeners)
        try {
            listener(id, by)
        } catch {}
}

/**
 * Ends a plugin's run from the computer, after the task that runs for it now. The installed plugin whose place it took
 * starts again if it ran before, unless the phone turned it off.
 */
export function endDevPlugin(id: string, by: DevPluginEnd): Promise<void> {
    return serial(id, () => end(id, by))
}

/** Ends every plugin's run from the computer, as the link ended. */
export async function endDevPlugins(by: DevPluginEnd = 'link') {
    const ids = new Set([...entries.keys(), ...queues.keys()])
    await Promise.all([...ids].map(id => endDevPlugin(id, by)))
}
