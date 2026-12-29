/**
 * First aid for a page that a plugin broke. Turns the plugin off, so the page can draw again.
 * Only for plugins that the user installed. The plugin stays installed and can be turned on again.
 *
 * What it does without asking, it also takes back. A page that breaks again in the code of the plugin
 * that went off for it shows that turning it off was no use, so the plugin goes on again.
 */

import {
    disablePluginInActiveSlot,
    enablePluginInActiveSlot,
    getInternalPluginMeta,
    getPluginDependents,
    getRelinkableDependents,
    isPluginEnabledInActiveSlot,
    isPluginEssential,
    isPluginInternal,
    isPluginRequiredByUserInActiveSlot,
    isPluginStarted,
    pList,
    runPluginLate,
    stopPlugin,
} from '@duskcord/plugins/_'
import { showNotice, showToast } from '@duskcord/ui'
import { AidWindowMs, isSureReason, mayAidAt } from '~/crashes/analysis'
import { preferences } from '~/preferences'
import { t } from './messages'
import type { AnyPlugin } from '@duskcord/plugins/_'
import type { Suspect } from '~/crashes/analysis'

/** A plugin that first aid turned off, with how it was on before. */
export interface TurnedOff {
    id: string
    requiredByUser: boolean
}

export interface Aid {
    time: number
    /** The plugin that was the cause. */
    id: string
    name: string
    /**
     * Everything that went off: the cause, then the plugins that need it.
     * Each one comes after what it needs, so they turn on again in this order.
     */
    turnedOff: TurnedOff[]
    /** IDs of the plugins that only use what went off. They stopped with it and started again without it. */
    restarted: string[]
    /** Whether nobody was asked. */
    automatic: boolean
}

/** What first aid did by itself for a page that broke. */
export type AidOutcome =
    /** Nothing: the user does not want it, no try is left, or the plugin is not one to turn off. */
    | { kind: 'none' }
    /** The plugin went off, so the page can draw again. */
    | { kind: 'turned-off'; aid: Aid }
    /**
     * The plugin went off before and the page broke again in its code, so it is on again.
     * `waiting` has the names of the plugins that only run again after the next start of the app.
     */
    | { kind: 'undone'; aid: Aid; waiting: string[] }

/**
 * What {@link attemptFirstAid} is about to do, for the text of the page that waits for it.
 * `check` stands for a start of the app that did not read the switches of the user yet.
 */
export type AidPlan = 'turn-off' | 'undo' | 'check'

const NoticeId = 'duskcord-first-aid'
const NoticeDuration = 15_000
const UndoneNoticeDuration = 8_000

/** How long the switches of the user may take to load. They are read from a file right after the start. */
export const PreferencesPatienceMs = 2_000

/** First aid that takes longer than this gets the buttons that lead out of the wait. */
export const WayOutAfterMs = 4_000

/** How long a page waits for first aid before it shows everything that the user can do. */
export const AidPatienceMs = 12_000

/** What a page that broke does for {@link watchFirstAid}. */
export interface AidWatcher {
    /** Draws the page again, as its likely cause is off. */
    redraw(): void
    /** Shows the buttons that lead out of the wait, as first aid takes long. */
    showWayOut(): void
    /**
     * Ends the wait and shows everything that the user can do.
     *
     * @param outcome What first aid did. Missing if it still goes on, which can draw the page again later.
     */
    showPage(outcome?: AidOutcome): void
    /** Returns whether a button of the page is at work, which draws the page again by itself. */
    isActing(): boolean
}

const None: AidOutcome = { kind: 'none' }

/** When plugins were turned off without asking, in this run of the app. */
const automaticTimes: number[] = []
let lastAid: Aid | undefined
/** Plugins that are being turned off right now, by ID. */
const turningOff = new Map<string, Promise<Aid>>()
const turningOn = new Map<Aid, Promise<string[]>>()
/** First aid that is being taken back right now. */
const undoing = new Map<Aid, Promise<string[]>>()
/** Pages that drew again after first aid, with that first aid. */
const aided = new WeakMap<object, Aid>()
/**
 * Plugins that first aid does not turn off by itself anymore in this run of the app. It did so once,
 * or it turned them on again. Whoever has such a plugin on wants it on.
 */
const leftAlone = new Set<string>()
const listeners = new Set<(aid: Aid) => void>()

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Returns the plugin with {@link id} if first aid can turn it off: one that the user installed and that is on. */
export function findStoppablePlugin(id: string): AnyPlugin | undefined {
    const plugin = pList.get(id)
    if (!plugin) return

    const meta = getInternalPluginMeta(plugin)
    if (isPluginInternal(meta) || isPluginEssential(meta)) return

    return isPluginEnabledInActiveSlot(plugin) ? plugin : undefined
}

/**
 * Takes the one automatic try of this moment, if there is one left.
 * Two parts of the app that break together get one try between them.
 */
function claimAid() {
    const now = Date.now()
    if (!mayAidAt(automaticTimes, now)) return false

    automaticTimes.push(now)
    return true
}

/** Returns the last first aid if it was a moment ago and its plugin is still off. */
export function recentAid(): Aid | undefined {
    if (!lastAid || Date.now() - lastAid.time > AidWindowMs) return

    const plugin = pList.get(lastAid.id)
    return plugin && !isPluginEnabledInActiveSlot(plugin) ? lastAid : undefined
}

/**
 * Returns the first aid that {@link page} drew again after, if the page broke again right after it.
 * The plugin was likely not the cause then. Other pages that break in that moment have nothing to do with it.
 */
export function recentAidFor(page: object | undefined): Aid | undefined {
    const aid = page && aided.get(page)
    return aid && aid === recentAid() ? aid : undefined
}

/**
 * Returns the automatic first aid that did not help {@link page}.
 * The page drew again with the plugin off, and broke again in the code of that plugin right after.
 */
function unhelpfulAidFor(suspect: Suspect, page: object | undefined) {
    const aid = page && aided.get(page)
    // What the user asked for stays as it is
    if (!aid?.automatic || aid.id !== suspect.plugin) return

    return undoing.has(aid) || recentAidFor(page) ? aid : undefined
}

/**
 * Returns what {@link attemptFirstAid} would do as things are, or nothing.
 * Changes nothing, so a page can ask while it draws.
 */
export function planFirstAid(
    suspect: Suspect,
    page?: object,
): AidPlan | undefined {
    try {
        if (!isSureReason(suspect.reason)) return
        if (unhelpfulAidFor(suspect, page)) return 'undo'

        const id = suspect.plugin
        if (preferences.isLoaded && !preferences.get('turnOffBrokenPlugins'))
            return

        // A turn off that is under way takes every page with it. A new one needs a try.
        const canTurnOff =
            turningOff.has(id) ||
            (!leftAlone.has(id) &&
                findStoppablePlugin(id) !== undefined &&
                mayAidAt(automaticTimes, Date.now()))
        if (!canTurnOff) return

        // `attemptFirstAid` waits for the switches, and does nothing if the user turned this off
        return preferences.isLoaded ? 'turn-off' : 'check'
    } catch {
        return undefined
    }
}

/** Waits for the switches of the user, and returns whether they are there. */
async function arePreferencesLoaded() {
    if (preferences.isLoaded) return true

    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
        preferences.whenLoaded(),
        new Promise<void>(done => {
            timer = setTimeout(done, PreferencesPatienceMs)
        }),
    ])
    clearTimeout(timer)

    return preferences.isLoaded
}

/**
 * Does what first aid does by itself for a page that broke with {@link suspect} as the likely cause.
 * Never rejects.
 *
 * @param page What stands for the page, like the boundary that caught the error. The same value for the
 * same page lets first aid see that the page broke again.
 */
export async function attemptFirstAid(
    suspect: Suspect,
    page?: object,
): Promise<AidOutcome> {
    try {
        const id = suspect.plugin
        if (!isSureReason(suspect.reason)) return None

        const wasted = unhelpfulAidFor(suspect, page)
        if (wasted)
            return { kind: 'undone', aid: wasted, waiting: await undo(wasted) }

        // Without the choice of the user, nothing goes off
        if (!(await arePreferencesLoaded())) return None
        if (!preferences.get('turnOffBrokenPlugins')) return None

        // Another page that broke together with this one can be at it already
        let work = turningOff.get(id)
        if (!work) {
            if (leftAlone.has(id)) return None

            const plugin = findStoppablePlugin(id)
            if (!plugin || !claimAid()) return None

            work = startTurnOff(plugin, true)
        }

        const aid = await work
        if (page) aided.set(page, aid)

        return { kind: 'turned-off', aid }
    } catch {
        return None
    }
}

/**
 * Returns whether the first aid of another page turned the likely cause of {@link page} off, between the
 * drawing of the page and its own first aid. A page with a plan drew with the plugin on, so it draws again
 * like the pages that waited for that first aid.
 */
function wasAidedMeanwhile(
    suspect: Suspect,
    page: object | undefined,
    plan: AidPlan,
    outcome: AidOutcome,
) {
    // A page that broke again knows its first aid already
    if (plan === 'undo' || outcome.kind !== 'none') return false

    const aid = recentAid()
    if (!aid?.turnedOff.some(({ id }) => id === suspect.plugin)) return false

    if (page) aided.set(page, aid)
    return true
}

/**
 * Runs first aid for a page that broke, and tells the page what to show meanwhile and after.
 * Also draws the page again if another page turns its likely cause off.
 *
 * @param plan What {@link planFirstAid} gave when the page drew first.
 * @returns A function for the page to call when it goes away.
 */
export function watchFirstAid(
    suspect: Suspect,
    page: object | undefined,
    plan: AidPlan | undefined,
    watcher: AidWatcher,
) {
    let isGone = false
    let isWaiting = plan !== undefined
    const timers: ReturnType<typeof setTimeout>[] = []

    const stopListening = onAid(aid => {
        // A page that waits for its own first aid draws again when that is over
        if (isGone || isWaiting || watcher.isActing()) return
        if (aid.turnedOff.some(({ id }) => id === suspect.plugin))
            watcher.redraw()
    })

    if (plan) {
        timers.push(
            setTimeout(() => watcher.showWayOut(), WayOutAfterMs),
            setTimeout(() => watcher.showPage(), AidPatienceMs),
        )

        attemptFirstAid(suspect, page).then(outcome => {
            isWaiting = false
            if (isGone) return
            timers.forEach(clearTimeout)

            if (
                outcome.kind === 'turned-off' ||
                wasAidedMeanwhile(suspect, page, plan, outcome)
            )
                watcher.redraw()
            else watcher.showPage(outcome)
        })
    }

    return () => {
        isGone = true
        timers.forEach(clearTimeout)
        stopListening()
    }
}

/** Takes back first aid that did not help. Pages that broke together share the work. */
function undo(aid: Aid) {
    const running = undoing.get(aid)
    if (running) return running

    const work = turnOnAgain(aid)
        .then(
            waiting => {
                showNotice({
                    id: NoticeId,
                    kind: 'info',
                    title: t.undoneTitle(aid.name),
                    body: t.undoneBody,
                    duration: UndoneNoticeDuration,
                })
                return waiting
            },
            e => {
                showToast({
                    text: t.turnOnFailed(messageOf(e)),
                    kind: 'danger',
                })
                throw e
            },
        )
        .finally(() => {
            undoing.delete(aid)
        })
    undoing.set(aid, work)

    return work
}

/**
 * Runs {@link listener} after first aid turned a plugin off.
 *
 * @returns A function that stops it.
 */
function onAid(listener: (aid: Aid) => void) {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

/**
 * Turns {@link plugin} off, with the plugins that need it.
 * Two calls for the same plugin at once share the work.
 *
 * @param automatic Whether nobody was asked. Tells the user then, with a way back.
 * @param page The page that draws again after this, see {@link attemptFirstAid}.
 */
export async function turnOffPlugin(
    plugin: AnyPlugin,
    automatic: boolean,
    page?: object,
) {
    const aid = await startTurnOff(plugin, automatic)
    // Also the wish of the user now, if this joined a turn off that nobody asked for. So it stays.
    if (!automatic) aid.automatic = false
    if (page) aided.set(page, aid)

    return aid
}

function startTurnOff(plugin: AnyPlugin, automatic: boolean) {
    const { id } = plugin.manifest

    const running = turningOff.get(id)
    if (running) return running

    const work = turnOff(plugin, automatic).finally(() => {
        turningOff.delete(id)
    })
    turningOff.set(id, work)

    return work
}

const startedPlugins = () => [...pList.values()].filter(isPluginStarted)

/**
 * Returns {@link plugin} and the plugins that are on and can not run without it, which go off with it.
 * Each one comes after what it needs.
 */
function withDependents(plugin: AnyPlugin) {
    const found = new Set<AnyPlugin>()
    const find = (one: AnyPlugin) => {
        if (found.has(one)) return
        found.add(one)

        for (const dependent of getPluginDependents(one))
            if (isPluginEnabledInActiveSlot(dependent)) find(dependent)
    }
    find(plugin)

    const ordered: AnyPlugin[] = []
    const left = [...found]
    while (left.length) {
        const index = left.findIndex(one =>
            left.every(
                other => !one.manifest.dependencies?.[other.manifest.id],
            ),
        )
        // Plugins that need each other in a circle have no first one
        ordered.push(...left.splice(Math.max(index, 0), 1))
    }

    return ordered
}

/**
 * Starts the plugins of {@link ran} that stopped and are still on.
 * A plugin that stops takes the plugins that use it down too, and those can run without it.
 *
 * @returns IDs of the plugins that run again.
 */
async function startStopped(ran: readonly AnyPlugin[]) {
    const started: string[] = []

    for (const plugin of ran) {
        const { id } = plugin.manifest
        const isThere = () => pList.get(id) === plugin

        if (
            !isThere() ||
            !isPluginEnabledInActiveSlot(plugin) ||
            isPluginStarted(plugin)
        )
            continue

        try {
            await runPluginLate(plugin)
        } catch {
            // One that only starts with the app
        }

        if (isThere() && isPluginStarted(plugin)) started.push(id)
    }

    return started
}

async function turnOff(plugin: AnyPlugin, automatic: boolean) {
    const { id, name } = plugin.manifest

    const going = withDependents(plugin).map(
        (one): TurnedOff => ({
            id: one.manifest.id,
            requiredByUser: isPluginRequiredByUserInActiveSlot(one),
        }),
    )
    const ran = startedPlugins()

    let restarted: string[]
    try {
        await disablePluginInActiveSlot(plugin)
    } finally {
        // Also after a turn off that failed halfway, so that nothing stays stopped
        restarted = await startStopped(ran)
    }

    const turnedOff = going.filter(entry => {
        const other = pList.get(entry.id)
        return other && !isPluginEnabledInActiveSlot(other)
    })

    const aid: Aid = {
        time: Date.now(),
        id,
        name,
        turnedOff,
        restarted,
        automatic,
    }
    lastAid = aid

    const others = turnedOff.length - 1

    if (automatic) {
        // Once for each plugin. If it is on again after that, somebody wants it on.
        leftAlone.add(id)

        showNotice({
            id: NoticeId,
            kind: 'warning',
            title: t.turnedOffTitle(name),
            body:
                others > 0
                    ? t.turnedOffBodyWithOthers(others)
                    : t.turnedOffBody,
            duration: NoticeDuration,
            buttons: [
                {
                    text: t.turnOnAgainShort,
                    onPress() {
                        turnOnAgain(aid).then(tellWhoWaits, e =>
                            showToast({
                                text: t.turnOnFailed(messageOf(e)),
                                kind: 'danger',
                            }),
                        )
                    },
                },
                { text: t.gotIt },
            ],
        })
    }
    // The user asked for one plugin, and more went off
    else if (others > 0) showToast({ text: t.othersOffToo(others) })

    for (const listener of [...listeners])
        try {
            listener(aid)
        } catch {
            // A page that is gone
        }

    return aid
}

/**
 * Turns on again what {@link aid} turned off.
 * Two calls for the same first aid at once share the work.
 *
 * @returns Names of the plugins that are on again, but only run after the next start of the app.
 * @throws If the cause does not turn on, or fails to start. It is off then, and the first aid stands.
 */
export function turnOnAgain(aid: Aid) {
    const running = turningOn.get(aid)
    if (running) return running

    const work = turnOn(aid).finally(() => {
        turningOn.delete(aid)
    })
    turningOn.set(aid, work)

    return work
}

async function turnOn(aid: Aid) {
    // Whoever turns the plugin on again wants it on
    leftAlone.add(aid.id)

    const waiting: string[] = []
    const runs: AnyPlugin[] = []
    /** Names of the plugins that failed to start, by ID. */
    const failed = new Map<string, string>()

    for (const { id, requiredByUser } of aid.turnedOff) {
        const plugin = pList.get(id)
        if (!plugin) continue

        const { name, dependencies } = plugin.manifest

        // Can not run without a plugin that failed to start
        const lacks = [...failed.keys()].some(other => {
            const need = dependencies?.[other]
            return need !== undefined && !need.optional
        })
        if (lacks) {
            failed.set(id, name)
            continue
        }

        if (!isPluginEnabledInActiveSlot(plugin))
            await enablePluginInActiveSlot(plugin, requiredByUser)

        try {
            await runPluginLate(plugin)
        } catch {
            // Already started, or one that only starts with the app
        }

        // The plugin system turns a plugin off if its start fails
        if (!isPluginEnabledInActiveSlot(plugin)) failed.set(id, name)
        else if (isPluginStarted(plugin)) runs.push(plugin)
        else waiting.push(name)
    }

    const names = [...failed.values()].join(', ')
    if (failed.has(aid.id)) throw new Error(t.failedToStart(names))

    await linkAgain(aid, runs)

    if (names) showToast({ text: t.failedToStart(names), kind: 'danger' })
    if (lastAid === aid) lastAid = undefined

    return waiting
}

/**
 * Starts over the plugins that use what runs again. They started without it after the turn off,
 * and only take it up when they start. Never rejects, as the plugins of the first aid are on either way.
 */
async function linkAgain(aid: Aid, runs: readonly AnyPlugin[]) {
    try {
        const users = new Set<AnyPlugin>()
        for (const plugin of runs)
            for (const user of getRelinkableDependents(plugin))
                if (aid.restarted.includes(user.manifest.id)) users.add(user)

        if (!users.size) return

        const ran = startedPlugins()

        for (const user of users)
            try {
                await stopPlugin(user)
            } catch {
                // Stopped already, with a plugin that it uses or needs
            }

        await startStopped(ran)
    } catch {
        // They take it up when the app starts the next time
    }
}

/** Tells the user which plugins of {@link turnOnAgain} only run after the next start of the app. */
export function tellWhoWaits(waiting: readonly string[]) {
    if (waiting.length) showToast({ text: t.startsWithApp(waiting.join(', ')) })
}
