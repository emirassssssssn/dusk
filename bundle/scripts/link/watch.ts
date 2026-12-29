import { watch as watchFolder } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, join, resolve, sep } from 'node:path'
import type { ComputerMessage, PhoneMessage } from './protocol'

/**
 * Plugins for the linked phone from their folders here, as they are written: `.watch plugins/my-plugin` builds the
 * plugin like the repository does and sends it, and again at each change of its folder. The phone runs it from
 * memory until the link ends.
 */

/** Changes that come this close together make one build. */
export const DebounceMs = 300

export interface BuiltDevPlugin {
    /** The manifest as the phone takes it: without what only the store uses. */
    manifest: Record<string, unknown> & { id: string; name: string }
    script: string
}

/**
 * What happens, for the terminal:
 * - `building` and `sent`: a build of the folder, and that it went to the phone.
 * - `waiting`: it was built while no phone is linked, so it goes once one links.
 * - `build-failed`: the build, or the sending, didn't work. `text` says why.
 * - `started` and `failed`: what the phone did with it.
 * - `stopped`: by the phone, as it was turned off there, or by this side.
 * - `unwatched`: the folder isn't watched anymore.
 */
export type WatchEvent =
    | { type: 'building'; dir: string }
    | { type: 'sent'; id: string; name: string; bytes: number }
    | { type: 'waiting'; id: string; name: string }
    | { type: 'build-failed'; dir: string; text: string }
    | { type: 'started'; id: string; text: string }
    | { type: 'failed'; id: string; text: string }
    | { type: 'stopped'; id: string; by: 'phone' | 'computer'; text: string }
    | { type: 'unwatched'; dir: string; id?: string }

/** The parts of a watcher of files that this uses. */
export interface FolderWatcher {
    close(): void
}

export type WatchFolder = (
    dir: string,
    onChange: (file: string | null) => void,
) => FolderWatcher

export interface PluginWatcherOptions {
    /** Sends a message to the phone, in pieces where it is long. Returns `false` when it can't go. */
    send(message: ComputerMessage): boolean
    report(event: WatchEvent): void
    build?: (dir: string) => Promise<BuiltDevPlugin>
    watch?: WatchFolder
    debounceMs?: number
}

/** Builds the plugin in {@link dir} like the repository does, with the same checks. */
export async function buildDevPlugin(dir: string): Promise<BuiltDevPlugin> {
    // Only once something is watched, as the build loads the compilers
    const { findEntry, ManifestFile } = await import(
        '../external-plugins/index'
    )
    const manifests: typeof import('../external-plugins/manifest') =
        await import('../external-plugins/manifest')
    const { buildPluginScript } = await import('../external-plugins/script')

    let manifest: unknown
    try {
        manifest = JSON.parse(await readFile(join(dir, ManifestFile), 'utf8'))
    } catch (error) {
        throw new Error(
            `Couldn't read ${ManifestFile}: ${(error as Error).message}`,
        )
    }
    manifests.validateManifest(manifest)

    const script = await buildPluginScript(await findEntry(dir))
    const { tags: _, screenshots: __, ...rest } = manifest
    return { manifest: rest, script }
}

/** Folders and files that no build reads, which change often: of git, editors and packages. */
function isIgnored(file: string | null) {
    if (!file) return false
    return file
        .split(/[\\/]/)
        .some(
            part =>
                part.startsWith('.') ||
                part === 'node_modules' ||
                part.endsWith('~'),
        )
}

const defaultWatch: WatchFolder = (dir, onChange) =>
    watchFolder(dir, { recursive: true }, (_, file) =>
        onChange(typeof file === 'string' ? file : null),
    )

interface Watched {
    dir: string
    /** ID of the plugin that the last build sent. */
    id?: string
    watcher?: FolderWatcher
    timer?: ReturnType<typeof setTimeout>
    building: boolean
    /** A change came while it built, so it builds again after. */
    again: boolean
}

export function createPluginWatcher({
    send,
    report,
    build = buildDevPlugin,
    watch = defaultWatch,
    debounceMs = DebounceMs,
}: PluginWatcherOptions) {
    const watched = new Map<string, Watched>()
    /** IDs that this side stopped, whose answer says so. */
    const stopping = new Set<string>()
    let isLinked = false

    const findById = (id: string) =>
        [...watched.values()].find(entry => entry.id === id)

    async function rebuild(entry: Watched) {
        if (entry.building) {
            entry.again = true
            return
        }
        entry.building = true
        entry.again = false
        report({ type: 'building', dir: entry.dir })

        try {
            const built = await build(entry.dir)
            if (watched.get(entry.dir) !== entry) return

            const { id, name } = built.manifest
            const other = findById(id)
            if (other && other !== entry)
                throw new Error(
                    `${other.dir} is watched with the same ID "${id}" already.`,
                )
            if (!isLinked) {
                entry.id = id
                report({ type: 'waiting', id, name })
                return
            }

            // The ID changed in the manifest, so the plugin of the old one stops
            if (entry.id && entry.id !== id) stopOnPhone(entry.id)
            entry.id = id

            const message = {
                type: 'plugin',
                manifest: built.manifest,
                script: built.script,
            } as const
            if (!send(message))
                throw new Error("Couldn't send it to the phone.")
            stopping.delete(id)
            report({
                type: 'sent',
                id,
                name,
                bytes: Buffer.byteLength(built.script),
            })
        } catch (error) {
            if (watched.get(entry.dir) === entry)
                report({
                    type: 'build-failed',
                    dir: entry.dir,
                    text:
                        error instanceof Error ? error.message : String(error),
                })
        } finally {
            entry.building = false
            if (entry.again && watched.get(entry.dir) === entry)
                void rebuild(entry)
        }
    }

    function schedule(entry: Watched) {
        clearTimeout(entry.timer)
        entry.timer = setTimeout(() => {
            entry.timer = undefined
            void rebuild(entry)
        }, debounceMs)
    }

    function stopOnPhone(id: string) {
        if (!isLinked) return
        stopping.add(id)
        if (!send({ type: 'plugin-stop', id })) stopping.delete(id)
    }

    /** Starts watching a folder, or builds it again at once when it is watched already. */
    function add(path: string) {
        const dir = resolve(path)
        const existing = watched.get(dir)
        if (existing) {
            void rebuild(existing)
            return
        }

        const entry: Watched = { dir, building: false, again: false }
        watched.set(dir, entry)
        try {
            entry.watcher = watch(dir, file => {
                if (!isIgnored(file)) schedule(entry)
            })
        } catch (error) {
            watched.delete(dir)
            report({
                type: 'build-failed',
                dir,
                text: `Couldn't watch the folder: ${(error as Error).message}`,
            })
            return
        }
        void rebuild(entry)
    }

    function end(entry: Watched) {
        watched.delete(entry.dir)
        clearTimeout(entry.timer)
        try {
            entry.watcher?.close()
        } catch {}
        if (entry.id) stopOnPhone(entry.id)
        report({ type: 'unwatched', dir: entry.dir, id: entry.id })
    }

    /** Stops watching: the folder or ID named, or every folder. Returns how many it stopped. */
    function remove(target = '') {
        const wanted = target.trim()
        const dir = wanted && resolve(wanted)
        const ended = [...watched.values()].filter(
            entry =>
                !wanted ||
                entry.id === wanted ||
                entry.dir === dir ||
                basename(entry.dir) === wanted ||
                entry.dir.endsWith(`${sep}${wanted}`),
        )
        for (const entry of ended) end(entry)
        return ended.length
    }

    return {
        add,
        remove,
        list: () => [...watched.values()].map(({ dir, id }) => ({ dir, id })),
        /** Takes a message of the phone about its plugins. */
        handle(message: PhoneMessage) {
            if (message.type !== 'plugin-state') return
            const { id, state } = message
            const text = typeof message.text === 'string' ? message.text : ''
            if (typeof id !== 'string') return

            if (state === 'started') report({ type: 'started', id, text })
            else if (state === 'failed') report({ type: 'failed', id, text })
            else if (state === 'stopped') {
                const by = stopping.delete(id) ? 'computer' : 'phone'
                // A plugin that isn't watched anymore said so already
                if (by === 'phone' || findById(id))
                    report({ type: 'stopped', id, by, text })
            }
        },
        /** A phone that runs plugins from here linked: it gets every watched plugin. */
        linked() {
            isLinked = true
            for (const entry of watched.values()) void rebuild(entry)
        },
        /** The link ended, which ends the plugins on the phone. They go again with the next link. */
        unlinked() {
            isLinked = false
            stopping.clear()
        },
        /** Stops watching everything, without telling the phone, as the link ends anyway. */
        close() {
            for (const entry of watched.values()) {
                clearTimeout(entry.timer)
                try {
                    entry.watcher?.close()
                } catch {}
            }
            watched.clear()
        },
    }
}

export type PluginWatcher = ReturnType<typeof createPluginWatcher>
