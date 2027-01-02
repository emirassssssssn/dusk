import { describe } from '../env/console'
import { hostLog, LogLevel } from '../host'
import { callApp } from '../native/app'

/**
 * Phoenix's own screens, as far as the app tells about them.
 *
 * Phoenix draws its screens from its Rust core, where no script reaches. The app reads what the core tells its Java
 * side, and answers here: which views have a name that Discord gave them, what is around a view, and what the user
 * does with one. It also takes views of Duskcord into such a screen (see `Surface.setPlace`), hides views of Phoenix,
 * and hands the core a press as if the user did it. See `PhoenixScreens.kt`.
 *
 * Every number of a view is one of Phoenix. Phoenix starts its views anew at times, and then every number from
 * before means nothing. {@link epoch} counts these times.
 */

/** A view of Phoenix. Nothing of what it shows is told. */
export interface ViewInfo {
    id: number
    kind: string
    /** The view that it hangs in, if it hangs in one. */
    parent?: number
    /** The name that Discord gave it, such as `composer.gift`. */
    name?: string
    hidden: boolean
    /** A list that only holds the rows on screen. */
    windowed: boolean
    children: number[]
}

/** How much goes with a hidden view: the view alone, the nameless views around it that hold nothing else, or its window. */
export type Reach = 'view' | 'wrappers' | 'window'

export interface HideRule {
    /** A name, or the start of names with a `*` at its end. */
    name: string
    reach?: Reach
    /**
     * For a view that a script looks at before the user sees it: the view comes hidden, and shows by itself after
     * this many milliseconds unless {@link decide} said what to do with it.
     */
    holdMs?: number
}

export interface EventRule {
    /**
     * Phoenix's name of the event, such as `press` or `rowLongPress`. Phoenix's core hears all of them as well, but
     * not a `rowDoubleTap` on a message, see {@link passTap}.
     */
    kind: string
    /** The names of the views. The events of rows, and the text and the caret of the message box need none. */
    names?: readonly string[]
}

export interface ViewEvent {
    kind: string
    id: number
    name: string | null
    /** The numbers of the event, the text of the message box, or the row of a list with the id of its message. */
    data: Record<string, unknown>
}

export interface Watcher {
    /** Names, or starts of names with a `*` at their end. */
    readonly names: readonly string[]
    /** A view with one of the names came, or went. */
    changed?(id: number, name: string, came: boolean): void
    /** Everything that one change of the screen brought was told. */
    settled?(): void
    /** The view around all of Phoenix's screens came, or another one is it now, see {@link rootView}. */
    rooted?(): void
    /** Phoenix started its views anew. */
    reset?(): void
    /** Scripts can't change Phoenix's screens anymore, until Discord starts again. */
    stopped?(): void
}

type Listener = { rules: readonly EventRule[]; heard(event: ViewEvent): void }

let asked = false
let on = false
let currentEpoch = 0

/** The views with a watched name, as far as the app told. */
const known = new Map<number, string>()

const watchers = new Set<Watcher>()
const listeners = new Set<Listener>()
const hidden = new Map<object, readonly HideRule[]>()

let toldNames = ''
let toldEvents = ''
let toldHides = ''

function report(what: string, error: unknown) {
    hostLog(LogLevel.Error, `${what}: ${describe(error)}`)
}

function ask() {
    if (asked) return
    asked = true

    const state = callApp<{ on?: boolean; epoch?: number }>('views.state')
    on = state?.on === true
    currentEpoch = typeof state?.epoch === 'number' ? state.epoch : 0
}

/** Whether scripts can change Phoenix's own screens. */
export function screensOn(): boolean {
    ask()
    return on
}

/** Which time of Phoenix's views it is. A place for a graft names it, see `GraftPlace`. */
export function epoch(): number {
    ask()
    return currentEpoch
}

function matches(pattern: string, name: string): boolean {
    return pattern.endsWith('*')
        ? name.startsWith(pattern.slice(0, -1))
        : name === pattern
}

const wants = (watcher: Watcher, name: string) =>
    watcher.names.some(pattern => matches(pattern, name))

/** Whether a rule is for the event: its kind, and the name of its view if the rule names views. */
function takes(rule: EventRule, event: ViewEvent): boolean {
    if (rule.kind !== event.kind) return false
    if (!rule.names?.length) return true

    const { name } = event
    return name !== null && rule.names.some(pattern => matches(pattern, name))
}

function safely(what: string, run: () => void) {
    try {
        run()
    } catch (error) {
        report(what, error)
    }
}

/** Tells the app every name that a watcher wants, and takes the views that have one now. */
function tellNames(added?: Watcher) {
    const names = [...new Set([...watchers].flatMap(watcher => watcher.names))]
    const text = JSON.stringify(names)
    if (text === toldNames && !added) return
    toldNames = text

    const now = new Map<number, string>()
    for (const entry of callApp<Array<[number, string]>>(
        'views.watch',
        names,
    ) ?? [])
        if (typeof entry?.[0] === 'number' && typeof entry[1] === 'string')
            now.set(entry[0], entry[1])

    const told = new Set<Watcher>()
    const tell = (id: number, name: string, came: boolean) => {
        for (const watcher of [...watchers]) {
            // The new one hears of every view, the others of what is new to them
            if (watcher === added || !wants(watcher, name)) continue
            told.add(watcher)
            safely('A watcher of views failed', () =>
                watcher.changed?.(id, name, came),
            )
        }
    }

    for (const [id, name] of [...known])
        if (now.get(id) !== name) {
            known.delete(id)
            tell(id, name, false)
        }
    for (const [id, name] of now)
        if (!known.has(id)) {
            known.set(id, name)
            tell(id, name, true)
        }

    if (added) {
        for (const [id, name] of known)
            if (wants(added, name))
                safely('A watcher of views failed', () =>
                    added.changed?.(id, name, true),
                )
        told.add(added)
    }
    for (const watcher of told)
        safely('A watcher of views failed', () => watcher.settled?.())
}

/**
 * Hears of the views with certain names: the ones that are there now, and each one that comes or goes later.
 * Returns a function that ends it.
 */
export function watch(watcher: Watcher): () => void {
    if (!screensOn()) return () => {}

    watchers.add(watcher)
    tellNames(watcher)
    return () => {
        if (watchers.delete(watcher) && on) tellNames()
    }
}

function tellEvents() {
    const rules = [...listeners].flatMap(listener =>
        listener.rules.map(rule => ({
            e: rule.kind,
            ...(rule.names?.length && { n: [...rule.names] }),
        })),
    )
    const text = JSON.stringify(rules)
    if (text === toldEvents) return
    toldEvents = text
    callApp('views.listen', rules)
}

/** Hears what the user does with views of Phoenix. Returns a function that ends it. */
export function listen(
    rules: readonly EventRule[],
    heard: (event: ViewEvent) => void,
): () => void {
    if (!screensOn()) return () => {}

    const listener: Listener = { rules, heard }
    listeners.add(listener)
    tellEvents()
    return () => {
        if (listeners.delete(listener) && on) tellEvents()
    }
}

function tellHides() {
    const rules: Array<{ n: string; r: Reach; h?: number }> = []
    const seen = new Set<string>()
    for (const list of hidden.values())
        for (const rule of list) {
            const spec = {
                n: rule.name,
                r: rule.reach ?? 'wrappers',
                ...(rule.holdMs && { h: rule.holdMs }),
            }
            const key = JSON.stringify(spec)
            if (seen.has(key)) continue
            seen.add(key)
            rules.push(spec)
        }

    const text = JSON.stringify(rules)
    if (text === toldHides) return
    toldHides = text
    callApp('views.hide', rules)
}

/**
 * The views of Phoenix that `owner` wants hidden, in place of the ones it named before. A view stays hidden while
 * any owner names it.
 */
export function hide(owner: object, rules: readonly HideRule[]) {
    if (!screensOn()) return

    if (rules.length) hidden.set(owner, rules)
    else if (!hidden.delete(owner)) return
    tellHides()
}

/** Decides about a view that came hidden for a script, see {@link HideRule.holdMs}: it shows, or it stays hidden. */
export function decide(id: number, show: boolean): boolean {
    return screensOn() && callApp<boolean>('views.decide', id, show) === true
}

interface RawView {
    i: number
    k: string
    p?: number
    n?: string
    h?: boolean
    w?: boolean
    c?: number[]
}

function toInfo(raw: RawView): ViewInfo {
    return {
        id: raw.i,
        kind: raw.k,
        ...(typeof raw.p === 'number' && { parent: raw.p }),
        ...(typeof raw.n === 'string' && { name: raw.n }),
        hidden: raw.h === true,
        windowed: raw.w === true,
        children: Array.isArray(raw.c) ? raw.c : [],
    }
}

function infos(raw: unknown): ViewInfo[] {
    return Array.isArray(raw)
        ? raw
              .filter(
                  (entry): entry is RawView =>
                      typeof entry?.i === 'number' &&
                      typeof entry.k === 'string',
              )
              .map(toInfo)
        : []
}

/** The view that holds all of Phoenix's screens. What is added at its end shows above everything. */
export function rootView(): number | undefined {
    if (!screensOn()) return undefined

    const root = callApp<{ root?: number }>('views.state')?.root
    return typeof root === 'number' ? root : undefined
}

/** The view and what is inside it, this many levels down, each view before the ones inside it. */
export function below(id: number, depth: number): ViewInfo[] {
    return screensOn() ? infos(callApp('views.describe', id, depth)) : []
}

/** The view and the views around it, from the view outward, at most this many steps. */
export function above(id: number, steps: number): ViewInfo[] {
    return screensOn() ? infos(callApp('views.path', id, steps)) : []
}

/** Presses a view of Phoenix, as if the user did. The view has to have this name still. */
export function press(id: number, name: string): boolean {
    return (
        screensOn() &&
        callApp<boolean>('views.send', id, name, 'press') === true
    )
}

/** Closes a window of Phoenix, such as a sheet, as if the user did. */
export function dismiss(id: number, name: string | null): boolean {
    return (
        screensOn() &&
        callApp<boolean>('views.send', id, name, 'dismiss') === true
    )
}

/**
 * Hands Phoenix's core the double tap on a message of this list that a listener just heard: as it was, or as if the
 * user had held the message. Each goes once, and only right after the double tap.
 */
export function passTap(list: number, asHold: boolean): boolean {
    return (
        screensOn() && callApp<boolean>('views.passTap', list, asHold) === true
    )
}

/** Puts a text into Phoenix's message box, as if the user typed it, with the caret at this place or at its end. */
export function setText(
    id: number,
    text: string,
    caret: number = text.length,
): boolean {
    return (
        screensOn() && callApp<boolean>('views.text', id, text, caret) === true
    )
}

/** Puts the caret into Phoenix's message box, which opens the keyboard. */
export function focusBox(id: number): boolean {
    return screensOn() && callApp<boolean>('views.focus', id) === true
}

/** The text of Phoenix's message box, as far as the app saw it. */
export function textOf(id: number): string | undefined {
    if (!screensOn()) return undefined

    const text = callApp<string>('views.textOf', id)
    return typeof text === 'string' ? text : undefined
}

/**
 * Writes the kinds and names of the views around one to Duskcord's log, for when a plugin finds no place on a
 * screen. Nothing that a view shows is written. The label says what was looked for, in small letters.
 */
export function note(id: number, label: string): boolean {
    return screensOn() && callApp<boolean>('views.note', id, label) === true
}

/** The views with this name that are on screen. Only for names that a watcher asked for. */
export function viewsNamed(name: string): number[] {
    const out: number[] = []
    for (const [id, has] of known) if (has === name) out.push(id)
    return out
}

/** The name of a view, if it has one that a watcher asked for. */
export function nameOf(id: number): string | undefined {
    return known.get(id)
}

type Item =
    | [kind: '+', id: number, name: string]
    | [kind: '-', id: number, name: string]
    | [
          kind: 'e',
          event: string,
          id: number,
          name: string | null,
          data: Record<string, unknown> | null,
      ]
    | [kind: 'o']
    | [kind: 'r', epoch: number]
    | [kind: 'x']

/** What the app tells about Phoenix's screens: names that came and went, events, and a new start of Phoenix's views. */
export function receiveViews(items: unknown) {
    if (!Array.isArray(items) || !asked) return

    const told = new Set<Watcher>()
    const tell = (id: number, name: string, came: boolean) => {
        for (const watcher of [...watchers]) {
            if (!wants(watcher, name)) continue
            told.add(watcher)
            safely('A watcher of views failed', () =>
                watcher.changed?.(id, name, came),
            )
        }
    }

    for (const item of items as Item[]) {
        if (!Array.isArray(item)) continue

        switch (item[0]) {
            case '+':
                known.set(item[1], item[2])
                tell(item[1], item[2], true)
                break
            case '-':
                if (known.get(item[1]) !== item[2]) break
                known.delete(item[1])
                tell(item[1], item[2], false)
                break
            case 'e': {
                const event: ViewEvent = {
                    kind: item[1],
                    id: item[2],
                    name: item[3] ?? null,
                    data: item[4] ?? {},
                }
                // The app tells an event that any listener asked for. Each one hears its own.
                for (const listener of [...listeners])
                    if (listener.rules.some(rule => takes(rule, event)))
                        safely('A listener of views failed', () =>
                            listener.heard(event),
                        )
                break
            }
            case 'o':
                for (const watcher of [...watchers])
                    safely('A watcher of views failed', () =>
                        watcher.rooted?.(),
                    )
                break
            case 'r':
                currentEpoch = item[1]
                known.clear()
                // The app keeps the names, the events and the hidden views that were asked for
                for (const watcher of [...watchers]) {
                    told.add(watcher)
                    safely('A watcher of views failed', () => watcher.reset?.())
                }
                break
            case 'x':
                on = false
                known.clear()
                for (const watcher of [...watchers])
                    safely('A watcher of views failed', () =>
                        watcher.stopped?.(),
                    )
                watchers.clear()
                listeners.clear()
                hidden.clear()
                return
        }
    }

    for (const watcher of told)
        safely('A watcher of views failed', () => watcher.settled?.())
}
