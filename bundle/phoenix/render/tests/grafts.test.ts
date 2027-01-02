import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const host = vi.hoisted(() => ({ sent: [] as Array<Record<string, any>> }))

vi.mock('../../host', () => ({
    hostUi: (payload: string) => host.sent.push(JSON.parse(payload)),
    hostLog: vi.fn(),
    LogLevel: { Trace: 0, Info: 1, Warn: 2, Error: 3 },
}))
vi.mock('../../env/console', () => ({ describe: String }))

import { graftLost, liveNode, sizeOf } from '../nodes'
import {
    createGraft,
    createPortal,
    createRoot,
    dispatchViewEvent,
} from '../reconciler'
import type { GraftPlace } from '../nodes'

const place = (more: Partial<GraftPlace> = {}): GraftPlace => ({
    epoch: 1,
    parent: 7,
    side: 'end',
    ...more,
})

const text = (value: string, more: object = {}) =>
    createElement('text', { text: value, ...more })

/** A tree that shows nowhere, with one part of it in a graft. */
function portal(content: () => React.ReactNode) {
    const graft = createGraft()
    const root = createRoot('none')
    const draw = () => root.render(createPortal(content(), graft))
    draw()
    return { graft, root, draw }
}

beforeEach(() => {
    host.sent.length = 0
})
afterEach(() => void vi.useRealTimers())

describe('a graft', () => {
    it('keeps its views to itself until it has a place', () => {
        const { graft } = portal(() => text('a'))
        expect(host.sent).toEqual([])
        expect(graft.placed).toBe(false)

        graft.setPlace(place({ anchor: 9, anchorName: 'send', side: 'before' }))

        expect(host.sent).toHaveLength(1)
        const [batch] = host.sent
        expect(batch).toMatchObject({
            k: 'graft',
            e: 1,
            p: 7,
            pn: null,
            a: 9,
            an: 'send',
            w: 'before',
        })
        const [create, roots] = batch!.o
        expect(create).toEqual(['c', expect.any(Number), 'text', { text: 'a' }])
        expect(roots).toEqual(['r', [create[1]]])
        expect(graft.placed).toBe(true)
    })

    it('sends what changes later without the place', () => {
        let shown = 'a'
        const { graft, draw } = portal(() => text(shown))
        graft.setPlace(place())
        const view = host.sent[0]!.o[0][1]
        host.sent.length = 0

        shown = 'b'
        draw()

        expect(host.sent).toEqual([
            { s: graft.id, k: 'graft', o: [['u', view, { text: 'b' }]] },
        ])
    })

    it('tells a new place once, and the same place never again', () => {
        const { graft } = portal(() => text('a'))
        graft.setPlace(place())
        host.sent.length = 0

        graft.setPlace(place())
        expect(host.sent).toEqual([])

        graft.setPlace(place({ parent: 8, parentName: 'chat-input-bars' }))
        expect(host.sent).toEqual([
            {
                s: graft.id,
                k: 'graft',
                e: 1,
                p: 8,
                pn: 'chat-input-bars',
                a: null,
                an: null,
                w: 'end',
                o: [],
            },
        ])
    })

    it('starts from nothing under a new number after Phoenix lost it', () => {
        const { graft, draw } = portal(() => text('a'))
        const lost = vi.fn()
        graft.onLost = lost
        graft.setPlace(place())
        const first = graft.id
        host.sent.length = 0

        expect(graftLost(first)).toBe(true)
        // The app keeps what it knows of a graft until the graft ends
        expect(host.sent).toEqual([{ s: first, k: 'graft', x: true }])
        expect(lost).toHaveBeenCalledOnce()
        expect(graft.placed).toBe(false)
        expect(graftLost(first)).toBe(false)
        host.sent.length = 0

        // React goes on. Nothing of it is sent.
        draw()
        expect(host.sent).toEqual([])

        graft.setPlace(place({ parent: 8 }))
        expect(graft.id).not.toBe(first)
        expect(host.sent).toHaveLength(1)
        expect(host.sent[0]).toMatchObject({ s: graft.id, p: 8 })
        expect(host.sent[0]!.o.map((op: unknown[]) => op[0])).toEqual([
            'c',
            'r',
        ])
    })

    it('leaves the screen without a place, and keeps its views for the next one', () => {
        let shown = 'a'
        const { graft, draw } = portal(() => text(shown))
        graft.setPlace(place())
        const first = graft.id
        host.sent.length = 0

        graft.setPlace(null)
        expect(host.sent).toEqual([{ s: first, k: 'graft', x: true }])
        host.sent.length = 0

        shown = 'b'
        draw()
        expect(host.sent).toEqual([])

        graft.setPlace(place())
        expect(host.sent[0]!.o[0]).toEqual([
            'c',
            expect.any(Number),
            'text',
            { text: 'b' },
        ])
    })

    it('takes its views away when React does', () => {
        let shown = true
        const { graft, draw } = portal(() => (shown ? text('a') : null))
        graft.setPlace(place())
        const view = host.sent[0]!.o[0][1]
        host.sent.length = 0

        shown = false
        draw()

        expect(host.sent).toEqual([
            {
                s: graft.id,
                k: 'graft',
                o: [
                    ['r', []],
                    ['d', view],
                ],
            },
        ])
    })

    it('hands the events of its views to their listeners', () => {
        const pressed = vi.fn()
        const { graft } = portal(() => text('a', { onPress: pressed }))
        graft.setPlace(place())
        const view = host.sent[0]!.o[0][1]
        expect(host.sent[0]!.o[0][3]).toEqual({ text: 'a', on: ['press'] })

        expect(dispatchViewEvent(view, 'press', {})).toBe(true)
        expect(pressed).toHaveBeenCalledOnce()

        // A view that Phoenix lost hears nothing anymore
        graftLost(graft.id)
        expect(dispatchViewEvent(view, 'press', {})).toBe(false)
    })

    it('has Phoenix tell a size at its next place too, as long as someone waits for it', () => {
        vi.useFakeTimers()
        const { graft } = portal(() => text('a'))
        graft.setPlace(place())
        const view = host.sent[0]!.o[0][1]
        const told = vi.fn()

        sizeOf(liveNode(view), told)
        graft.setPlace(null)
        graft.setPlace(place())
        expect(host.sent.at(-1)!.o[0][3]).toEqual({ text: 'a', on: ['layout'] })
        dispatchViewEvent(view, 'layout', { width: 30, height: 20 })
        expect(told.mock.calls).toEqual([[{ width: 30, height: 20 }]])

        sizeOf(liveNode(view), told)
        graft.setPlace(null)
        vi.advanceTimersByTime(600)
        expect(told).toHaveBeenLastCalledWith(null)
        graft.setPlace(place())
        expect(host.sent.at(-1)!.o[0][3]).toEqual({ text: 'a' })
    })

    it('is no page: a page that Phoenix stopped showing is none of the grafts', () => {
        const root = createRoot('page')
        root.render(text('a'))
        expect(graftLost(root.surface.id)).toBe(false)
    })
})

describe('one draw of React', () => {
    it('sends the changes of the tree and of its grafts', () => {
        const graft = createGraft()
        const root = createRoot('entry')
        graft.setPlace(place())
        host.sent.length = 0

        root.render(
            createElement(
                'view',
                null,
                text('in the page'),
                createPortal(text('in the graft'), graft),
            ),
        )

        const kinds = host.sent.map(batch => batch.k).sort()
        expect(kinds).toEqual(['entry', 'graft'])
        const texts = (kind: string) =>
            host.sent
                .find(batch => batch.k === kind)!
                .o.filter((op: unknown[]) => op[0] === 'c' && op[2] === 'text')
                .map((op: any[]) => op[3].text)
        expect(texts('entry')).toEqual(['in the page'])
        expect(texts('graft')).toEqual(['in the graft'])
    })
})
