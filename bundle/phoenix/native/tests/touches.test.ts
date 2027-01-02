import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../host', () => import('./host'))

import { Animated } from '../animated'
import { PanResponder } from '../apis'
import { Pressable, TouchableOpacity, View } from '../components'
import { clear, draw, one, shown, tell } from './screen'

beforeEach(() => {
    vi.useFakeTimers()
    clear()
})
afterEach(() => void vi.useRealTimers())

const pan = (state: string, dx: number, dy: number, more: object = {}) =>
    tell(one('view'), 'pan', {
        state,
        dx,
        dy,
        vx: 0,
        vy: 0,
        x: 5,
        y: 8,
        ...more,
    })

/** The names of the listeners that were called, with where the finger was. */
function recorder(...names: string[]) {
    const calls: string[] = []
    const props = Object.fromEntries(
        names.map(name => [
            name,
            ({ nativeEvent: { locationX, pageY } }: any) =>
                void calls.push(`${name} ${locationX} ${pageY}`),
        ]),
    )
    return { calls, props }
}

describe('a view that asks for touches', () => {
    const Listeners = [
        'onResponderGrant',
        'onResponderMove',
        'onResponderRelease',
        'onResponderTerminate',
    ]

    it('follows the finger from where it came down', () => {
        const { calls, props } = recorder(...Listeners)
        draw(
            createElement(View, {
                ...props,
                onStartShouldSetResponder: () => true,
            }),
        )
        tell(one('view'), 'pressDown', { x: 5, y: 8 })
        pan('began', 0, 12)
        pan('changed', 1, 20)
        pan('ended', 1, 22)

        expect(calls).toEqual([
            'onResponderGrant 5 8',
            'onResponderMove 5 20',
            'onResponderMove 6 28',
            'onResponderRelease 6 30',
        ])
    })

    it('hears of a tap too', () => {
        const { calls, props } = recorder(...Listeners)
        draw(
            createElement(View, {
                ...props,
                onStartShouldSetResponder: () => true,
            }),
        )
        const view = one('view')
        tell(view, 'pressDown', { x: 5, y: 8 })
        tell(view, 'press', { x: 5, y: 8 })
        tell(view, 'pressOut')
        vi.advanceTimersByTime(1000)
        expect(calls).toEqual([
            'onResponderGrant 5 8',
            'onResponderRelease 5 8',
        ])
    })

    it('can wait for a move before it asks', () => {
        const { calls, props } = recorder(...Listeners)
        const asked = vi.fn(({ nativeEvent }: any) => nativeEvent.pageY > 30)
        draw(createElement(View, { ...props, onMoveShouldSetResponder: asked }))
        tell(one('view'), 'pressDown', { x: 5, y: 8 })
        pan('began', 0, 12)
        expect(calls).toEqual([])
        pan('changed', 0, 30)
        pan('ended', 0, 30)
        expect(asked).toHaveBeenCalledTimes(2)
        expect(calls).toEqual([
            'onResponderGrant 5 38',
            'onResponderMove 5 38',
            'onResponderRelease 5 38',
        ])
    })

    it('hears that something else took the touch', () => {
        const { calls, props } = recorder(...Listeners)
        draw(
            createElement(View, {
                ...props,
                onStartShouldSetResponder: () => true,
            }),
        )
        const view = one('view')
        tell(view, 'pressDown', { x: 5, y: 8 })
        pan('began', 0, 12)
        pan('cancelled', 0, 12)
        expect(calls.at(-1)).toBe('onResponderTerminate 5 20')

        // A list around it can take the touch without a word
        calls.length = 0
        tell(view, 'pressDown', { x: 1, y: 2 })
        tell(view, 'pressOut')
        expect(calls).toEqual(['onResponderGrant 1 2'])
        vi.advanceTimersByTime(200)
        expect(calls.at(-1)).toBe('onResponderTerminate 1 2')
    })

    it('tells the plain touches as well', () => {
        const { calls, props } = recorder(
            'onTouchStart',
            'onTouchMove',
            'onTouchEnd',
        )
        draw(createElement(View, props))
        tell(one('view'), 'pressDown', { x: 5, y: 8 })
        pan('began', 9, 0)
        pan('ended', 9, 0)
        expect(calls).toEqual([
            'onTouchStart 5 8',
            'onTouchMove 14 8',
            'onTouchEnd 14 8',
        ])
    })

    it('leaves the touches alone without such props', () => {
        draw(createElement(View, {}))
        expect(one('view').props.on).toBeUndefined()
    })

    it('can be an animated one', () => {
        const moved = vi.fn()
        draw(
            createElement(Animated.View as any, {
                onStartShouldSetResponder: () => true,
                onResponderMove: moved,
            }),
        )
        tell(one('view'), 'pressDown', { x: 5, y: 8 })
        pan('began', 0, 12)
        expect(moved).toHaveBeenCalledTimes(1)
    })
})

it('counts a gesture from where the finger came down', () => {
    const calls: unknown[] = []
    const note = (name: string) => (_: unknown, state: any) =>
        void calls.push([
            name,
            state.x0,
            state.y0,
            state.dx,
            state.dy,
            state.vy,
        ])
    const { panHandlers } = PanResponder.create({
        onMoveShouldSetPanResponder: (_: unknown, { dy }: any) => dy > 15,
        onPanResponderGrant: note('grant'),
        onPanResponderMove: note('move'),
        onPanResponderRelease: note('release'),
    })
    draw(createElement(View, panHandlers))

    tell(one('view'), 'pressDown', { x: 5, y: 8 })
    pan('began', 0, 10)
    pan('changed', 0, 20)
    pan('changed', 4, 50, { vy: 800 })
    pan('ended', 4, 60, { vy: 1200 })
    expect(calls).toEqual([
        // Distances start at 0 when the view gets the touch, as in React Native
        ['grant', 5, 28, 0, 0, 0],
        ['move', 5, 28, 0, 0, 0],
        ['move', 5, 28, 4, 30, 0.8],
        ['release', 5, 28, 4, 30, 1.2],
    ])
})

it('moves a value with an event', () => {
    const y = new Animated.Value(0)
    const listener = vi.fn()
    const scrolled = Animated.event(
        [{ nativeEvent: { contentOffset: { y } } }],
        { listener },
    )
    const event = { nativeEvent: { contentOffset: { x: 3, y: 42 } } }
    scrolled(event)
    expect(y.__getValue()).toBe(42)
    expect(listener.mock.calls).toEqual([[event]])
    scrolled({ nativeEvent: {} })
    expect(y.__getValue()).toBe(42)
})

describe('a part to press', () => {
    it('looks different while a finger is on it, if it wants to', () => {
        draw(
            createElement(Pressable, {
                onPress: vi.fn(),
                style: ({ pressed }: any) => ({ opacity: pressed ? 0.5 : 1 }),
                // biome-ignore lint/correctness/noChildrenProp: The types only take elements after the props
                children: ({ pressed }: any) =>
                    createElement(View, { testID: pressed ? 'down' : 'up' }),
            }),
        )
        const inside = () => shown()[1]!.props.accessibilityId
        expect([shown()[0]!.props.opacity ?? 1, inside()]).toEqual([1, 'up'])
        tell(shown()[0]!, 'pressIn')
        expect([shown()[0]!.props.opacity, inside()]).toEqual([0.5, 'down'])
        tell(shown()[0]!, 'pressOut')
        expect([shown()[0]!.props.opacity ?? 1, inside()]).toEqual([1, 'up'])
    })

    it('only listens to what its owner wants to know', () => {
        draw(createElement(TouchableOpacity, { onPress: vi.fn() }))
        expect(one('view').props.on).toEqual(['press'])
    })

    it('tells where the finger was, and how long it has to stay', () => {
        const pressed = vi.fn()
        const held = vi.fn()
        draw(
            createElement(Pressable, {
                onPress: pressed,
                onLongPress: held,
                delayLongPress: 250,
                hitSlop: 6,
            }),
        )
        const view = one('view')
        expect(view.props).toMatchObject({
            longPressDuration: 250,
            hitSlop: 6,
            role: 'button',
        })
        tell(view, 'press', { x: 12, y: 30 })
        expect(pressed.mock.calls[0]![0].nativeEvent).toMatchObject({
            locationX: 12,
            pageY: 30,
        })
        tell(view, 'longPress')
        expect(held).toHaveBeenCalledTimes(1)
    })

    it('takes nothing while it is disabled', () => {
        draw(
            createElement(Pressable, {
                onPress: vi.fn(),
                onPressIn: vi.fn(),
                disabled: true,
            }),
        )
        const { on, accessibilityDisabled } = one('view').props
        expect([on, accessibilityDisabled]).toEqual([undefined, true])
    })
})
