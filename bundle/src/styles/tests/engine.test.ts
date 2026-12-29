import { describe, expect, test, vi } from 'vitest'
import { FiberTag } from '../../inspector/fiber'
import {
    BusyRetryMs,
    MaxBusyWaitMs,
    MaxErrors,
    MaxRootTries,
    mergePatch,
    overlay,
    StyleEngine,
    WatchDelayMs,
} from '../engine'
import { setStyleScope } from '../fibers'
import { compileSheet } from '../sheet/compile'
import {
    AllAttributes,
    c,
    createNative,
    createPayload,
    findNode,
    h,
    hidden,
    mount,
    text,
    updateProps,
} from './react'
import type { Fiber } from '../../inspector/fiber'
import type { EngineHost } from '../engine'
import type { HostInstance } from './react'

vi.mock('~/inspector/fiber', () => import('../../inspector/fiber'))

function Card() {}
function Row() {}
function Mine() {}
function Top() {}
function X() {}

function setup(sheet: string, overrides: Partial<EngineHost> = {}) {
    const native = createNative()
    const queue: (() => void)[] = []
    const host: EngineHost = {
        createPayload: props => createPayload(props),
        getViewConfig: () => AllAttributes,
        getUserId: () => '42',
        getCalls: () => native.calls,
        schedule: run => void queue.push(run),
        now: () => 0,
        themeColor: () => undefined,
        isRTL: () => false,
        ...overrides,
    }
    const engine = new StyleEngine(host)
    const flush = () => {
        while (queue.length) queue.shift()!()
    }
    const setSheet = (text: string) => {
        engine.setRules(compileSheet(text).rules)
        flush()
    }
    setSheet(sheet)

    const render = (element: Parameters<typeof mount>[0], rootTag = 1) =>
        mount(element, () => engine.interceptor, native, rootTag)
    const screen = (rootTag = 1) => native.screens.get(rootTag)

    return { engine, native, host, queue, flush, setSheet, render, screen }
}

const nodeOf = (fiber: unknown) =>
    (fiber as { stateNode: HostInstance }).stateNode.node

/** An engine whose scheduled work runs as time goes on, by {@link advance}. */
function timed(sheet: string) {
    let time = 0
    const tasks: { at: number; run: () => void }[] = []
    const result = setup('', {
        schedule: (run, ms = 0) => void tasks.push({ at: time + ms, run }),
        now: () => time,
    })

    const advance = (ms: number) => {
        const end = time + ms
        while (true) {
            tasks.sort((a, b) => a.at - b.at)
            const next = tasks[0]
            if (!next || next.at > end) break
            tasks.shift()
            time = Math.max(time, next.at)
            next.run()
        }
        time = end
    }
    const setSheet = (text: string) => {
        result.engine.setRules(compileSheet(text).rules)
        advance(0)
    }
    setSheet(sheet)

    return { ...result, tasks, advance, setSheet, now: () => time }
}

const opacityOf = (screen: Parameters<typeof findNode>[0], id: string) =>
    findNode(screen, id)!.props.opacity

describe('new parts', () => {
    test('take the props of matching rules on top of their own', () => {
        const { render, screen, engine } = setup(
            'Card { opacity: 0.5 } Text { color: red }',
        )
        render(
            c(
                Card,
                {},
                h(
                    'RCTView',
                    { testID: 'a', style: { opacity: 1, width: 3 } },
                    h('RCTText', { testID: 't' }, text('hi')),
                ),
            ),
        )

        expect(findNode(screen(), 'a')!.props).toMatchObject({
            opacity: 0.5,
            width: 3,
        })
        expect(findNode(screen(), 't')!.props.color).toBe('#ff0000ff')
        expect(engine.status()).toMatchObject({
            rules: 2,
            made: 2,
            styled: 2,
            roots: 1,
        })
    })

    test('a component styles only its outermost parts', () => {
        const { render, screen } = setup('Card { opacity: 0.5 }')
        render(
            c(
                Card,
                {},
                h('RCTView', { testID: 'a' }, h('RCTView', { testID: 'b' })),
            ),
        )

        expect(findNode(screen(), 'a')!.props.opacity).toBe(0.5)
        expect(findNode(screen(), 'b')!.props.opacity).toBeUndefined()
    })

    test('combinators walk the elements above a part', () => {
        const tree = c(Row, {}, h('RCTView', {}, h('RCTText', { testID: 't' })))

        const child = setup('Row > Text { opacity: 0.5 }')
        child.render(tree)
        expect(findNode(child.screen(), 't')!.props.opacity).toBeUndefined()

        const descendant = setup('Row Text { opacity: 0.5 }')
        descendant.render(tree)
        expect(findNode(descendant.screen(), 't')!.props.opacity).toBe(0.5)
    })

    test('without rules, React calls go to React Native unchanged', () => {
        const { render, screen, native } = setup('')
        render(h('RCTView', { testID: 'a', style: { opacity: 1 } }))

        expect(findNode(screen(), 'a')!.props).toStrictEqual({
            testID: 'a',
            opacity: 1,
        })
        expect(
            native.log.filter(call => call.startsWith('clone')),
        ).toStrictEqual([])
    })

    test('are counted without rules too', () => {
        const { render, engine } = setup('')
        render(h('RCTView', {}, h('RCTView', {})))
        expect(engine.status()).toMatchObject({ made: 2, styled: 0 })
    })

    test('a part outside of any root is looked up a few times only', () => {
        const { engine, native } = setup('')
        let walks = 0
        const fiber = {
            tag: FiberTag.Host,
            type: 'RCTView',
            get return() {
                walks++
                return null
            },
        }

        for (let tag = 2; tag < MaxRootTries + 12; tag++)
            engine.interceptor.createNode(native.calls, [
                tag,
                'RCTView',
                7,
                {},
                fiber,
            ])
        expect(walks).toBe(MaxRootTries)
        expect(engine.status().roots).toBe(0)
    })

    test('a part that React hides stays hidden', () => {
        const { render, screen } = setup('View { display: flex; opacity: 0.5 }')
        render(h('RCTView', { testID: 'a', style: { display: 'none' } }))
        expect(findNode(screen(), 'a')!.props).toMatchObject({
            display: 'none',
            opacity: 0.5,
        })
    })

    test("Duskcord's own parts keep their style", () => {
        setStyleScope(Mine, 'exclude')
        const { render, screen } = setup('View { opacity: 0.5 }')
        render(
            h(
                'RCTView',
                { testID: 'app' },
                c(
                    Mine,
                    {},
                    h(
                        'RCTView',
                        { testID: 'mine' },
                        h('RCTView', { testID: 'deep' }),
                    ),
                ),
            ),
        )

        expect(findNode(screen(), 'app')!.props.opacity).toBe(0.5)
        expect(findNode(screen(), 'mine')!.props.opacity).toBeUndefined()
        expect(findNode(screen(), 'deep')!.props.opacity).toBeUndefined()
    })
})

describe("React's clones", () => {
    test('keep the rule on a key that React changes', () => {
        const { render, engine, native } = setup('View { opacity: 0.5 }')
        const { byId } = render(
            h('RCTView', { testID: 'a', style: { opacity: 1 } }),
        )

        const node = updateProps(
            byId.get('a')!,
            { testID: 'a', style: { opacity: 0.8 } },
            engine.interceptor,
            native.calls,
        )
        expect(node.props.opacity).toBe(0.5)
    })

    test("keep the rule's keys when React changes others", () => {
        const { render, engine, native } = setup('View { opacity: 0.5 }')
        const { byId } = render(
            h('RCTView', { testID: 'a', style: { opacity: 1 } }),
        )

        const node = updateProps(
            byId.get('a')!,
            { testID: 'a', style: { opacity: 1, width: 5 } },
            engine.interceptor,
            native.calls,
        )
        expect(node.props).toMatchObject({ opacity: 0.5, width: 5 })
    })

    test("React's hidden copies stay hidden", () => {
        const { render, engine, native } = setup('View { display: flex }')
        const { byId } = render(h('RCTView', { testID: 'a' }))

        const copy = engine.interceptor.cloneNodeWithNewProps(native.calls, [
            nodeOf(byId.get('a')),
            { display: 'none' },
        ]) as { props: Record<string, unknown> }
        expect(copy.props.display).toBe('none')
    })

    test('a rule that reads props follows a change of them', () => {
        const { render, engine, native } = setup(
            'View[accessibilityLabel="on"] { opacity: 0.5 }',
        )
        const { byId } = render(
            h('RCTView', {
                testID: 'a',
                accessibilityLabel: 'on',
                style: { opacity: 1 },
            }),
        )
        const fiber = byId.get('a')!
        expect(nodeOf(fiber).props.opacity).toBe(0.5)

        updateProps(
            fiber,
            { testID: 'a', accessibilityLabel: 'off', style: { opacity: 1 } },
            engine.interceptor,
            native.calls,
        )
        expect(nodeOf(fiber).props.opacity).toBe(1)

        updateProps(
            fiber,
            { testID: 'a', accessibilityLabel: 'on', style: { opacity: 1 } },
            engine.interceptor,
            native.calls,
        )
        expect(nodeOf(fiber).props.opacity).toBe(0.5)
    })

    test('a key that the rules no longer set and React never set is cleared', () => {
        const { render, engine, native } = setup(
            'View[accessibilityLabel="on"] { opacity: 0.5 }',
        )
        const { byId } = render(
            h('RCTView', { testID: 'a', accessibilityLabel: 'on' }),
        )
        const fiber = byId.get('a')!

        updateProps(
            fiber,
            { testID: 'a', accessibilityLabel: 'off' },
            engine.interceptor,
            native.calls,
        )
        expect('opacity' in nodeOf(fiber).props).toBe(false)
    })

    test('a clone of a part without rules goes through unchanged', () => {
        const { render, engine, native } = setup('Text { opacity: 0.5 }')
        const { byId } = render(
            h('RCTView', { testID: 'a', style: { opacity: 1 } }),
        )
        const spy = vi.spyOn(native.calls, 'cloneNodeWithNewProps')

        updateProps(
            byId.get('a')!,
            { testID: 'a', style: { opacity: 0.3 } },
            engine.interceptor,
            native.calls,
        )
        expect(spy).toHaveBeenCalledWith(expect.anything(), { opacity: 0.3 })
    })
})

describe('rebuilds', () => {
    test('new rules reach parts on screen, with new copies up to the root', () => {
        const { render, setSheet, screen, engine } = setup('')
        const { byId } = render(
            c(
                Card,
                {},
                h(
                    'RCTView',
                    { testID: 'outer' },
                    h('RCTView', { testID: 'inner', style: { opacity: 1 } }),
                    h('RCTView', { testID: 'other' }),
                ),
            ),
        )
        const before = {
            outer: nodeOf(byId.get('outer')),
            other: nodeOf(byId.get('other')),
        }

        setSheet('View[testID="inner"] { opacity: 0.5 }')

        const inner = findNode(screen(), 'inner')!
        expect(inner.props.opacity).toBe(0.5)
        expect(nodeOf(byId.get('inner'))).toBe(inner)
        expect(findNode(screen(), 'outer')).not.toBe(before.outer)
        expect(findNode(screen(), 'outer')).toBe(nodeOf(byId.get('outer')))
        expect(findNode(screen(), 'other')).toBe(before.other)
        expect(engine.status().lastRebuild).toMatchObject({
            changed: 2,
            checked: 3,
            roots: 1,
        })
    })

    test('removed rules give parts their own props back', () => {
        const { render, setSheet, screen } = setup(
            'View { opacity: 0.5 } Text { color: red }',
        )
        render(
            h(
                'RCTView',
                { testID: 'a', style: { opacity: 1 } },
                h('RCTText', { testID: 't' }, text('hi')),
            ),
        )

        setSheet('')

        expect(findNode(screen(), 'a')!.props.opacity).toBe(1)
        expect('color' in findNode(screen(), 't')!.props).toBe(false)
    })

    test('a hidden boundary gets new hidden copies', () => {
        const { render, setSheet, screen } = setup('')
        render(
            h(
                'RCTView',
                { testID: 'p' },
                h('RCTView', { testID: 'shown' }),
                hidden(h('RCTView', { testID: 'h' })),
            ),
        )

        setSheet('View[testID="h"] { opacity: 0.5 }')

        expect(findNode(screen(), 'h')!.props).toMatchObject({
            opacity: 0.5,
            display: 'none',
        })
        expect(findNode(screen(), 'shown')!.props.display).toBeUndefined()
    })

    test('text keeps its place among the children', () => {
        const { render, setSheet, screen } = setup('')
        render(
            h(
                'RCTText',
                { testID: 'p' },
                text('a'),
                h('RCTVirtualText', { testID: 'v' }, text('b')),
                text('c'),
            ),
        )

        setSheet('Text { color: red }')

        const parent = findNode(screen(), 'p')!
        expect(
            parent.children.map(
                child => child.props.text ?? child.props.testID,
            ),
        ).toStrictEqual(['a', 'v', 'c'])
        expect(parent.props.color).toBe('#ff0000ff')
        expect(findNode(screen(), 'v')!.props.color).toBe('#ff0000ff')
    })

    test("each root gets its own screen, and parts that don't change keep their copies", () => {
        const { render, setSheet, screen, native } = setup('')
        render(h('RCTView', { testID: 'one' }), 1)
        render(h('RCTText', { testID: 'two' }), 2)
        const second = screen(2)

        setSheet('View { opacity: 0.5 }')

        expect(findNode(screen(1), 'one')!.props.opacity).toBe(0.5)
        expect(screen(2)).toBe(second)
        expect(native.log.filter(call => call === 'completeRoot')).toHaveLength(
            3,
        )
    })

    test("a rebuild checks again after React's next change", () => {
        const { render, setSheet, engine, queue } = setup('')
        render(h('RCTView', { testID: 'a' }))

        setSheet('View { opacity: 0.5 }')
        expect(queue).toHaveLength(0)

        engine.interceptor.afterCommit!(1)
        expect(queue).toHaveLength(1)
        engine.interceptor.afterCommit!(1)
        expect(queue).toHaveLength(1)
    })

    test('a rebuild that changed nothing checks nothing again', () => {
        const { render, setSheet, engine, queue } = setup(
            'View { opacity: 0.5 }',
        )
        render(h('RCTView', {}))

        setSheet('View { opacity: 0.5 } Text { color: red }')
        expect(engine.status().lastRebuild).toMatchObject({
            changed: 0,
            checked: 1,
        })
        engine.interceptor.afterCommit!(1)
        expect(queue).toHaveLength(0)
    })

    test('without rules, rebuilds have work only while parts keep props of rules', () => {
        const { render, setSheet, engine } = setup('View { opacity: 0.5 }')
        render(h('RCTView', {}))

        setSheet('')
        expect(engine.status().lastRebuild).toMatchObject({ changed: 1 })
        expect(engine.rebuild()).toBeUndefined()
    })

    test('a rebuild keeps hidden the parts that React hides', () => {
        const { render, screen, setSheet } = setup('')
        render(h('RCTView', { testID: 'a', style: { display: 'none' } }))

        setSheet('View { display: flex; opacity: 0.5 }')
        expect(findNode(screen(), 'a')!.props).toMatchObject({
            display: 'none',
            opacity: 0.5,
        })
    })

    test('nothing to do before React drew anything', () => {
        const { engine } = setup('View { opacity: 0.5 }')
        expect(engine.rebuild()).toBeUndefined()
    })

    test('nothing to do without the original calls', () => {
        const { render, engine } = setup('', { getCalls: () => null })
        render(h('RCTView', {}))
        engine.setRules(compileSheet('View { opacity: 0.5 }').rules)
        expect(engine.rebuild()).toBeUndefined()
    })
})

describe('errors', () => {
    test("fall back to React's own calls, and stop the engine after too many", () => {
        const { render, screen, engine } = setup('View { opacity: 0.5 }', {
            createPayload: () => {
                throw new Error('broken')
            },
        })
        render(h('RCTView', { testID: 'a', style: { opacity: 1 } }))

        expect(findNode(screen(), 'a')!.props.opacity).toBe(1)
        expect(engine.status()).toMatchObject({
            errors: 1,
            lastError: 'broken',
            stopped: false,
        })

        for (let count = 1; count < MaxErrors; count++)
            render(h('RCTView', {}), 10 + count)
        expect(engine.status()).toMatchObject({
            errors: MaxErrors,
            stopped: true,
            rules: 0,
        })
    })

    test('stopping takes the props of the rules off the parts on screen', () => {
        let isBroken = false
        const { render, screen, engine, flush } = setup(
            'View { opacity: 0.5 } Text { opacity: 0.4 }',
            {
                createPayload: props => {
                    if (isBroken) throw new Error('broken')
                    return createPayload(props)
                },
            },
        )
        render(h('RCTView', { testID: 'a', style: { opacity: 1 } }))
        expect(findNode(screen(), 'a')!.props.opacity).toBe(0.5)

        isBroken = true
        for (let count = 0; count < MaxErrors; count++)
            render(h('RCTText', {}), 10 + count)
        expect(engine.status().stopped).toBe(true)

        isBroken = false
        flush()
        expect(findNode(screen(), 'a')!.props.opacity).toBe(1)
    })
})

describe('waiting for React', () => {
    test('a rebuild waits while React has work that it has not committed', () => {
        const { render, screen, advance, setSheet } = timed('')
        const { fiberRoot } = render(h('RCTView', { testID: 'a' }))
        const root = fiberRoot as Record<string, unknown>

        root.callbackNode = {}
        setSheet('View { opacity: 0.5 }')
        advance(BusyRetryMs * 3)
        expect(opacityOf(screen(), 'a')).toBeUndefined()

        root.callbackNode = null
        advance(BusyRetryMs)
        expect(opacityOf(screen(), 'a')).toBe(0.5)
    })

    test("after a while it goes ahead, and checks React's next commit", () => {
        const { render, screen, advance, setSheet, engine, tasks } = timed('')
        const { fiberRoot } = render(h('RCTView', { testID: 'a' }))
        ;(fiberRoot as Record<string, unknown>).callbackNode = {}

        setSheet('View { opacity: 0.5 }')
        advance(MaxBusyWaitMs - BusyRetryMs)
        expect(opacityOf(screen(), 'a')).toBeUndefined()
        advance(BusyRetryMs * 2)
        expect(opacityOf(screen(), 'a')).toBe(0.5)

        engine.interceptor.afterCommit!(1)
        expect(tasks).toHaveLength(1)
    })

    test('a commit that waits counts as work, and no timer does not', () => {
        const { render, screen, advance, setSheet } = timed('')
        const { fiberRoot } = render(h('RCTView', { testID: 'a' }))
        const root = fiberRoot as Record<string, unknown>

        root.timeoutHandle = -1
        setSheet('View { opacity: 0.5 }')
        expect(opacityOf(screen(), 'a')).toBe(0.5)

        root.timeoutHandle = 7
        setSheet('View { opacity: 0.4 }')
        expect(opacityOf(screen(), 'a')).toBe(0.5)
        root.timeoutHandle = -1
        root.cancelPendingCommit = () => {}
        advance(BusyRetryMs)
        expect(opacityOf(screen(), 'a')).toBe(0.5)
        root.cancelPendingCommit = null
        advance(BusyRetryMs)
        expect(opacityOf(screen(), 'a')).toBe(0.4)
    })
})

describe('rules that read props of other nodes', () => {
    test("follow them after React's commit", () => {
        const { render, screen, engine, advance } = timed(
            'Card[selected] View { opacity: 0.5 }',
        )
        const { byId } = render(
            c(Card, { selected: false }, h('RCTView', { testID: 'a' })),
        )
        advance(0)
        expect(opacityOf(screen(), 'a')).toBeUndefined()

        // React draws the card again, and the part inside gets no new copy
        byId.get('a')!.return!.memoizedProps = { selected: true }
        engine.interceptor.afterCommit!(1)
        advance(WatchDelayMs - 1)
        expect(opacityOf(screen(), 'a')).toBeUndefined()
        advance(1)
        expect(opacityOf(screen(), 'a')).toBe(0.5)
    })

    test('a check looks only at the parts whose rules read them', () => {
        const { render, engine, advance } = timed(
            'Card[selected] View { opacity: 0.5 } Text { opacity: 0.4 }',
        )
        render(
            c(
                Card,
                { selected: false },
                h('RCTView', { testID: 'a' }, h('RCTText', { testID: 't' })),
            ),
        )
        advance(WatchDelayMs)

        const last = engine.status().lastRebuild
        expect(engine.rebuild(false, 'watched')).toMatchObject({
            checked: 1,
            changed: 0,
        })
        // A check that changed nothing leaves the report of the last apply
        expect(engine.status().lastRebuild).toBe(last)
    })

    test('a check that changes parts looks at those parts only', () => {
        const { render, screen, engine, advance } = timed(
            'Card[selected] View { opacity: 0.5 } Text { opacity: 0.4 }',
        )
        const { byId } = render(
            c(
                Card,
                { selected: false },
                h('RCTView', { testID: 'a' }, h('RCTText', { testID: 't' })),
            ),
        )
        advance(WatchDelayMs)

        byId.get('a')!.return!.memoizedProps = { selected: true }
        engine.interceptor.afterCommit!(1)
        advance(WatchDelayMs)
        expect(opacityOf(screen(), 'a')).toBe(0.5)
        expect(engine.status().lastRebuild).toMatchObject({
            checked: 1,
            changed: 1,
        })
    })

    test('new rules apply at once while a check waits', () => {
        const { render, screen, engine, advance, setSheet } = timed(
            'Card[selected] View { opacity: 0.5 }',
        )
        // Its commit queues a check for later
        render(c(Card, { selected: false }, h('RCTView', { testID: 'a' })))
        const rebuild = vi.spyOn(engine, 'rebuild')

        setSheet('View { opacity: 0.3 }')
        expect(opacityOf(screen(), 'a')).toBe(0.3)
        expect(rebuild).toHaveBeenCalledOnce()

        // The check that waited was replaced, and does nothing of its own
        advance(WatchDelayMs)
        expect(rebuild).toHaveBeenCalledOnce()
    })

    test("a check that goes ahead while React works checks React's commit", () => {
        const { render, screen, engine, advance, tasks, now } = timed(
            'Card[selected] View { opacity: 0.5 }',
        )
        const { byId, fiberRoot } = render(
            c(Card, { selected: false }, h('RCTView', { testID: 'a' })),
        )
        advance(WatchDelayMs)

        ;(fiberRoot as Record<string, unknown>).callbackNode = {}
        byId.get('a')!.return!.memoizedProps = { selected: true }
        engine.interceptor.afterCommit!(1)
        advance(WatchDelayMs + MaxBusyWaitMs + BusyRetryMs)
        expect(opacityOf(screen(), 'a')).toBe(0.5)

        // At once, not after the wait of a check
        engine.interceptor.afterCommit!(1)
        expect(tasks.map(task => task.at)).toStrictEqual([now()])
    })

    test('a part whose rule starts to read them when React copies it is followed', () => {
        const { render, engine, native, advance } = timed(
            'Card[selected] View[accessibilityLabel="on"] { opacity: 0.5 }',
        )
        const { byId } = render(
            c(Card, { selected: false }, h('RCTView', { testID: 'a' })),
        )
        advance(WatchDelayMs)
        const fiber = byId.get('a')!

        // From this copy on, the rule reads the props of the card
        updateProps(
            fiber,
            { testID: 'a', accessibilityLabel: 'on' },
            engine.interceptor,
            native.calls,
        )
        // React's commit puts the fiber that it worked on in the tree
        fiber.return!.child = fiber.alternate
        engine.interceptor.afterCommit!(1)
        advance(WatchDelayMs)
        expect(nodeOf(fiber).props.opacity).toBeUndefined()

        fiber.return!.memoizedProps = { selected: true }
        engine.interceptor.afterCommit!(1)
        advance(WatchDelayMs)
        expect(nodeOf(fiber).props.opacity).toBe(0.5)
    })

    test("parts that React made but hasn't committed are checked after its commit", () => {
        const { render, engine, native, advance, tasks, now, setSheet } = timed(
            'Card[selected] View { opacity: 0.5 }',
        )
        const { rootFiber, fiberRoot } = render(h('RCTView', { testID: 'x' }))
        const root = fiberRoot as Record<string, unknown>
        advance(WatchDelayMs)

        // React works on a card, and has made the part inside it
        root.callbackNode = {}
        const fiberOf = (tag: number, type: unknown, props: object) =>
            ({
                tag,
                type,
                elementType: type,
                memoizedProps: props,
                memoizedState: null,
                stateNode: null,
                return: null,
                child: null,
                sibling: null,
                alternate: null,
            }) as Fiber
        const card = fiberOf(FiberTag.Function, Card, { selected: false })
        const part = fiberOf(FiberTag.Host, 'RCTView', { testID: 'n' })
        card.return = rootFiber
        part.return = card
        engine.interceptor.createNode(native.calls, [
            99,
            'RCTView',
            1,
            { testID: 'n' },
            part,
        ])

        // A rebuild that goes ahead sees only the parts on screen
        setSheet('Card[selected] View { opacity: 0.5 } Text { width: 1 }')
        advance(MaxBusyWaitMs + BusyRetryMs)
        expect(tasks).toHaveLength(0)

        root.callbackNode = null
        engine.interceptor.afterCommit!(1)
        expect(tasks.map(task => task.at)).toStrictEqual([now() + WatchDelayMs])
    })

    test('without them, commits need no check', () => {
        const { render, engine, advance, tasks } = timed(
            'View[testID="a"] { opacity: 0.5 } Card View { width: 1 }',
        )
        render(c(Card, {}, h('RCTView', { testID: 'a' })))
        advance(WatchDelayMs)

        engine.interceptor.afterCommit!(1)
        expect(tasks).toHaveLength(0)
        expect(engine.rebuild(false, 'watched')).toBeUndefined()
    })

    test('checks end once no part needs them', () => {
        const { render, engine, advance, tasks, setSheet } = timed(
            'Card[selected] View { opacity: 0.5 }',
        )
        render(c(Card, { selected: false }, h('RCTView', { testID: 'a' })))
        advance(WatchDelayMs)

        engine.interceptor.afterCommit!(1)
        expect(tasks).toHaveLength(1)
        advance(WatchDelayMs)

        setSheet('Card View { opacity: 0.5 }')
        // The rebuild changed the part, so React's next commit gets its check
        engine.interceptor.afterCommit!(1)
        advance(0)

        engine.interceptor.afterCommit!(1)
        expect(tasks).toHaveLength(0)
    })
})

describe('slow parts', () => {
    test('are counted once each, however often they are matched', () => {
        const rules = (count: number) =>
            Array.from(
                { length: count },
                (_, at) => `Top View { width: ${at} }`,
            ).join(' ')
        const { render, engine, setSheet, native } = setup(rules(250))

        let tree = h('RCTView', { testID: 'a' })
        for (let depth = 0; depth < 1000; depth++) tree = c(X, {}, tree)
        const { byId } = render(c(Top, {}, tree))
        expect(engine.status().slow).toBe(1)

        setSheet(rules(251))
        expect(engine.status().slow).toBe(1)

        // The other fiber of the pair is the same part
        engine.setRules(compileSheet(rules(252)).rules)
        updateProps(
            byId.get('a')!,
            { testID: 'a', style: { opacity: 1 } },
            engine.interceptor,
            native.calls,
        )
        expect(engine.status().slow).toBe(1)
    })
})

describe('mergePatch', () => {
    const none = () => null

    test('a new key of the rules goes in', () => {
        expect(mergePatch(null, { opacity: 0.5 }, null, none)).toStrictEqual({
            opacity: 0.5,
        })
    })

    test("nothing when the rules gave the same and React doesn't touch it", () => {
        expect(
            mergePatch({ opacity: 0.5 }, { opacity: 0.5 }, { width: 1 }, none),
        ).toBeUndefined()
    })

    test("the rules' value replaces React's", () => {
        expect(
            mergePatch(
                { opacity: 0.5 },
                { opacity: 0.5 },
                { opacity: 1, width: 2 },
                none,
            ),
        ).toStrictEqual({ opacity: 0.5, width: 2 })
    })

    test("nothing when React sends the rules' own value", () => {
        expect(
            mergePatch(null, { opacity: 0.5 }, { opacity: 0.5 }, none),
        ).toBeUndefined()
    })

    test('keys that the rules add or change go in, and no others', () => {
        expect(
            mergePatch(
                { opacity: 0.5 },
                { opacity: 0.5, width: 3 },
                null,
                none,
            ),
        ).toStrictEqual({ width: 3 })
        expect(
            mergePatch({ opacity: 0.5 }, { opacity: 0.7 }, null, none),
        ).toStrictEqual({ opacity: 0.7 })
    })

    test('hidden stays hidden', () => {
        expect(
            mergePatch(
                { display: 'flex' },
                { display: 'flex' },
                { display: 'none' },
                none,
            ),
        ).toBeUndefined()
    })

    test('hidden stays hidden when React sends nothing', () => {
        let reads = 0
        const hiddenProps = () => {
            reads++
            return { display: 'none', width: 1 }
        }

        expect(
            mergePatch(null, { display: 'flex' }, null, hiddenProps),
        ).toBeUndefined()
        expect(
            mergePatch(
                { height: 2 },
                { display: 'flex', opacity: 0.5 },
                null,
                hiddenProps,
            ),
        ).toStrictEqual({ opacity: 0.5, height: null })
        // React's full props are read once at most
        expect(reads).toBe(2)

        expect(
            mergePatch(null, { display: 'flex' }, null, () => ({
                display: 'flex',
            })),
        ).toStrictEqual({ display: 'flex' })
    })

    test("a key that the rules dropped gets React's value, or nothing", () => {
        expect(
            mergePatch({ opacity: 0.5, width: 3 }, null, null, () => ({
                opacity: 1,
            })),
        ).toStrictEqual({
            opacity: 1,
            width: null,
        })
        expect(
            mergePatch({ opacity: 0.5 }, null, { opacity: 0.7 }, none),
        ).toBeUndefined()
    })

    test('lists compare by their content', () => {
        const transform = [{ rotate: '1deg' }]
        expect(
            mergePatch(
                { transform },
                { transform: [{ rotate: '1deg' }] },
                null,
                none,
            ),
        ).toBeUndefined()
    })
})

describe('overlay', () => {
    test("the rules' props go on top of React's", () => {
        expect(
            overlay({ opacity: 1, width: 2 }, { opacity: 0.5 }),
        ).toStrictEqual({ opacity: 0.5, width: 2 })
        expect(overlay(null, { opacity: 0.5 })).toStrictEqual({ opacity: 0.5 })
    })

    test('a part that React hides stays hidden', () => {
        expect(
            overlay({ display: 'none' }, { display: 'flex', opacity: 0.5 }),
        ).toStrictEqual({ display: 'none', opacity: 0.5 })
    })
})
