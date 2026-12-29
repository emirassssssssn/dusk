/**
 * A stand-in for the global hook of React DevTools, installed as Duskcord loads, before Discord's first module.
 *
 * React's renderer looks for `__REACT_DEVTOOLS_GLOBAL_HOOK__` once, while its module loads, and only a hook found
 * then gets its calls (checked in Discord 360.9, with React 19.2). React DevTools comes much later, from the computer
 * link. So the stand-in takes the renderer's calls from the start, and until React DevTools runs it only remembers
 * the renderers and which roots are on screen. While React DevTools runs, it passes the calls on to the real hook.
 *
 * React catches what a hook throws, and checks for each call whether the hook has it, so a call that the stand-in
 * lacks costs nothing. Loads at preinit, before any module of Discord: nothing here may import.
 */

export const HookKey = '__REACT_DEVTOOLS_GLOBAL_HOOK__'

/** Calls of the real hook of React DevTools that the stand-in passes on. */
export interface HookTarget {
    onCommitFiberRoot(
        id: number,
        root: unknown,
        priority?: unknown,
        didError?: boolean,
    ): void
    onCommitFiberUnmount(id: number, fiber: unknown): void
    onPostCommitFiberRoot(id: number, root: unknown): void
    setStrictMode(id: number, isStrict: boolean): void
}

/** Where the calls go: the real hook, with the ID that it gave each renderer, by the stand-in's ID. */
export interface Forwarding {
    hook: HookTarget
    ids: ReadonlyMap<number, number>
}

interface StandIn {
    readonly supportsFiber: true
    readonly isDisabled: false
    inject(renderer: object): number
    onCommitFiberRoot(
        id: number,
        root: unknown,
        priority?: unknown,
        didError?: boolean,
    ): void
    onCommitFiberUnmount?(id: number, fiber: unknown): void
    onPostCommitFiberRoot?(id: number, root: unknown): void
    setStrictMode?(id: number, isStrict: boolean): void
}

/**
 * What became of the stand-in:
 * - `missing`: not installed.
 * - `waiting`: installed, and no renderer came yet.
 * - `ready`: a renderer gave its calls.
 * - `taken`: the app already had a hook of React DevTools, so the stand-in stayed out.
 */
export type HookState = 'missing' | 'waiting' | 'ready' | 'taken'

let state: HookState = 'missing'
let standIn: StandIn | undefined
let lastId = 0
let forwarding: Forwarding | null = null
const renderers = new Map<number, object>()
const roots = new Map<number, Set<object>>()

export const getHookState = () => state

/** Renderers that gave their calls, by the stand-in's ID. */
export const getRenderers = (): ReadonlyMap<number, object> => renderers

/** Roots of a renderer that are on screen now. */
export const getRoots = (id: number): ReadonlySet<object> =>
    roots.get(id) ?? new Set()

/** Whether a root has something on screen, read the same way as the real hook does. */
function isMounted(root: unknown) {
    const current = (root as { current?: { memoizedState?: unknown } })?.current
    const memoized = current?.memoizedState as { element?: unknown } | null
    return memoized?.element != null
}

function track(id: number, root: unknown) {
    const mounted = roots.get(id)
    if (!mounted || typeof root !== 'object' || root === null) return

    if (isMounted(root)) mounted.add(root)
    else mounted.delete(root)
}

const realId = (id: number) => forwarding?.ids.get(id)

/** The calls that only matter while React DevTools runs, added then and taken away after. */
const Passed = {
    onCommitFiberUnmount(id: number, fiber: unknown) {
        const real = realId(id)
        if (real !== undefined)
            forwarding!.hook.onCommitFiberUnmount(real, fiber)
    },
    onPostCommitFiberRoot(id: number, root: unknown) {
        const real = realId(id)
        if (real !== undefined)
            forwarding!.hook.onPostCommitFiberRoot(real, root)
    },
    setStrictMode(id: number, isStrict: boolean) {
        const real = realId(id)
        if (real !== undefined) forwarding!.hook.setStrictMode(real, isStrict)
    },
}

function createStandIn(): StandIn {
    return {
        supportsFiber: true,
        isDisabled: false,
        inject(renderer: object) {
            const id = ++lastId
            renderers.set(id, renderer)
            roots.set(id, new Set())
            state = 'ready'
            return id
        },
        onCommitFiberRoot(id, root, priority, didError) {
            track(id, root)
            const real = realId(id)
            if (real !== undefined)
                forwarding!.hook.onCommitFiberRoot(
                    real,
                    root,
                    priority,
                    didError,
                )
        },
    }
}

type Scope = Record<string, unknown>

/** Installs the stand-in. Has to run before any module of Discord loads. */
export function installHook(scope: Scope = globalThis as Scope): HookState {
    if (state !== 'missing') return state
    if (scope[HookKey] !== undefined) {
        state = 'taken'
        return state
    }

    standIn = createStandIn()
    Object.defineProperty(scope, HookKey, {
        value: standIn,
        configurable: true,
        enumerable: false,
        writable: true,
    })
    state = 'waiting'
    return state
}

/** Whether the global still holds the stand-in. */
export const holdsStandIn = (scope: Scope = globalThis as Scope) =>
    standIn !== undefined && scope[HookKey] === standIn

/**
 * Takes the stand-in away from the global, as React DevTools installs its own hook only where none is. The
 * renderers keep calling the stand-in, which they took when they loaded.
 */
export function releaseGlobal(scope: Scope = globalThis as Scope) {
    if (holdsStandIn(scope)) delete scope[HookKey]
}

/** Puts the stand-in back on the global, when React DevTools couldn't install its own hook. */
export function restoreGlobal(scope: Scope = globalThis as Scope) {
    if (!standIn || scope[HookKey] !== undefined) return
    Object.defineProperty(scope, HookKey, {
        value: standIn,
        configurable: true,
        enumerable: false,
        writable: true,
    })
}

/** Passes the renderers' calls on to a real hook, or stops passing them with `null`. */
export function setForwarding(next: Forwarding | null) {
    forwarding = next
    if (!standIn) return

    const hook = standIn as unknown as Record<string, unknown>
    for (const [name, call] of Object.entries(Passed))
        if (next) hook[name] = call
        else delete hook[name]
}

/** Forgets everything, for tests. */
export function resetHook() {
    state = 'missing'
    standIn = undefined
    lastId = 0
    forwarding = null
    renderers.clear()
    roots.clear()
}
