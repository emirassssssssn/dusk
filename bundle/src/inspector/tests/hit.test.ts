import { afterEach, describe, expect, test, vi } from 'vitest'
import { FiberTag } from '../fiber'
import {
    AnswerWaitMs,
    findFiberAt,
    getFabricUi,
    MaxMeasured,
    measureFiber,
    uniteFrames,
} from '../hit'
import { fiber, host, link } from './fibers'
import type { Fiber } from '../fiber'
import type { FabricUi, Frame } from '../hit'

/** A host part with a node of its own, which the fake calls know it by. */
const part = (name = 'RCTView') => host(name, { stateNode: { node: { name } } })

const nodeOf = (fiber: Fiber) => (fiber.stateNode as { node: unknown }).node

/** Fake calls of the new architecture, which answer at once from tables. */
function fakeUi({
    hits = new Map<unknown, unknown>(),
    frames = new Map<unknown, Frame>(),
} = {}) {
    const asked: unknown[] = []
    const ui: FabricUi = {
        findNodeAtPoint(node, _x, _y, callback) {
            asked.push(node)
            callback(hits.get(node) ?? null)
        },
        measure(node, callback) {
            const frame = frames.get(node)
            if (frame)
                callback(0, 0, frame.width, frame.height, frame.x, frame.y)
        },
    }
    return { ui, asked }
}

afterEach(() => {
    vi.useRealTimers()
    Reflect.deleteProperty(globalThis, 'nativeFabricUIManager')
})

describe('getFabricUi', () => {
    test('finds the calls of the new architecture', () => {
        expect(getFabricUi()).toBeUndefined()

        const ui = { findNodeAtPoint() {}, measure() {} }
        Object.assign(globalThis, { nativeFabricUIManager: ui })
        expect(getFabricUi()).toBe(ui)
    })

    test('needs both calls', () => {
        Object.assign(globalThis, {
            nativeFabricUIManager: { findNodeAtPoint() {} },
        })
        expect(getFabricUi()).toBeUndefined()
    })
})

describe('findFiberAt', () => {
    test('asks the roots from the last, as it draws on top', async () => {
        const bottom = part('bottom')
        const top = part('top')
        const found = part('found')
        const { ui, asked } = fakeUi({
            hits: new Map([
                [nodeOf(top), found],
                [nodeOf(bottom), part()],
            ]),
        })

        expect(await findFiberAt([bottom, top], 5, 5, ui)).toBe(found)
        expect(asked).toEqual([nodeOf(top)])
    })

    test('goes on to the next root when one finds nothing or something else', async () => {
        const bottom = part('bottom')
        const middle = part('middle')
        const top = part('top')
        const found = part('found')
        const { ui, asked } = fakeUi({
            hits: new Map<unknown, unknown>([
                [nodeOf(top), { not: 'a fiber' }],
                [nodeOf(bottom), found],
            ]),
        })

        expect(await findFiberAt([bottom, middle, top], 5, 5, ui)).toBe(found)
        expect(asked).toEqual([nodeOf(top), nodeOf(middle), nodeOf(bottom)])
    })

    test('skips roots without a node, and calls that throw', async () => {
        const broken = part('broken')
        const { ui } = fakeUi()
        ui.findNodeAtPoint = () => {
            throw new Error('no')
        }

        expect(
            await findFiberAt([host('RCTView'), broken], 5, 5, ui),
        ).toBeNull()
    })

    test('stops waiting for a call that never answers', async () => {
        vi.useFakeTimers()
        const root = part()
        const ui: FabricUi = { findNodeAtPoint() {}, measure() {} }

        const found = findFiberAt([root], 5, 5, ui)
        await vi.advanceTimersByTimeAsync(AnswerWaitMs)
        expect(await found).toBeNull()
    })

    test('takes an answer that comes later', async () => {
        vi.useFakeTimers()
        const root = part()
        const found = part('found')
        const ui: FabricUi = {
            findNodeAtPoint(_node, _x, _y, callback) {
                setTimeout(() => callback(found), 50)
            },
            measure() {},
        }

        const result = findFiberAt([root], 5, 5, ui)
        await vi.advanceTimersByTimeAsync(50)
        expect(await result).toBe(found)
    })
})

describe('uniteFrames', () => {
    test('gives the smallest frame that holds both', () => {
        expect(
            uniteFrames(
                { x: 10, y: 10, width: 20, height: 5 },
                { x: 0, y: 12, width: 5, height: 30 },
            ),
        ).toEqual({ x: 0, y: 10, width: 30, height: 32 })
    })
})

describe('measureFiber', () => {
    test('measures a host part from the corner of the app', async () => {
        const view = part()
        const { ui } = fakeUi({
            frames: new Map([
                [nodeOf(view), { x: 4, y: 90, width: 100, height: 40 }],
            ]),
        })

        expect(await measureFiber(view, ui)).toEqual({
            x: 4,
            y: 90,
            width: 100,
            height: 40,
        })
    })

    test('measures every host part of a component together', async () => {
        const first = part()
        const empty = part()
        const second = part()
        const component = link(
            fiber(FiberTag.Function, function Row() {}),
            first,
            empty,
            second,
        )
        const { ui } = fakeUi({
            frames: new Map([
                [nodeOf(first), { x: 0, y: 0, width: 10, height: 10 }],
                [nodeOf(empty), { x: 500, y: 500, width: 0, height: 0 }],
                [nodeOf(second), { x: 20, y: 5, width: 10, height: 10 }],
            ]),
        })

        // The part without a size is left out
        expect(await measureFiber(component, ui)).toEqual({
            x: 0,
            y: 0,
            width: 30,
            height: 15,
        })
    })

    test('gives a frame without a size when nothing else has one', async () => {
        const first = part()
        const second = part()
        const component = link(fiber(FiberTag.Fragment), first, second)
        const { ui } = fakeUi({
            frames: new Map([
                [nodeOf(first), { x: 3, y: 4, width: 0, height: 0 }],
                [nodeOf(second), { x: 9, y: 9, width: 50, height: 0 }],
            ]),
        })

        expect(await measureFiber(component, ui)).toEqual({
            x: 3,
            y: 4,
            width: 0,
            height: 0,
        })
    })

    test('gives null when nothing could be measured', async () => {
        const broken = part()
        const { ui } = fakeUi({
            frames: new Map([
                [nodeOf(broken), { x: Number.NaN, y: 0, width: 5, height: 5 }],
            ]),
        })

        expect(await measureFiber(broken, ui)).toBeNull()
        expect(await measureFiber(host('RCTView'), ui)).toBeNull()
    })

    test(`measures at most ${MaxMeasured} parts`, async () => {
        const parts = Array.from({ length: MaxMeasured + 8 }, () => part())
        const component = link(fiber(FiberTag.Fragment), ...parts)
        const measured: unknown[] = []
        const ui: FabricUi = {
            findNodeAtPoint() {},
            measure(node, callback) {
                measured.push(node)
                callback(0, 0, 1, 1, 0, 0)
            },
        }

        await measureFiber(component, ui)
        expect(measured).toHaveLength(MaxMeasured)
    })
})
