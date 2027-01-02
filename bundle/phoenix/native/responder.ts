import { useRef } from 'react'
import { nativeEvent, touchDetails } from './parts'
import type { AnyProps } from './parts'

/**
 * Fingers on a view, the way React Native tells them: a view asks for a touch, gets it, hears where the finger goes,
 * and loses it at the end.
 *
 * Phoenix tells three things. A finger came down, `pressDown`. It moves farther than a tap would, `pan`, which also
 * tells the end. Or it left without such a move, `press`. So a small move below that limit is never told, and the
 * view that hears of a touch is the innermost one that listens. Phoenix gives the touch to one view and not to the
 * list around it, as soon as the finger moves that far.
 */

interface Point {
    x: number
    y: number
}

interface Pan extends Point {
    state: 'began' | 'changed' | 'ended' | 'cancelled'
    dx: number
    dy: number
    vx?: number
    vy?: number
}

/** How long a touch that ended as no press may still turn into a pan, in milliseconds. */
const LostAfter = 100

const Asks = [
    'onStartShouldSetResponder',
    'onStartShouldSetResponderCapture',
    'onMoveShouldSetResponder',
    'onMoveShouldSetResponderCapture',
    'onTouchStart',
    'onTouchMove',
    'onTouchEnd',
    'onTouchCancel',
] as const

function touchEvent({ x, y }: Point, down: boolean, velocity: Point) {
    const touch = touchDetails(x, y)
    return Object.assign(
        nativeEvent({
            ...touch,
            touches: down ? [touch] : [],
            changedTouches: [touch],
        }),
        // For `PanResponder`, in React Native's units for each millisecond
        { velocity },
    )
}

export type TouchEvent = ReturnType<typeof touchEvent>

const still: Point = { x: 0, y: 0 }

/** One view's touches. There is one at a time, as Phoenix tells one finger. */
class Touch {
    props: AnyProps = {}
    private start: Point | null = null
    private at: Point = still
    /** Whether the view asked for the touch and got it. */
    private held = false
    private moves = false
    private lost: ReturnType<typeof setTimeout> | undefined

    private tell(name: string, down = true, velocity = still) {
        this.props[name]?.(touchEvent(this.at, down, velocity))
    }

    private asks(name: string): boolean {
        const { props, at } = this
        return Boolean(
            props[`${name}Capture`]?.(touchEvent(at, true, still)) ||
                props[name]?.(touchEvent(at, true, still)),
        )
    }

    private hold() {
        this.held = true
        this.tell('onResponderGrant')
        this.tell('onResponderStart')
    }

    private end(cancelled: boolean, velocity = still) {
        if (!this.start) return

        clearTimeout(this.lost)
        const { held } = this
        this.start = null
        this.held = false
        this.moves = false

        this.tell(cancelled ? 'onTouchCancel' : 'onTouchEnd', false, velocity)
        if (!held) return
        this.tell('onResponderEnd', false, velocity)
        this.tell(
            cancelled ? 'onResponderTerminate' : 'onResponderRelease',
            false,
            velocity,
        )
    }

    down = (payload: unknown) => {
        // The last touch ended without a word, as when something around the view took it
        this.end(true)

        const { x = 0, y = 0 } = (payload ?? {}) as Partial<Point>
        this.start = this.at = { x, y }
        this.tell('onTouchStart')
        if (this.asks('onStartShouldSetResponder')) this.hold()
    }

    pan = (payload: unknown) => {
        const { state, dx, dy, x, y, vx = 0, vy = 0 } = payload as Pan
        const velocity = { x: vx / 1000, y: vy / 1000 }

        clearTimeout(this.lost)
        // A touch whose start was not told, as when the view came to listen in the middle of one
        if (!this.start) {
            if (state === 'ended' || state === 'cancelled') return
            this.start = { x, y }
        }
        this.moves = true
        this.at = { x: this.start.x + dx, y: this.start.y + dy }

        if (state === 'ended' || state === 'cancelled') {
            this.end(state === 'cancelled', velocity)
            return
        }

        this.tell('onTouchMove', true, velocity)
        if (!this.held && this.asks('onMoveShouldSetResponder')) this.hold()
        if (this.held) this.tell('onResponderMove', true, velocity)
    }

    up = () => {
        if (!this.moves) this.end(false)
    }

    /** The finger left the view or something took it. A press or a pan can still follow, in any order. */
    out = () => {
        if (!this.start || this.moves) return
        clearTimeout(this.lost)
        this.lost = setTimeout(() => this.end(true), LostAfter)
    }
}

/**
 * The listeners of a view for what the props of React Native's responder system ask for. Nothing for a view without
 * such props, so its touches stay with the views around it.
 */
export function useResponder(props: AnyProps): AnyProps | undefined {
    const ref = useRef<Touch>(null)
    if (!Asks.some(name => props[name])) return

    const touch = (ref.current ??= new Touch())
    touch.props = props
    return {
        pressFeedback: 'none',
        onPressDown: touch.down,
        onPan: touch.pan,
        onPress: touch.up,
        onPressOut: touch.out,
    }
}

interface GestureState {
    stateID: number
    moveX: number
    moveY: number
    x0: number
    y0: number
    dx: number
    dy: number
    vx: number
    vy: number
    numberActiveTouches: number
    _accountsForMovesUpTo: number
}

const where = ({ nativeEvent: { pageX, pageY } }: TouchEvent): Point => ({
    x: pageX as number,
    y: pageY as number,
})

/** React Native's `PanResponder`: the responder props of a view, with how far the finger went since it came down. */
export const PanResponder = {
    create(config: AnyProps) {
        const state: GestureState = {
            stateID: Math.random(),
            moveX: 0,
            moveY: 0,
            x0: 0,
            y0: 0,
            dx: 0,
            dy: 0,
            vx: 0,
            vy: 0,
            numberActiveTouches: 0,
            _accountsForMovesUpTo: 0,
        }
        /** What the distance is counted from: where the finger came down, then where the view got the touch. */
        let from: Point = still

        const begin = (event: TouchEvent) => {
            from = where(event)
            Object.assign(state, {
                moveX: 0,
                moveY: 0,
                x0: 0,
                y0: 0,
                dx: 0,
                dy: 0,
                vx: 0,
                vy: 0,
                numberActiveTouches: 1,
            })
        }
        const move = (event: TouchEvent) => {
            const { x, y } = where(event)
            state.moveX = x
            state.moveY = y
            state.dx = x - from.x
            state.dy = y - from.y
            state.vx = event.velocity.x
            state.vy = event.velocity.y
            state._accountsForMovesUpTo = event.timeStamp
        }
        const call = (name: string, event: TouchEvent, otherwise?: unknown) =>
            config[name]?.(event, state) ?? otherwise
        const end = (name: string) => (event: TouchEvent) => {
            state.vx = event.velocity.x
            state.vy = event.velocity.y
            state.numberActiveTouches = 0
            call(name, event)
        }

        return {
            panHandlers: {
                onStartShouldSetResponderCapture(event: TouchEvent) {
                    begin(event)
                    return call(
                        'onStartShouldSetPanResponderCapture',
                        event,
                        false,
                    )
                },
                onStartShouldSetResponder: (event: TouchEvent) =>
                    call('onStartShouldSetPanResponder', event, false),
                onMoveShouldSetResponderCapture(event: TouchEvent) {
                    move(event)
                    return call(
                        'onMoveShouldSetPanResponderCapture',
                        event,
                        false,
                    )
                },
                onMoveShouldSetResponder: (event: TouchEvent) =>
                    call('onMoveShouldSetPanResponder', event, false),
                onResponderGrant(event: TouchEvent) {
                    from = where(event)
                    state.x0 = from.x
                    state.y0 = from.y
                    state.dx = state.dy = 0
                    call('onPanResponderGrant', event)
                    return call('onShouldBlockNativeResponder', event, true)
                },
                onResponderReject: (event: TouchEvent) =>
                    call('onPanResponderReject', event),
                onResponderStart: (event: TouchEvent) =>
                    call('onPanResponderStart', event),
                onResponderMove(event: TouchEvent) {
                    move(event)
                    call('onPanResponderMove', event)
                },
                onResponderEnd: (event: TouchEvent) =>
                    call('onPanResponderEnd', event),
                onResponderRelease: end('onPanResponderRelease'),
                onResponderTerminate: end('onPanResponderTerminate'),
                onResponderTerminationRequest: (event: TouchEvent) =>
                    call('onPanResponderTerminationRequest', event, true),
            },
            getInteractionHandle: () => null,
        }
    },
}
