import React, { forwardRef, useEffect, useReducer } from 'react'
import {
    FlatList,
    Image,
    ScrollView,
    SectionList,
    Text,
    View,
} from './components'

/**
 * React Native's `Animated`, without the motion.
 *
 * Phoenix moves its views with its own means, which this layer does not drive yet. So an animation here jumps to
 * its end at once: a view that fades in is simply shown. Values, listeners and callbacks work as in React Native.
 */

type Listener = (state: { value: number }) => void

abstract class AnimatedNode {
    protected watchers = new Set<() => void>()

    abstract __getValue(): unknown

    /** Runs the callback whenever the value changes. Returns a function that stops it. */
    __watch(watcher: () => void): () => void {
        this.watchers.add(watcher)
        return () => void this.watchers.delete(watcher)
    }

    protected changed() {
        for (const watcher of [...this.watchers]) watcher()
    }

    interpolate(config: Interpolation) {
        return new AnimatedInterpolation(this, config)
    }

    toJSON() {
        return this.__getValue()
    }
}

export class AnimatedValue extends AnimatedNode {
    private value: number
    private offset = 0
    private listeners = new Map<string, Listener>()
    private nextListener = 1

    constructor(value = 0) {
        super()
        this.value = Number(value) || 0
    }

    __getValue(): number {
        return this.value + this.offset
    }

    setValue(value: number) {
        this.value = Number(value) || 0
        this.changed()
        for (const listener of [...this.listeners.values()])
            listener({ value: this.__getValue() })
    }

    setOffset(offset: number) {
        this.offset = Number(offset) || 0
    }

    flattenOffset() {
        this.value += this.offset
        this.offset = 0
    }

    extractOffset() {
        this.offset += this.value
        this.value = 0
    }

    addListener(listener: Listener): string {
        const id = String(this.nextListener++)
        this.listeners.set(id, listener)
        return id
    }

    removeListener(id: string) {
        this.listeners.delete(id)
    }

    removeAllListeners() {
        this.listeners.clear()
    }

    stopAnimation(callback?: (value: number) => void) {
        callback?.(this.__getValue())
    }

    resetAnimation(callback?: (value: number) => void) {
        callback?.(this.__getValue())
    }
}

export class AnimatedValueXY {
    x: AnimatedValue
    y: AnimatedValue

    constructor(value: { x?: number; y?: number } = {}) {
        this.x = new AnimatedValue(value.x)
        this.y = new AnimatedValue(value.y)
    }

    setValue(value: { x: number; y: number }) {
        this.x.setValue(value.x)
        this.y.setValue(value.y)
    }

    setOffset(value: { x: number; y: number }) {
        this.x.setOffset(value.x)
        this.y.setOffset(value.y)
    }

    flattenOffset() {
        this.x.flattenOffset()
        this.y.flattenOffset()
    }

    extractOffset() {
        this.x.extractOffset()
        this.y.extractOffset()
    }

    getLayout = () => ({ left: this.x, top: this.y })
    getTranslateTransform = () => [
        { translateX: this.x },
        { translateY: this.y },
    ]
    stopAnimation() {}
    addListener = () => ''
    removeListener() {}
    removeAllListeners() {}
}

interface Interpolation {
    inputRange: number[]
    outputRange: Array<number | string>
    extrapolate?: 'extend' | 'clamp' | 'identity'
    extrapolateLeft?: 'extend' | 'clamp' | 'identity'
    extrapolateRight?: 'extend' | 'clamp' | 'identity'
}

class AnimatedInterpolation extends AnimatedNode {
    constructor(
        private parent: AnimatedNode,
        private config: Interpolation,
    ) {
        super()
    }

    override __watch(watcher: () => void) {
        return this.parent.__watch(watcher)
    }

    __getValue(): number | string {
        const input = Number(this.parent.__getValue())
        const { inputRange, outputRange } = this.config

        let at = 1
        while (at < inputRange.length - 1 && input > inputRange[at]!) at++

        const [fromIn, toIn] = [inputRange[at - 1]!, inputRange[at]!]
        const [fromOut, toOut] = [outputRange[at - 1]!, outputRange[at]!]

        let progress = toIn === fromIn ? 0 : (input - fromIn) / (toIn - fromIn)
        const left =
            this.config.extrapolateLeft ?? this.config.extrapolate ?? 'extend'
        const right =
            this.config.extrapolateRight ?? this.config.extrapolate ?? 'extend'
        if (progress < 0 && left === 'clamp') progress = 0
        if (progress > 1 && right === 'clamp') progress = 1

        if (typeof fromOut === 'number' && typeof toOut === 'number')
            return fromOut + (toOut - fromOut) * progress

        // Texts such as '0deg' and '90deg': the numbers inside move, the rest stays
        const from =
            String(fromOut)
                .match(/-?\d+(\.\d+)?/g)
                ?.map(Number) ?? []
        const to =
            String(toOut)
                .match(/-?\d+(\.\d+)?/g)
                ?.map(Number) ?? []
        let index = 0
        return String(toOut).replace(/-?\d+(\.\d+)?/g, () => {
            const value =
                (from[index] ?? 0) +
                ((to[index] ?? 0) - (from[index] ?? 0)) * progress
            index++
            return String(Math.round(value * 1000) / 1000)
        })
    }
}

class AnimatedCombination extends AnimatedNode {
    constructor(
        private parts: Array<AnimatedNode | number>,
        private combine: (values: number[]) => number,
    ) {
        super()
    }

    override __watch(watcher: () => void) {
        const stops = this.parts.map(part =>
            part instanceof AnimatedNode ? part.__watch(watcher) : () => {},
        )
        return () => {
            for (const stop of stops) stop()
        }
    }

    __getValue(): number {
        return this.combine(
            this.parts.map(part =>
                part instanceof AnimatedNode ? Number(part.__getValue()) : part,
            ),
        )
    }
}

interface Composite {
    start(callback?: (result: { finished: boolean }) => void): void
    stop(): void
    reset(): void
}

const finished = { finished: true }

/** An animation that is at its end the moment it starts. */
function jump(
    value: AnimatedValue | AnimatedValueXY,
    config: { toValue?: unknown },
): Composite {
    return {
        start(callback) {
            const to = config.toValue
            if (to !== undefined) {
                const end = to instanceof AnimatedNode ? to.__getValue() : to
                if (value instanceof AnimatedValueXY)
                    value.setValue(end as { x: number; y: number })
                else value.setValue(Number(end))
            }
            callback?.(finished)
        },
        stop() {},
        reset() {},
    }
}

function all(animations: Array<Composite | null | undefined>): Composite {
    return {
        start(callback) {
            for (const animation of animations) animation?.start()
            callback?.(finished)
        },
        stop() {},
        reset() {},
    }
}

/** Replaces every animated value inside a style or prop with the number it has now. */
function current(value: unknown, watch: (node: AnimatedNode) => void): unknown {
    if (value instanceof AnimatedNode) {
        watch(value)
        return value.__getValue()
    }
    if (value instanceof AnimatedValueXY)
        return { x: value.x.__getValue(), y: value.y.__getValue() }
    if (Array.isArray(value)) return value.map(item => current(item, watch))
    if (
        value &&
        typeof value === 'object' &&
        Object.getPrototypeOf(value) === Object.prototype
    ) {
        const out: Record<string, unknown> = {}
        for (const key in value)
            out[key] = current((value as Record<string, unknown>)[key], watch)
        return out
    }
    return value
}

export function createAnimatedComponent<P extends object>(
    Component: React.ComponentType<P>,
) {
    const Animated = forwardRef(function Animated(
        props: Record<string, unknown>,
        ref,
    ) {
        const [, redraw] = useReducer((count: number) => count + 1, 0)
        const used: AnimatedNode[] = []

        const plain: Record<string, unknown> = {}
        for (const name in props)
            plain[name] =
                name === 'children'
                    ? props[name]
                    : current(props[name], node => used.push(node))

        // Draws again when one of its values changes, as a listener or `setValue` may move it
        useEffect(() => {
            const stops = used.map(node => node.__watch(redraw))
            return () => {
                for (const stop of stops) stop()
            }
        })

        return React.createElement(Component as React.ComponentType<any>, {
            ...plain,
            ref,
        })
    })

    Animated.displayName = `Animated(${Component.displayName ?? Component.name ?? 'Component'})`
    return Animated
}

/** Moves the values that stand where an event has numbers. */
function take(mapping: unknown, value: unknown) {
    if (mapping instanceof AnimatedValue) {
        if (typeof value === 'number') mapping.setValue(value)
        return
    }
    if (mapping instanceof AnimatedValueXY) {
        take(mapping.x, (value as { x?: unknown })?.x)
        take(mapping.y, (value as { y?: unknown })?.y)
        return
    }
    if (!mapping || typeof mapping !== 'object') return
    for (const [key, inner] of Object.entries(mapping))
        take(inner, (value as Record<string, unknown> | undefined)?.[key])
}

/** A listener that moves values with an event, such as how far a list is scrolled. */
function event(
    mappings: unknown[],
    config?: { listener?: (...args: unknown[]) => void },
) {
    return (...args: unknown[]) => {
        mappings.forEach((mapping, place) => take(mapping, args[place]))
        config?.listener?.(...args)
    }
}

const identity = (value: number) => value

/** Curves of motion. Nothing moves here, so each one is a straight line. */
export const Easing = new Proxy({} as Record<string, unknown>, {
    get: (_target, name) =>
        name === 'bezier' ||
        name === 'elastic' ||
        name === 'back' ||
        name === 'poly' ||
        name === 'in' ||
        name === 'out' ||
        name === 'inOut'
            ? () => identity
            : identity,
})

export const Animated = {
    Value: AnimatedValue,
    ValueXY: AnimatedValueXY,
    Node: AnimatedNode,
    Interpolation: AnimatedInterpolation,

    View: createAnimatedComponent(View),
    Text: createAnimatedComponent(Text),
    Image: createAnimatedComponent(Image),
    ScrollView: createAnimatedComponent(ScrollView),
    FlatList: createAnimatedComponent(FlatList),
    SectionList: createAnimatedComponent(SectionList),
    createAnimatedComponent,

    timing: jump,
    spring: jump,
    decay: (value: AnimatedValue | AnimatedValueXY) => jump(value, {}),
    parallel: all,
    sequence: all,
    stagger: (_delay: number, animations: Composite[]) => all(animations),
    delay: (): Composite => all([]),
    loop: (animation: Composite): Composite => all([animation]),

    add: (a: AnimatedNode | number, b: AnimatedNode | number) =>
        new AnimatedCombination([a, b], ([x, y]) => x! + y!),
    subtract: (a: AnimatedNode | number, b: AnimatedNode | number) =>
        new AnimatedCombination([a, b], ([x, y]) => x! - y!),
    multiply: (a: AnimatedNode | number, b: AnimatedNode | number) =>
        new AnimatedCombination([a, b], ([x, y]) => x! * y!),
    divide: (a: AnimatedNode | number, b: AnimatedNode | number) =>
        new AnimatedCombination([a, b], ([x, y]) => x! / y!),
    modulo: (a: AnimatedNode | number, modulus: number) =>
        new AnimatedCombination(
            [a],
            ([x]) => ((x! % modulus) + modulus) % modulus,
        ),
    diffClamp: (a: AnimatedNode | number, min: number, max: number) =>
        new AnimatedCombination([a], ([x]) => Math.min(Math.max(x!, min), max)),

    event,
    forkEvent: (event: unknown) => event,
    unforkEvent() {},
}
