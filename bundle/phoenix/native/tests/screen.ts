import { vi } from 'vitest'
import { createRoot, dispatchViewEvent } from '../../render/reconciler'
import { phoenix } from './host'
import type { ReactNode } from 'react'
import type { Shown } from './host'

/** What Phoenix shows of a page that a test draws, and what Phoenix tells of it. */

/** Every view that shows, from the top down. */
export function shown(from: number[] = phoenix.roots): Shown[] {
    return from.flatMap(id => {
        const view = phoenix.views.get(id)
        return view ? [view, ...shown(view.children)] : []
    })
}

export const ofKind = (kind: string) =>
    shown().filter(view => view.kind === kind)

/** The only view of a kind. */
export function one(kind: string): Shown {
    const [view, ...more] = ofKind(kind)
    if (!view || more.length)
        throw new Error(`There are ${ofKind(kind).length} views like ${kind}`)
    return view
}

/** Every text on the screen, in order. */
export const texts = () => ofKind('text').map(view => view.props.text)

/** What Phoenix tells of a view. It only tells what the view wants to hear. Returns whether someone took it. */
export function tell(view: Shown, name: string, payload?: unknown): boolean {
    const on = phoenix.views.get(view.id)?.props.on as string[] | undefined
    return (
        Boolean(on?.includes(name)) && dispatchViewEvent(view.id, name, payload)
    )
}

const roots: Array<ReturnType<typeof createRoot>> = []

/** Draws a page. The returned function draws it again. */
export function draw(element: ReactNode) {
    const root = createRoot('page')
    roots.push(root)
    root.render(element)
    return (next: ReactNode) => root.render(next)
}

/** Of Node, which the types of the layer don't know. */
declare const setImmediate: (work: () => void) => void

// React takes its turns from the real clock, also in a test that stops it
const turn = setImmediate

/** Lets time pass, for a test with a clock of its own, and lets React draw what changed outside of an event. */
export async function settle(ms = 0) {
    vi.advanceTimersByTime(ms)
    for (let count = 0; count < 3; count++)
        await new Promise<void>(resolve => turn(resolve))
}

/** An empty screen for the next test. */
export function clear() {
    for (const root of roots.splice(0)) root.unmount()
    phoenix.views.clear()
    phoenix.roots = []
    phoenix.orders.length = 0
    phoenix.messages.length = 0
    phoenix.made = 0
}
