import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { FactoryScope } from '@duskcord/modules/metro/patches'

vi.mock('@duskcord/modules/metro/patches', () => ({
    addFactoryScope: () => () => {},
}))

type Fabric = typeof import('../fabric')

let fabric: Fabric

beforeEach(async () => {
    vi.resetModules()
    fabric = await import('../fabric')
})

function manager() {
    const calls: Record<string, ReturnType<typeof vi.fn>> = {}
    for (const name of [
        'createNode',
        'cloneNodeWithNewProps',
        'cloneNodeWithNewChildren',
        'cloneNodeWithNewChildrenAndProps',
        'createChildSet',
        'appendChild',
        'appendChildToSet',
        'completeRoot',
        'measure',
    ])
        calls[name] = vi.fn((...args: unknown[]) => [name, ...args])
    return calls
}

/** Runs factory scopes by hand. */
function scopes() {
    const active = new Set<FactoryScope>()
    const add = (scope: FactoryScope) => {
        active.add(scope)
        return () => void active.delete(scope)
    }
    const run = (factory: () => void) => {
        const entered = [...active]
        for (const scope of entered) scope.enter()
        try {
            factory()
        } finally {
            for (const scope of entered) scope.leave()
        }
    }
    return { add, run, active }
}

describe('installFabricHook', () => {
    test('swaps the global only while a module loads, until the renderer took the calls', () => {
        const real = manager()
        const target = { nativeFabricUIManager: real as unknown }
        const { add, run, active } = scopes()

        expect(fabric.installFabricHook(add, target)).toBe('waiting')
        expect(target.nativeFabricUIManager).toBe(real)

        // A module that reads one call
        run(() => {
            // No `expect` on the proxy itself, as printing it reads every key
            const proxy = target.nativeFabricUIManager as Record<
                string,
                unknown
            >
            expect(proxy === real).toBe(false)
            expect(proxy.measure === real.measure).toBe(true)
            expect(proxy.createNode === real.createNode).toBe(false)
        })
        expect(target.nativeFabricUIManager).toBe(real)
        expect(fabric.getFabricHookState()).toBe('waiting')

        // The renderer, which reads them all
        let taken: Record<string, (...args: unknown[]) => unknown> = {}
        run(() => {
            const proxy = target.nativeFabricUIManager as Record<string, never>
            taken = {
                createNode: proxy.createNode,
                cloneNodeWithNewProps: proxy.cloneNodeWithNewProps,
                cloneNodeWithNewChildren: proxy.cloneNodeWithNewChildren,
                cloneNodeWithNewChildrenAndProps:
                    proxy.cloneNodeWithNewChildrenAndProps,
                completeRoot: proxy.completeRoot,
            }
        })
        expect(fabric.getFabricHookState()).toBe('ready')
        expect(active.size).toBe(0)
        expect(target.nativeFabricUIManager).toBe(real)

        // Without an interceptor the calls go through
        expect(taken.createNode!(1, 'RCTView')).toStrictEqual([
            'createNode',
            1,
            'RCTView',
        ])

        // With one, it decides
        const afterCommit = vi.fn()
        fabric.setFabricInterceptor({
            createNode: (original, args) => [
                'mine',
                original.createNode(...args),
            ],
            cloneNodeWithNewProps: () => 'props',
            cloneNodeWithNewChildren: () => 'children',
            cloneNodeWithNewChildrenAndProps: () => 'both',
            afterCommit,
        })
        expect(taken.createNode!(2)).toStrictEqual(['mine', ['createNode', 2]])
        expect(taken.cloneNodeWithNewProps!()).toBe('props')
        expect(taken.cloneNodeWithNewChildren!()).toBe('children')
        expect(taken.cloneNodeWithNewChildrenAndProps!()).toBe('both')
        expect(taken.completeRoot!(7, 'set')).toStrictEqual([
            'completeRoot',
            7,
            'set',
        ])
        expect(afterCommit).toHaveBeenCalledWith(7)

        expect(fabric.getFabricCalls()?.appendChild).toBe(real.appendChild)
    })

    test('calls that several modules read add up to no renderer', () => {
        const real = manager()
        const target = { nativeFabricUIManager: real as unknown }
        const { add, run } = scopes()
        fabric.installFabricHook(add, target)

        const read: unknown[] = []
        run(() => {
            const proxy = target.nativeFabricUIManager as Record<string, never>
            read.push(proxy.createNode)
        })
        run(() => {
            const proxy = target.nativeFabricUIManager as Record<string, never>
            read.push(
                proxy.cloneNodeWithNewProps,
                proxy.cloneNodeWithNewChildren,
                proxy.cloneNodeWithNewChildrenAndProps,
                proxy.completeRoot,
            )
        })

        expect(read).toHaveLength(5)
        expect(fabric.getFabricHookState()).toBe('waiting')
    })

    test('a module that lists the keys is no renderer', () => {
        const real = manager()
        const target = { nativeFabricUIManager: real as unknown }
        const { add, run } = scopes()
        fabric.installFabricHook(add, target)

        run(() => {
            const proxy = target.nativeFabricUIManager as Record<
                string,
                unknown
            >
            for (const key of Object.keys(proxy)) void proxy[key]
        })
        expect(fabric.getFabricHookState()).toBe('waiting')
        expect(fabric.isFabricHookUsed()).toBe(false)

        let createNode: (...args: unknown[]) => unknown = () => {}
        run(() => {
            const proxy = target.nativeFabricUIManager as Record<string, never>
            for (const name of fabric.WrappedCalls) void proxy[name]
            createNode = proxy.createNode
        })
        expect(fabric.getFabricHookState()).toBe('ready')

        createNode(1)
        expect(fabric.isFabricHookUsed()).toBe(true)
    })

    test('an interceptor that throws after a commit does not break it', () => {
        const real = manager()
        const target = { nativeFabricUIManager: real as unknown }
        const { add, run } = scopes()
        fabric.installFabricHook(add, target)

        let completeRoot: (...args: unknown[]) => unknown = () => {}
        run(() => {
            const proxy = target.nativeFabricUIManager as Record<string, never>
            for (const name of fabric.WrappedCalls) void proxy[name]
            completeRoot = proxy.completeRoot
        })

        fabric.setFabricInterceptor({
            createNode: () => null,
            cloneNodeWithNewProps: () => null,
            cloneNodeWithNewChildren: () => null,
            cloneNodeWithNewChildrenAndProps: () => null,
            afterCommit() {
                throw new Error('broken')
            },
        })
        expect(completeRoot(1, 'set')).toStrictEqual(['completeRoot', 1, 'set'])
    })

    test('no calls until the renderer took them', () => {
        const target = { nativeFabricUIManager: manager() as unknown }
        fabric.installFabricHook(scopes().add, target)
        expect(fabric.getFabricCalls()).toBeNull()
    })

    test('an app without the new architecture', () => {
        expect(fabric.installFabricHook(scopes().add, {})).toBe('missing')

        const partial = Object.fromEntries(
            Object.entries(manager()).filter(
                ([name]) => name !== 'completeRoot',
            ),
        )
        expect(
            fabric.installFabricHook(scopes().add, {
                nativeFabricUIManager: partial,
            }),
        ).toBe('missing')
    })

    test('a global that cannot change', () => {
        const target = {}
        Object.defineProperty(target, 'nativeFabricUIManager', {
            value: manager(),
            writable: false,
            enumerable: true,
        })
        const { add, run, active } = scopes()
        expect(fabric.installFabricHook(add, target)).toBe('waiting')

        run(() => {})
        expect(fabric.getFabricHookState()).toBe('failed')
        expect(active.size).toBe(0)
    })

    test('installs once', () => {
        const target = { nativeFabricUIManager: manager() as unknown }
        const { add, active } = scopes()
        fabric.installFabricHook(add, target)
        expect(fabric.installFabricHook(add, target)).toBe('waiting')
        expect(active.size).toBe(1)
    })
})

describe('removeFabricHook', () => {
    test('takes the hook away before the renderer loads, for good', () => {
        const real = manager()
        const target = { nativeFabricUIManager: real as unknown }
        const { add, run, active } = scopes()
        fabric.installFabricHook(add, target)

        expect(fabric.removeFabricHook()).toBe('off')
        expect(active.size).toBe(0)
        run(() => {
            expect(target.nativeFabricUIManager === real).toBe(true)
        })
        expect(fabric.installFabricHook(add, target)).toBe('off')
        expect(active.size).toBe(0)
        expect(fabric.getFabricCalls()).toBeNull()
    })

    test('while a module loads, the global comes back and the hook never gets ready', () => {
        const real = manager()
        const target = { nativeFabricUIManager: real as unknown }
        const { add, run } = scopes()
        fabric.installFabricHook(add, target)

        run(() => {
            const proxy = target.nativeFabricUIManager as Record<string, never>
            fabric.removeFabricHook()
            for (const name of fabric.WrappedCalls) void proxy[name]
        })
        expect(target.nativeFabricUIManager).toBe(real)
        expect(fabric.getFabricHookState()).toBe('off')
    })

    test('an app without the hook gets none later either', () => {
        expect(fabric.installFabricHook(scopes().add, {})).toBe('missing')
        expect(fabric.removeFabricHook()).toBe('off')

        const { add, active } = scopes()
        expect(
            fabric.installFabricHook(add, { nativeFabricUIManager: manager() }),
        ).toBe('off')
        expect(active.size).toBe(0)
    })

    test('too late once the renderer took the calls', () => {
        const target = { nativeFabricUIManager: manager() as unknown }
        const { add, run } = scopes()
        fabric.installFabricHook(add, target)
        run(() => {
            const proxy = target.nativeFabricUIManager as Record<string, never>
            for (const name of fabric.WrappedCalls) void proxy[name]
        })
        expect(fabric.removeFabricHook()).toBe('ready')
    })
})
