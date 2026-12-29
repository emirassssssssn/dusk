import { afterEach, describe, expect, test, vi } from 'vitest'
import {
    getHookState,
    getRenderers,
    getRoots,
    HookKey,
    holdsStandIn,
    installHook,
    releaseGlobal,
    resetHook,
    restoreGlobal,
    setForwarding,
} from '../hook'
import type { HookTarget } from '../hook'

type Scope = Record<string, unknown>

/** The calls of the hook that React's renderer makes, see `ReactFabric-prod.js`. */
interface RendererView {
    supportsFiber: boolean
    isDisabled: boolean
    inject(renderer: object): number
    onCommitFiberRoot(
        id: number,
        root: unknown,
        priority?: unknown,
        didError?: boolean,
    ): void
    onCommitFiberUnmount?: (id: number, fiber: unknown) => void
    onPostCommitFiberRoot?: (id: number, root: unknown) => void
    setStrictMode?: (id: number, isStrict: boolean) => void
}

const rootWith = (element: unknown) => ({
    current: { memoizedState: { element } },
})

function fakeTarget() {
    return {
        onCommitFiberRoot: vi.fn(),
        onCommitFiberUnmount: vi.fn(),
        onPostCommitFiberRoot: vi.fn(),
        setStrictMode: vi.fn(),
    } satisfies HookTarget
}

afterEach(() => {
    resetHook()
})

describe('installHook', () => {
    test('puts a hook on the global that React takes', () => {
        const scope: Scope = {}
        expect(getHookState()).toBe('missing')
        expect(installHook(scope)).toBe('waiting')

        const hook = scope[HookKey] as RendererView
        expect(hook.supportsFiber).toBe(true)
        expect(hook.isDisabled).toBe(false)
        expect(holdsStandIn(scope)).toBe(true)
        // Hidden from code that lists the globals
        expect(Object.keys(scope)).toEqual([])
    })

    test('stays out when the app has a hook already', () => {
        const own = { supportsFiber: true }
        const scope: Scope = { [HookKey]: own }
        expect(installHook(scope)).toBe('taken')
        expect(scope[HookKey]).toBe(own)
        expect(holdsStandIn(scope)).toBe(false)
    })

    test('installs once', () => {
        const first: Scope = {}
        installHook(first)
        const second: Scope = {}
        expect(installHook(second)).toBe('waiting')
        expect(second[HookKey]).toBeUndefined()
    })
})

describe('the stand-in', () => {
    test('remembers the renderers and the roots that are on screen', () => {
        const scope: Scope = {}
        installHook(scope)
        const hook = scope[HookKey] as RendererView
        const renderer = { version: '19.2.3' }

        const id = hook.inject(renderer)
        expect(getHookState()).toBe('ready')
        expect(getRenderers().get(id)).toBe(renderer)

        const shown = rootWith({})
        const gone = rootWith(null)
        hook.onCommitFiberRoot(id, shown)
        hook.onCommitFiberRoot(id, gone)
        expect([...getRoots(id)]).toEqual([shown])

        // A root that unmounts leaves
        shown.current.memoizedState.element = null
        hook.onCommitFiberRoot(id, shown)
        expect(getRoots(id).size).toBe(0)
    })

    test('takes calls of renderers that it never saw, and odd roots', () => {
        const scope: Scope = {}
        installHook(scope)
        const hook = scope[HookKey] as RendererView
        expect(() => hook.onCommitFiberRoot(9, rootWith({}))).not.toThrow()
        const id = hook.inject({})
        for (const root of [null, undefined, 3, {}, { current: null }])
            expect(() => hook.onCommitFiberRoot(id, root)).not.toThrow()
        expect(getRoots(id).size).toBe(0)
        expect(getRoots(9).size).toBe(0)
    })

    test('has only the calls that cost nothing until React DevTools runs', () => {
        const scope: Scope = {}
        installHook(scope)
        const hook = scope[HookKey] as RendererView
        expect(hook.onCommitFiberUnmount).toBeUndefined()
        expect(hook.onPostCommitFiberRoot).toBeUndefined()
        expect(hook.setStrictMode).toBeUndefined()
    })

    test('passes the calls on to the real hook while React DevTools runs', () => {
        const scope: Scope = {}
        installHook(scope)
        const hook = scope[HookKey] as RendererView
        const id = hook.inject({})
        const target = fakeTarget()

        setForwarding({ hook: target, ids: new Map([[id, 7]]) })
        const root = rootWith({})
        const fiber = {}
        hook.onCommitFiberRoot(id, root, 1, false)
        hook.onCommitFiberUnmount!(id, fiber)
        hook.onPostCommitFiberRoot!(id, root)
        hook.setStrictMode!(id, true)

        expect(target.onCommitFiberRoot).toHaveBeenCalledWith(7, root, 1, false)
        expect(target.onCommitFiberUnmount).toHaveBeenCalledWith(7, fiber)
        expect(target.onPostCommitFiberRoot).toHaveBeenCalledWith(7, root)
        expect(target.setStrictMode).toHaveBeenCalledWith(7, true)
        // It still follows the roots, for the next time
        expect(getRoots(id).has(root)).toBe(true)
    })

    test('passes nothing of a renderer that the real hook refused', () => {
        const scope: Scope = {}
        installHook(scope)
        const hook = scope[HookKey] as RendererView
        const id = hook.inject({})
        const target = fakeTarget()

        setForwarding({ hook: target, ids: new Map() })
        hook.onCommitFiberRoot(id, rootWith({}))
        hook.onCommitFiberUnmount!(id, {})
        hook.onPostCommitFiberRoot!(id, {})
        hook.setStrictMode!(id, false)
        expect(target.onCommitFiberRoot).not.toHaveBeenCalled()
        expect(target.onCommitFiberUnmount).not.toHaveBeenCalled()
        expect(target.onPostCommitFiberRoot).not.toHaveBeenCalled()
        expect(target.setStrictMode).not.toHaveBeenCalled()
    })

    test('stops passing them, and takes the calls away again', () => {
        const scope: Scope = {}
        installHook(scope)
        const hook = scope[HookKey] as RendererView
        const id = hook.inject({})
        const target = fakeTarget()

        setForwarding({ hook: target, ids: new Map([[id, 1]]) })
        setForwarding(null)
        hook.onCommitFiberRoot(id, rootWith({}))
        expect(target.onCommitFiberRoot).not.toHaveBeenCalled()
        expect(hook.onCommitFiberUnmount).toBeUndefined()
        expect(hook.setStrictMode).toBeUndefined()
    })
})

describe('the global', () => {
    test('makes way for the hook of React DevTools, and comes back', () => {
        const scope: Scope = {}
        installHook(scope)
        const standIn = scope[HookKey]

        releaseGlobal(scope)
        expect(HookKey in scope).toBe(false)
        expect(holdsStandIn(scope)).toBe(false)

        restoreGlobal(scope)
        expect(scope[HookKey]).toBe(standIn)
    })

    test("leaves a hook alone that isn't the stand-in", () => {
        const scope: Scope = {}
        installHook(scope)
        releaseGlobal(scope)
        const real = { renderers: new Map() }
        scope[HookKey] = real

        releaseGlobal(scope)
        restoreGlobal(scope)
        expect(scope[HookKey]).toBe(real)
    })

    test('changes nothing when the stand-in was never installed', () => {
        const own = {}
        const scope: Scope = { [HookKey]: own }
        installHook(scope)
        releaseGlobal(scope)
        restoreGlobal(scope)
        expect(scope[HookKey]).toBe(own)

        const empty: Scope = {}
        restoreGlobal(empty)
        expect(HookKey in empty).toBe(false)
    })
})
