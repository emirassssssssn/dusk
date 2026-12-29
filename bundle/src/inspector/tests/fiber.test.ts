import { describe, expect, test } from 'vitest'
import {
    describeType,
    FiberTag,
    findAppFibers,
    findCurrentFiber,
    getFiberKind,
    getFiberName,
    getHostFibers,
    getInstanceFiber,
    getNativeTag,
    getPath,
    getProps,
    getShadowNode,
    isFiber,
} from '../fiber'
import { fiber, host, link } from './fibers'
import type { Fiber } from '../fiber'

function pair(a: Fiber, b: Fiber) {
    a.alternate = b
    b.alternate = a
}

/** Two copies of root, child and leaf, with the root pointing to `current`. */
function twoTrees(current: 'a' | 'b') {
    const rootA = fiber(FiberTag.HostRoot)
    const rootB = fiber(FiberTag.HostRoot)
    const childA = fiber(FiberTag.Function, function Child() {})
    const childB = fiber(FiberTag.Function, childA.type)
    const leafA = host('RCTView')
    const leafB = host('RCTView')

    link(rootA, childA)
    link(childA, leafA)
    link(rootB, childB)
    link(childB, leafB)
    pair(rootA, rootB)
    pair(childA, childB)
    pair(leafA, leafB)

    const fiberRoot = { current: current === 'a' ? rootA : rootB }
    rootA.stateNode = fiberRoot
    rootB.stateNode = fiberRoot

    return { leafA, leafB }
}

describe('findCurrentFiber', () => {
    test('gives back a fiber without a second copy', () => {
        const only = host('RCTView')
        expect(findCurrentFiber(only)).toBe(only)
    })

    test('finds the copy on screen from either copy', () => {
        const a = twoTrees('a')
        expect(findCurrentFiber(a.leafA)).toBe(a.leafA)
        expect(findCurrentFiber(a.leafB)).toBe(a.leafA)

        const b = twoTrees('b')
        expect(findCurrentFiber(b.leafA)).toBe(b.leafB)
        expect(findCurrentFiber(b.leafB)).toBe(b.leafB)
    })

    test('reads the shared child after React skipped work', () => {
        const parent = fiber(FiberTag.Function, function Parent() {})
        const parentCopy = fiber(FiberTag.Function, parent.type)
        const shown = host('RCTView')
        const old = host('RCTView')
        pair(parent, parentCopy)
        pair(shown, old)

        // Both parents point to the same child, which points back to the first parent
        link(parent, shown)
        parentCopy.child = shown
        old.return = parent

        expect(findCurrentFiber(old)).toBe(shown)
        expect(findCurrentFiber(shown)).toBe(shown)
    })

    test('steps over a parent without a copy, as under a hidden Suspense', () => {
        const { leafA, leafB } = twoTrees('b')
        const plain = fiber(FiberTag.Fragment)

        // A fragment without a copy between the child and the leaves
        const childA = leafA.return!
        const childB = leafB.return!
        link(childA, plain)
        link(plain, leafA)
        childB.child = plain
        leafB.return = plain

        // Like React, the root decides, as both copies share the fragment
        expect(findCurrentFiber(leafA)).toBe(leafB)
    })

    test('gives the fiber back for a broken tree', () => {
        const a = host('RCTView')
        const b = host('RCTView')
        pair(a, b)
        a.return = fiber(FiberTag.Function, function Lost() {})
        b.return = fiber(FiberTag.Function, function Gone() {})
        pair(a.return, b.return)

        expect(findCurrentFiber(a)).toBe(a)
        expect(findCurrentFiber(b)).toBe(b)
    })

    test('gives the fiber back when a field throws', () => {
        const broken = host('RCTView')
        Object.defineProperty(broken, 'alternate', {
            get() {
                throw new Error('no')
            },
        })
        expect(findCurrentFiber(broken)).toBe(broken)
    })
})

describe('names', () => {
    function Avatar() {}
    class Card {}
    const named = Object.assign(() => {}, { displayName: 'Shown' })

    test('names each kind of fiber', () => {
        expect(getFiberName(host('RCTView'))).toBe('View')
        expect(getFiberName(host('RCTText'))).toBe('Text')
        expect(getFiberName(host('DCDChatList'))).toBe('DCDChatList')
        expect(getFiberName(fiber(FiberTag.Function, Avatar))).toBe('Avatar')
        expect(getFiberName(fiber(FiberTag.Class, Card))).toBe('Card')
        expect(getFiberName(fiber(FiberTag.Function, named))).toBe('Shown')
        expect(getFiberName(fiber(FiberTag.Function, () => {}))).toBe(
            'Anonymous',
        )
        expect(
            getFiberName(fiber(FiberTag.ForwardRef, { render: Avatar })),
        ).toBe('Avatar')
        expect(
            getFiberName(fiber(FiberTag.Memo, { type: { render: Avatar } })),
        ).toBe('Avatar')
        expect(
            getFiberName(
                fiber(FiberTag.SimpleMemo, Avatar, {
                    elementType: { type: Avatar, displayName: 'Memoed' },
                }),
            ),
        ).toBe('Memoed')
        expect(getFiberName(fiber(FiberTag.Suspense))).toBe('Suspense')
        expect(getFiberName(fiber(FiberTag.Activity))).toBe('Activity')
    })

    test('names contexts of React 18 and 19', () => {
        const context = { displayName: 'Theme' }
        expect(getFiberName(fiber(FiberTag.ContextProvider, context))).toBe(
            'Theme.Provider',
        )
        expect(
            getFiberName(
                fiber(FiberTag.ContextProvider, { _context: context }),
            ),
        ).toBe('Theme.Provider')
        expect(
            getFiberName(
                fiber(FiberTag.ContextConsumer, { _context: context }),
            ),
        ).toBe('Theme.Consumer')
        expect(getFiberName(fiber(FiberTag.ContextProvider, {}))).toBe(
            'Context.Provider',
        )
    })

    test('leaves out fibers that only React needs', () => {
        for (const tag of [
            FiberTag.HostRoot,
            FiberTag.HostText,
            FiberTag.Fragment,
            FiberTag.Mode,
            FiberTag.Offscreen,
        ])
            expect(getFiberName(fiber(tag))).toBeNull()
    })

    test('gives no name for a type that throws', () => {
        const type = new Proxy(function Hidden() {}, {
            get() {
                throw new Error('no')
            },
        })
        expect(getFiberName(fiber(FiberTag.Function, type))).toBe('Anonymous')
    })

    test('describes types of elements', () => {
        expect(describeType('RCTImageView')).toBe('Image')
        expect(describeType({ render: { type: Avatar } })).toBe('Avatar')
        expect(describeType({})).toBeUndefined()
        expect(describeType(null)).toBeUndefined()
    })

    test('tells kinds apart', () => {
        expect(getFiberKind(host('RCTView'))).toBe('host')
        expect(getFiberKind(fiber(FiberTag.Function))).toBe('function')
        expect(getFiberKind(fiber(FiberTag.Class))).toBe('class')
        expect(getFiberKind(fiber(FiberTag.ForwardRef))).toBe('forwardRef')
        expect(getFiberKind(fiber(FiberTag.Memo))).toBe('memo')
        expect(getFiberKind(fiber(FiberTag.SimpleMemo))).toBe('memo')
        expect(getFiberKind(fiber(FiberTag.ContextProvider))).toBe('context')
        expect(getFiberKind(fiber(FiberTag.Suspense))).toBe('other')
    })
})

describe('getPath', () => {
    test('lists the named fibers from the root down', () => {
        const root = fiber(FiberTag.HostRoot)
        const app = fiber(FiberTag.Function, function App() {})
        const group = fiber(FiberTag.Fragment)
        const view = host('RCTView')
        const text = host('RCTText')
        link(root, app)
        link(app, group)
        link(group, view)
        link(view, text)

        expect(getPath(text).map(getFiberName)).toEqual(['App', 'View', 'Text'])
    })
})

describe('getHostFibers', () => {
    test('finds the nearest host parts in drawing order', () => {
        const top = fiber(FiberTag.Function, function Top() {})
        const first = host('RCTView')
        const inner = host('RCTText')
        const group = fiber(FiberTag.Fragment)
        const second = host('RCTImageView')
        const third = host('RCTView')
        link(top, first, group)
        link(first, inner)
        link(group, second, third)

        expect(getHostFibers(top)).toEqual([first, second, third])
        expect(getHostFibers(top, 2)).toEqual([first, second])
        expect(getHostFibers(first)).toEqual([first])
    })

    test('leaves out what React keeps hidden', () => {
        const top = fiber(FiberTag.Suspense)
        const hidden = fiber(FiberTag.Offscreen, null, { memoizedState: {} })
        const shown = fiber(FiberTag.Offscreen)
        const old = host('RCTView')
        const fallback = host('RCTText')
        link(top, hidden, shown)
        link(hidden, old)
        link(shown, fallback)

        expect(getHostFibers(top)).toEqual([fallback])
    })
})

describe('findAppFibers', () => {
    const Layers = function AppLayers() {}
    const isLayers = (node: Fiber) => node.type === Layers

    test('finds the fibers before Duskcord layers', () => {
        const wrapper = fiber(FiberTag.Function, function Wrapper() {})
        const app = fiber(FiberTag.Function, function App() {})
        const extra = fiber(FiberTag.Function, function Extra() {})
        const layers = fiber(FiberTag.Function, Layers)
        const list = fiber(FiberTag.Function, function LayerList() {})
        const inspector = host('RCTView')
        link(wrapper, app, extra, layers)
        link(layers, list)
        link(list, inspector)

        expect(findAppFibers(inspector, isLayers)).toEqual([app, extra])
    })

    test('finds nothing outside of the layers', () => {
        const root = fiber(FiberTag.HostRoot)
        const view = host('RCTView')
        link(root, view)

        expect(findAppFibers(view, isLayers)).toEqual([])
    })
})

describe('reading fibers', () => {
    test('prefers the props React Native last got for a host part', () => {
        const current = { style: { flex: 1 } }
        const view = host('RCTView', {
            memoizedProps: { style: { flex: 2 } },
            stateNode: {
                node: 'node',
                canonical: { currentProps: current, nativeTag: 42 },
            },
        })

        expect(getProps(view)).toBe(current)
        expect(getShadowNode(view)).toBe('node')
        expect(getNativeTag(view)).toBe(42)
    })

    test('uses the props React keeps for other fibers', () => {
        const props = { size: 'large' }
        const component = fiber(FiberTag.Function, function Avatar() {}, {
            memoizedProps: props,
        })

        expect(getProps(component)).toBe(props)
        expect(getShadowNode(component)).toBeUndefined()
        expect(getNativeTag(component)).toBeUndefined()
    })

    test('finds the fiber of a ref', () => {
        const view = host('RCTView')
        expect(getInstanceFiber({ __internalInstanceHandle: view })).toBe(view)
        expect(getInstanceFiber({ __internalInstanceHandle: {} })).toBeNull()
        expect(getInstanceFiber(null)).toBeNull()
        expect(isFiber(view)).toBe(true)
        expect(isFiber({ tag: 'x' })).toBe(false)
    })
})
