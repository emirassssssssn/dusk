import { createElement, createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../host', () => import('./host'))

import { ScrollView, View } from '../components'
import { phoenix } from './host'
import { clear, draw, one, settle, shown, tell } from './screen'
import type { Shown } from './host'

beforeEach(() => {
    vi.useFakeTimers()
    clear()
})
afterEach(() => void vi.useRealTimers())

/** The view that holds what scrolls. */
const contentOf = (view: Shown) =>
    shown().find(({ id }) => id === view.children[0])!

const place = (offset: number) => ({ offset, viewport: 500, content: 2000 })

describe('the size of a view', () => {
    it('reaches the one who asked for it', () => {
        const sizes = vi.fn()
        draw(
            createElement(
                View,
                { onLayout: (event: any) => sizes(event.nativeEvent.layout) },
                createElement(View, { testID: 'inside' }),
            ),
        )
        const [outside, inside] = shown()

        tell(outside!, 'layout', { width: 320, height: 48.5 })
        expect(sizes.mock.calls).toEqual([
            [{ x: 0, y: 0, width: 320, height: 48.5 }],
        ])

        // The view inside didn't ask, so its size is not told to the one around it
        expect(tell(inside!, 'layout', { width: 9, height: 9 })).toBe(false)
        expect(sizes).toHaveBeenCalledTimes(1)
    })

    it('can be asked for through the ref, and the view stops telling it then', () => {
        const ref = createRef<any>()
        draw(createElement(View, { ref }))
        const view = one('view')
        const measured = vi.fn()

        ref.current.measure(measured)
        expect(view.props.on).toEqual(['layout'])
        tell(view, 'layout', { width: 100, height: 20 })

        expect(measured.mock.calls).toEqual([[0, 0, 100, 20, 0, 0]])
        expect(view.props.on).toBeUndefined()

        // Without an answer, it is the size that Phoenix told last
        const inWindow = vi.fn()
        ref.current.measureInWindow(inWindow)
        vi.advanceTimersByTime(600)
        expect(inWindow.mock.calls).toEqual([[0, 0, 100, 20]])
    })

    it('is told although React draws the view again before Phoenix answers', () => {
        const ref = createRef<any>()
        const again = draw(createElement(View, { ref }))
        const measured = vi.fn()

        ref.current.measure(measured)
        again(createElement(View, { ref, style: { opacity: 0.5 } }))
        expect(one('view').props).toMatchObject({
            on: ['layout'],
            opacity: 0.5,
        })
        tell(one('view'), 'layout', { width: 100, height: 20 })

        expect(measured.mock.calls).toEqual([[0, 0, 100, 20, 0, 0]])
        expect(one('view').props.on).toBeUndefined()
        vi.advanceTimersByTime(600)
        expect(measured).toHaveBeenCalledTimes(1)
    })

    it('is told to everyone who waits for it, also if one of them fails', async () => {
        const ref = createRef<any>()
        const onLayout = vi.fn(() => {
            throw new Error('A plugin failed')
        })
        draw(createElement(View, { ref, onLayout }))
        const [first, second, third] = [vi.fn(), vi.fn(), vi.fn()]

        ref.current.measure(first)
        ref.current.measure(second)
        expect(() =>
            tell(one('view'), 'layout', { width: 100, height: 20 }),
        ).toThrow('A plugin failed')
        expect(onLayout).toHaveBeenCalledTimes(1)
        expect(first.mock.calls).toEqual([[0, 0, 100, 20, 0, 0]])
        expect(second.mock.calls).toEqual([[0, 0, 100, 20, 0, 0]])

        // The view itself still listens, so its size is known from now on
        expect(one('view').props.on).toEqual(['layout'])
        ref.current.measure(third)
        await settle()
        expect(third.mock.calls).toEqual([[0, 0, 100, 20, 0, 0]])
    })

    it('is told in any case, as code can wait for it', () => {
        const ref = createRef<any>()
        draw(createElement(View, { ref }))
        const measured = vi.fn()

        ref.current.measure(measured)
        vi.advanceTimersByTime(600)
        expect(measured.mock.calls).toEqual([[0, 0, 0, 0, 0, 0]])
        expect(one('view').props.on).toBeUndefined()
    })
})

describe('a scroll view', () => {
    it('goes to a place by what holds its content', () => {
        const ref = createRef<any>()
        draw(
            createElement(ScrollView, {
                ref,
                style: { paddingTop: 10 },
                contentContainerStyle: { marginTop: 4, padding: 16 },
            }),
        )
        const content = contentOf(one('scroll'))

        ref.current.scrollTo({ y: 120, animated: false })
        const first = content.props.reveal as any
        expect(first).toEqual({
            seq: expect.any(Number),
            animated: false,
            top: 14 - 120,
        })

        ref.current.scrollTo(40)
        expect(content.props.reveal).toEqual({
            seq: first.seq + 1,
            animated: true,
            top: 14 - 40,
        })
        ref.current.scrollToEnd()
        expect((content.props.reveal as any).top).toBeLessThan(-1e6)
    })

    it('that goes sideways waits for its size, then goes by its first view', () => {
        const ref = createRef<any>()
        draw(
            createElement(
                ScrollView,
                {
                    ref,
                    horizontal: true,
                    contentContainerStyle: { paddingHorizontal: 16 },
                },
                createElement(View, { style: { marginLeft: 4, width: 900 } }),
            ),
        )
        const row = one('hscroll')

        ref.current.scrollTo({ x: 50, animated: false })
        expect(phoenix.orders).toEqual([])

        tell(contentOf(row), 'layout', { width: 936, height: 40 })
        const to = (x: number, animated: boolean) => [
            's',
            row.id,
            { index: 0, align: 'start', offset: 20 - x, animated },
        ]
        expect(phoenix.orders).toEqual([to(50, false)])

        ref.current.scrollTo({ x: 0 })
        expect(phoenix.orders).toEqual([to(50, false), to(0, true)])
    })

    it('tells where it is in the words of React Native', () => {
        const onScroll = vi.fn()
        draw(createElement(ScrollView, { onScroll }))
        const view = one('scroll')
        expect(view.props).toMatchObject({
            scrollOffset: true,
            scrollSettle: true,
        })

        tell(view, 'scrollOffset', place(30.5))
        expect(onScroll.mock.calls[0]![0].nativeEvent).toMatchObject({
            contentOffset: { x: 0, y: 30.5 },
            contentSize: { height: 2000 },
            layoutMeasurement: { height: 500 },
        })
    })

    it('asks Phoenix for nothing that nobody wants to know', () => {
        draw(createElement(ScrollView, {}))
        const view = one('scroll')
        expect(view.props.on).toBeUndefined()
        expect(view.props.scrollOffset).toBeUndefined()
        expect(contentOf(view).props.on).toBeUndefined()
    })

    it('tells a move of the user from one that was ordered', () => {
        const ref = createRef<any>()
        const begins = vi.fn()
        const ends = vi.fn()
        const rests = vi.fn()
        draw(
            createElement(ScrollView, {
                ref,
                onScrollBeginDrag: begins,
                onScrollEndDrag: ends,
                onMomentumScrollEnd: rests,
            }),
        )
        const view = one('scroll')

        for (const offset of [1, 2, 3])
            tell(view, 'scrollOffset', place(offset))
        tell(view, 'scrollSettle', place(3))
        const calls = () => [begins, ends, rests].map(f => f.mock.calls.length)
        expect(calls()).toEqual([1, 1, 1])

        ref.current.scrollTo({ y: 200 })
        tell(view, 'scrollOffset', place(200))
        tell(view, 'scrollSettle', place(200))
        expect(calls()).toEqual([1, 1, 2])
    })

    it('holds still and hides its bars when told so', () => {
        const sizes = vi.fn()
        draw(
            createElement(
                View,
                {},
                createElement(ScrollView, {
                    scrollEnabled: false,
                    showsVerticalScrollIndicator: false,
                    onContentSizeChange: sizes,
                }),
                createElement(ScrollView, {
                    horizontal: true,
                    scrollEnabled: false,
                    pagingEnabled: true,
                    showsHorizontalScrollIndicator: false,
                }),
            ),
        )
        const down = one('scroll')
        const across = one('hscroll')
        expect(down.props).toMatchObject({
            scrollLocked: true,
            scrollIndicator: false,
        })
        expect(down.props.dragLocked).toBeUndefined()
        expect(across.props).toMatchObject({
            dragLocked: true,
            horizontalScrollIndicator: false,
            paging: true,
        })

        tell(contentOf(down), 'layout', { width: 300, height: 800 })
        expect(sizes.mock.calls).toEqual([[300, 800]])
    })
})
