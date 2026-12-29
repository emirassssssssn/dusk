import { getHostFibers, getShadowNode, isFiber } from './fiber'
import type { Fiber } from './fiber'

/** Place and size of a part on screen, from the top left corner of the app. */
export interface Frame {
    x: number
    y: number
    width: number
    height: number
}

/**
 * The calls of React Native's new architecture that the inspector uses. Both answer before they return today.
 * The inspector still waits for the answer, so a later version that answers later works too.
 */
export interface FabricUi {
    findNodeAtPoint(
        node: unknown,
        x: number,
        y: number,
        callback: (handle: unknown) => void,
    ): void
    measure(
        node: unknown,
        callback: (
            x: number,
            y: number,
            width: number,
            height: number,
            pageX: number,
            pageY: number,
        ) => void,
    ): void
}

/** How long a call may take to answer, after which it counts as no answer. */
export const AnswerWaitMs = 300

/** Most host parts measured for one fiber, such as a list with many rows. */
export const MaxMeasured = 32

/** Returns React Native's new architecture, or `undefined` where the app runs without it. */
export function getFabricUi(): FabricUi | undefined {
    try {
        const ui = (globalThis as { nativeFabricUIManager?: Partial<FabricUi> })
            .nativeFabricUIManager
        if (
            typeof ui?.findNodeAtPoint === 'function' &&
            typeof ui.measure === 'function'
        )
            return ui as FabricUi
    } catch {}
}

function ask<T>(call: (answer: (value: T) => void) => void, none: T) {
    return new Promise<T>(resolve => {
        let isDone = false
        const answer = (value: T) => {
            if (isDone) return
            isDone = true
            clearTimeout(timer)
            resolve(value)
        }
        const timer = setTimeout(() => answer(none), AnswerWaitMs)

        try {
            call(answer)
        } catch {
            answer(none)
        }
    })
}

/**
 * Finds the host part at a point of the screen, in the order the app draws: the last root first.
 *
 * @param roots Host parts at the top of the app. The point is in the space of their parent, the root view.
 */
export async function findFiberAt(
    roots: readonly Fiber[],
    x: number,
    y: number,
    ui: FabricUi,
): Promise<Fiber | null> {
    for (let index = roots.length - 1; index >= 0; index--) {
        const node = getShadowNode(roots[index]!)
        if (node === undefined || node === null) continue

        const handle = await ask<unknown>(
            answer => ui.findNodeAtPoint(node, x, y, answer),
            null,
        )
        if (isFiber(handle)) return handle
    }

    return null
}

const isFrame = (frame: Frame) =>
    [frame.x, frame.y, frame.width, frame.height].every(Number.isFinite)

/** The smallest frame that holds both frames. */
export function uniteFrames(a: Frame, b: Frame): Frame {
    const x = Math.min(a.x, b.x)
    const y = Math.min(a.y, b.y)

    return {
        x,
        y,
        width: Math.max(a.x + a.width, b.x + b.width) - x,
        height: Math.max(a.y + a.height, b.y + b.height) - y,
    }
}

/**
 * Measures a fiber on screen: a host part, or every host part of a component together. Parts without a size
 * count only when nothing else has one. Returns `null` when nothing could be measured.
 */
export async function measureFiber(
    fiber: Fiber,
    ui: FabricUi,
): Promise<Frame | null> {
    let united: Frame | null = null
    let empty: Frame | null = null

    for (const host of getHostFibers(fiber, MaxMeasured)) {
        const node = getShadowNode(host)
        if (node === undefined || node === null) continue

        const frame = await ask<Frame | null>(
            answer =>
                ui.measure(node, (_x, _y, width, height, pageX, pageY) =>
                    answer({ x: pageX, y: pageY, width, height }),
                ),
            null,
        )
        if (!frame || !isFrame(frame)) continue

        if (frame.width > 0 && frame.height > 0)
            united = united ? uniteFrames(united, frame) : frame
        else empty ??= frame
    }

    return united ?? empty
}
