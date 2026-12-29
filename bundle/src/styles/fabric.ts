/**
 * Hands React's calls that make native parts to the style engine.
 *
 * React Native's renderer reads `createNode`, the clone calls and `completeRoot` from `nativeFabricUIManager` once,
 * while its module loads (checked in Discord 360.9). So the global is swapped for a proxy only while a module of
 * Discord loads, until the renderer took the wrapped calls. The native side reads the same global when a screen
 * starts and expects its own object there, which is why the swap never outlives a module's load.
 *
 * Loads at preinit, before any module of Discord: nothing here may import React or the engine.
 */

import { addFactoryScope } from '@duskcord/modules/metro/patches'

type Call = (...args: unknown[]) => unknown

/** Calls of `nativeFabricUIManager` that React uses to make native parts and put them on screen */
export interface FabricCalls {
    createNode: Call
    cloneNodeWithNewProps: Call
    cloneNodeWithNewChildren: Call
    cloneNodeWithNewChildrenAndProps: Call
    createChildSet: Call
    appendChild: Call
    appendChildToSet: Call
    completeRoot: Call
}

/** Calls that the renderer gets wrapped */
export const WrappedCalls = [
    'createNode',
    'cloneNodeWithNewProps',
    'cloneNodeWithNewChildren',
    'cloneNodeWithNewChildrenAndProps',
    'completeRoot',
] as const satisfies readonly (keyof FabricCalls)[]

type WrappedCall = (typeof WrappedCalls)[number]

const AllCalls = [
    ...WrappedCalls,
    'createChildSet',
    'appendChild',
    'appendChildToSet',
] as const satisfies readonly (keyof FabricCalls)[]

/** Takes the calls that make or change a part, with the original calls, so it can make the part itself. */
export type FabricInterceptor = {
    [K in Exclude<WrappedCall, 'completeRoot'>]: (
        original: FabricCalls,
        args: unknown[],
    ) => unknown
} & {
    /** Runs after React put a new tree on screen */
    afterCommit?(rootTag: unknown): void
}

/**
 * What became of the hook:
 * - `waiting`: installed, and React's renderer has not loaded yet.
 * - `ready`: the renderer took the wrapped calls.
 * - `missing`: the app has no `nativeFabricUIManager`, the new architecture of React Native.
 * - `failed`: the global couldn't be swapped.
 * - `off`: taken away for recovery mode before the renderer loaded.
 */
export type FabricHookState = 'waiting' | 'ready' | 'missing' | 'failed' | 'off'

let state: FabricHookState = 'missing'
/** Takes the hook's scope away from the loads of modules */
let removeScope: (() => void) | undefined
let original: FabricCalls | null = null
let interceptor: FabricInterceptor | null = null
/** Whether React made a part through the wrapped calls, which proves that the renderer took them */
let isUsed = false

export const getFabricHookState = () => state
export const isFabricHookUsed = () => isUsed

/** Original calls, for parts that the engine puts on screen itself. `null` until the renderer took the hook. */
export const getFabricCalls = () => (state === 'ready' ? original : null)

/** Sets what takes the calls, or `null` to pass them to React Native unchanged. */
export function setFabricInterceptor(next: FabricInterceptor | null) {
    interceptor = next
}

function wrap(calls: FabricCalls): Record<WrappedCall, Call> {
    return {
        createNode: (...args) => {
            isUsed = true
            return interceptor
                ? interceptor.createNode(calls, args)
                : calls.createNode(...args)
        },
        cloneNodeWithNewProps: (...args) =>
            interceptor
                ? interceptor.cloneNodeWithNewProps(calls, args)
                : calls.cloneNodeWithNewProps(...args),
        cloneNodeWithNewChildren: (...args) =>
            interceptor
                ? interceptor.cloneNodeWithNewChildren(calls, args)
                : calls.cloneNodeWithNewChildren(...args),
        cloneNodeWithNewChildrenAndProps: (...args) =>
            interceptor
                ? interceptor.cloneNodeWithNewChildrenAndProps(calls, args)
                : calls.cloneNodeWithNewChildrenAndProps(...args),
        completeRoot(...args) {
            const result = calls.completeRoot(...args)
            try {
                interceptor?.afterCommit?.(args[0])
            } catch {}
            return result
        },
    }
}

type Global = { nativeFabricUIManager?: unknown }

/**
 * Installs the hook. Has to run before any module of Discord loads.
 *
 * @param scopes Runs code around each module's load, {@link addFactoryScope} by default.
 */
export function installFabricHook(
    scopes: typeof addFactoryScope = addFactoryScope,
    target: Global = globalThis as Global,
): FabricHookState {
    if (state !== 'missing') return state

    let real: Record<string, unknown>
    let calls: FabricCalls
    try {
        const manager = target.nativeFabricUIManager
        if (typeof manager !== 'object' || manager === null) return state
        real = manager as Record<string, unknown>

        const found: Partial<Record<keyof FabricCalls, unknown>> = {}
        for (const name of AllCalls) {
            const call = real[name]
            if (typeof call !== 'function') return state
            found[name] = call
        }
        calls = found as FabricCalls
    } catch {
        return (state = 'failed')
    }

    original = calls
    const wrapped = wrap(calls)
    /** Wrapped calls read during the load that runs now */
    const taken = new Set<string>()
    /** Whether the load that runs now listed the keys, which reads every call but is no renderer */
    let isListed = false

    const proxy = new Proxy(real, {
        get(object, key) {
            if (typeof key === 'string' && Object.hasOwn(wrapped, key)) {
                taken.add(key)
                return wrapped[key as WrappedCall]
            }
            return object[key as string]
        },
        ownKeys(object) {
            isListed = true
            return Reflect.ownKeys(object)
        },
    })

    const remove = scopes({
        enter() {
            taken.clear()
            isListed = false
            try {
                target.nativeFabricUIManager = proxy
            } catch {
                remove()
                state = 'failed'
            }
        },
        leave() {
            if (state === 'failed') return

            target.nativeFabricUIManager = real
            // Taken away while the module loaded
            if (state !== 'waiting') return
            // The renderer reads all of them while it loads. Another module may read one.
            if (!isListed && WrappedCalls.every(name => taken.has(name))) {
                remove()
                state = 'ready'
            }
        },
    })

    removeScope = remove
    return (state = 'waiting')
}

/**
 * Takes the hook away before the renderer took the calls, for recovery mode, so React Native keeps its own calls and
 * no later install runs. Too late once the renderer took them: they pass the calls on then, as recovery mode starts
 * no engine.
 */
export function removeFabricHook(): FabricHookState {
    if (state === 'waiting' || state === 'missing') {
        removeScope?.()
        removeScope = undefined
        state = 'off'
    }
    return state
}
