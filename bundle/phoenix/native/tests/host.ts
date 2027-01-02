import { vi } from 'vitest'
import type { Op, Order, Props } from '../../render/nodes'

/**
 * Stands in for `host.ts`, and keeps what Phoenix shows by what the layer sent.
 *
 * It must not load anything of the layer, as the layer waits for this file.
 */

export interface Shown {
    id: number
    kind: string
    props: Props
    children: number[]
}

export const phoenix = {
    views: new Map<number, Shown>(),
    roots: [] as number[],
    /** What views were told to do once. */
    orders: [] as Order[],
    /** How many views were made so far. */
    made: 0,
    /** What came in each message. */
    messages: [] as Op[][],
    /** How many messages came so far. */
    sent: 0,
}

function apply(op: Op) {
    const { views } = phoenix
    switch (op[0]) {
        case 'c':
            phoenix.made++
            views.set(op[1], {
                id: op[1],
                kind: op[2],
                props: { ...op[3] },
                children: [],
            })
            break
        case 'u': {
            const { props } = views.get(op[1])!
            for (const [name, value] of Object.entries(op[2]))
                if (value === null) delete props[name]
                else props[name] = value
            break
        }
        case 'k':
            views.get(op[1])!.children = op[2]
            break
        case 'd':
            views.delete(op[1])
            break
        case 'r':
            phoenix.roots = op[1]
            break
        default:
            phoenix.orders.push(op)
    }
}

export const hostUi = (payload: string) => {
    const ops: Op[] = JSON.parse(payload).o ?? []
    phoenix.messages.push(ops)
    phoenix.sent++
    for (const op of ops) apply(op)
}
export const hostNow = () => Date.now()
export const hostLog = vi.fn()
export const hostLogDirect = vi.fn()
export const hostBridge = () => '{}'
export const hostBridgeAsync = vi.fn()
export const LogLevel = { Trace: 0, Info: 1, Warn: 2, Error: 3 }
