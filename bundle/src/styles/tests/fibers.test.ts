import { describe, expect, test, vi } from 'vitest'
import { FiberTag } from '../../inspector/fiber'
import { fiber, host, link } from '../../inspector/tests/fibers'
import { fiberTree, isFiberExcluded, setStyleScope } from '../fibers'

vi.mock('~/inspector/fiber', () => import('../../inspector/fiber'))

function Card() {}
function Layers() {}
function AppRoot() {}

describe('fiberTree', () => {
    test('hosts by their short name and their own', () => {
        expect(fiberTree.names(host('RCTView'))).toStrictEqual([
            'View',
            'RCTView',
        ])
        expect(fiberTree.names(host('RCTVirtualText'))).toStrictEqual([
            'Text',
            'RCTVirtualText',
        ])
        expect(fiberTree.names(host('MyNativeView'))).toStrictEqual([
            'MyNativeView',
        ])
        expect(fiberTree.kind(host('RCTView'))).toBe('host')
    })

    test('components by name, and parts without a name only for React', () => {
        expect(fiberTree.names(fiber(FiberTag.Function, Card))).toStrictEqual([
            'Card',
        ])
        expect(fiberTree.kind(fiber(FiberTag.Function, Card))).toBe('component')

        const anonymous = fiber(FiberTag.Function, (() => () => {})())
        expect(fiberTree.kind(anonymous)).toBe('skip')
        expect(fiberTree.kind(fiber(FiberTag.ContextProvider, {}))).toBe('skip')
        expect(fiberTree.kind(fiber(FiberTag.Fragment))).toBe('skip')
        expect(fiberTree.kind(fiber(FiberTag.HostRoot))).toBe('boundary')
    })

    test('`memo` of a function keeps its own name', () => {
        const memo = {
            $$typeof: Symbol.for('react.memo'),
            type: Card,
            displayName: 'Fancy',
        }
        const node = fiber(FiberTag.SimpleMemo, Card, { elementType: memo })
        expect(fiberTree.names(node)).toStrictEqual(['Fancy'])
    })

    test('props by path, never through unsafe keys', () => {
        const node = fiber(FiberTag.Function, Card, {
            memoizedProps: { user: { id: '1', tags: ['a'] } },
        })
        expect(fiberTree.prop(node, ['user', 'id'])).toBe('1')
        expect(fiberTree.prop(node, ['user', 'tags', 'length'])).toBe(1)
        expect(fiberTree.prop(node, ['user', 'missing', 'x'])).toBeUndefined()
        expect(fiberTree.prop(node, ['user', 'constructor'])).toBeUndefined()
        expect(fiberTree.prop(node, ['__proto__'])).toBeUndefined()
    })

    test('props that throw give nothing', () => {
        const props = {
            get bad() {
                throw new Error('no')
            },
        }
        const node = fiber(FiberTag.Function, Card, { memoizedProps: props })
        expect(fiberTree.prop(node, ['bad'])).toBeUndefined()
    })
})

describe('scopes', () => {
    test('parts in an excluded component, then only parts inside the app root', () => {
        const root = fiber(FiberTag.HostRoot)
        const top = host('RCTView')
        const app = fiber(FiberTag.Function, AppRoot)
        const view = host('RCTView')
        const layers = fiber(FiberTag.Function, Layers)
        const mine = host('RCTView')
        link(root, top)
        link(top, app)
        link(app, view, layers)
        link(layers, mine)

        expect(isFiberExcluded(view)).toBe(false)
        expect(isFiberExcluded(top)).toBe(false)

        setStyleScope(Layers, 'exclude')
        expect(isFiberExcluded(mine)).toBe(true)
        expect(isFiberExcluded(view)).toBe(false)

        setStyleScope(AppRoot, 'app')
        expect(isFiberExcluded(top)).toBe(true)
        expect(isFiberExcluded(view)).toBe(false)
        expect(isFiberExcluded(mine)).toBe(true)
    })

    test('answers are kept by fiber', () => {
        const root = fiber(FiberTag.HostRoot)
        const app = fiber(FiberTag.Function, AppRoot)
        const view = host('RCTView')
        link(root, app)
        link(app, view)

        expect(isFiberExcluded(view)).toBe(false)
        // A fiber never moves, so a later change of its parents is not seen
        view.return = root
        expect(isFiberExcluded(view)).toBe(false)
    })
})
