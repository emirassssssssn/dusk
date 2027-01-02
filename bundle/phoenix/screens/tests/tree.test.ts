import { describe, expect, it, vi } from 'vitest'
import type { ViewInfo } from '../views'

vi.mock('../views', () => ({ above: () => [], epoch: () => 3 }))

import {
    isOneScreen,
    meetingPoint,
    ownerOf,
    placeAtEnd,
    placeBeside,
    placeInside,
    placeOfGroup,
    windowOf,
    wrapperIndex,
} from '../tree'

const view = (id: number, children: number[], name?: string): ViewInfo => ({
    id,
    kind: 'view',
    hidden: false,
    windowed: false,
    children,
    ...(name !== undefined && { name }),
})

describe('wrapperIndex', () => {
    it('is the view itself in a row with others', () => {
        expect(wrapperIndex([view(5, [], 'send'), view(4, [5, 6])])).toBe(0)
    })

    it('goes out through nameless views that hold nothing else', () => {
        const path = [
            view(5, [], 'composer.gift'),
            view(4, [5]),
            view(3, [4]),
            view(2, [3, 9]),
        ]
        expect(wrapperIndex(path)).toBe(2)
    })

    it('stops at a view with a name', () => {
        const path = [view(5, [], 'a'), view(4, [5], 'bar'), view(3, [4])]
        expect(wrapperIndex(path)).toBe(0)
    })

    it('goes four views out at most, as the app does when it hides a view', () => {
        const path = [
            view(9, [], 'a'),
            view(8, [9]),
            view(7, [8]),
            view(6, [7]),
            view(5, [6]),
            view(4, [5]),
            view(3, [4]),
        ]
        expect(wrapperIndex(path)).toBe(4)
    })
})

describe('meetingPoint', () => {
    it('finds the first view around both', () => {
        const box = [
            view(27, []),
            view(26, [27]),
            view(23, [24, 26]),
            view(22, [23, 32]),
        ]
        const send = [view(33, []), view(32, [33]), view(22, [23, 32])]
        expect(meetingPoint(box, send)).toEqual({ a: 3, b: 2 })
    })

    it('finds nothing for views of two screens', () => {
        expect(meetingPoint([view(1, [])], [view(2, [])])).toBeUndefined()
    })
})

describe('ownerOf', () => {
    /** Two chats, one over the other: their screens 2 and 3 hang in 1, each with a message box and a button. */
    const screen = view(1, [2, 3])
    const box = [view(21, []), view(20, [21, 22]), view(2, [20]), screen]
    const otherBox = [view(31, []), view(30, [31]), view(3, [30]), screen]
    const boxes = [
        ['below', box],
        ['above', otherBox],
    ] as const

    it('is the one that the view meets first', () => {
        const button = [view(22, []), view(20, [21, 22]), view(2, [20]), screen]
        const own = ownerOf(button, boxes)
        expect(own?.owner).toBe('below')
        expect(own?.meet).toEqual({ a: 1, b: 1 })
        expect(own?.path).toBe(box)
    })

    it('is the nearer one where both meet the view at the same place, and the later one of two as near', () => {
        const between = [view(4, []), screen]
        const far = [view(51, []), view(50, [51]), ...otherBox.slice(1)]
        expect(
            ownerOf(between, [
                ['far', far],
                ['near', box],
            ])?.owner,
        ).toBe('near')
        expect(ownerOf(between, boxes)?.owner).toBe('above')
    })

    it('is nobody for a view of another tree', () => {
        expect(ownerOf([view(9, [])], boxes)).toBeUndefined()
        expect(ownerOf([view(22, []), screen], [])).toBeUndefined()
    })
})

describe('isOneScreen', () => {
    const kind = (id: number, kind: string): ViewInfo => ({
        ...view(id, []),
        kind,
    })
    const test = (a: ViewInfo[], b: ViewInfo[]) =>
        isOneScreen(a, b, meetingPoint(a, b)!)

    it('tells the pages of a navigator apart', () => {
        const pages = kind(1, 'navigator')
        const page = view(2, [])
        expect(test([view(5, []), page, pages], [view(6, []), pages])).toBe(
            false,
        )
        expect(test([view(5, []), page, pages], [view(6, []), page])).toBe(true)
    })

    it('tells a window from the screen below it', () => {
        const top = view(1, [])
        const sheet = kind(2, 'sheet')
        expect(test([view(5, []), sheet, top], [view(6, []), top])).toBe(false)
        expect(test([view(6, []), top], [view(5, []), sheet, top])).toBe(false)
        // Both in the same window
        expect(test([view(5, []), sheet, top], [view(6, []), sheet, top])).toBe(
            true,
        )
    })
})

describe('places', () => {
    const path = [
        view(26, [27]),
        view(23, [24, 26], 'frame'),
        view(22, [23, 32]),
    ]

    it('names the view beside the graft and the view around both', () => {
        expect(placeBeside(path, 0, 'after')).toEqual({
            epoch: 3,
            parent: 23,
            parentName: 'frame',
            anchor: 26,
            side: 'after',
        })
        expect(placeBeside(path, 1, 'before')).toEqual({
            epoch: 3,
            parent: 22,
            anchor: 23,
            anchorName: 'frame',
            side: 'before',
        })
    })

    it('has no place beside the outermost view', () => {
        expect(placeBeside(path, 2, 'after')).toBeNull()
    })

    it('names a view to hang in', () => {
        expect(placeInside(path[1]!, 'start')).toEqual({
            epoch: 3,
            parent: 23,
            parentName: 'frame',
            side: 'start',
        })
    })
})

describe('windowOf', () => {
    const sheet = { ...view(2, [3]), kind: 'sheet', windowed: true }

    it('is the closest window around the view', () => {
        const modal = { ...view(1, [2]), kind: 'modal', windowed: true }
        expect(windowOf([view(4, []), view(3, [4]), sheet, modal])).toBe(sheet)
    })

    it('is none on a screen of its own', () => {
        expect(windowOf([view(4, []), view(3, [4])])).toBeUndefined()
    })
})

describe('placeAtEnd', () => {
    it('is inside a view, after what it has', () => {
        expect(
            placeAtEnd([view(4, [5], 'message.content:1'), view(3, [4])]),
        ).toMatchObject({ epoch: 3, parent: 4, side: 'end' })
    })

    it('is right after a text, which holds no views', () => {
        const text = { ...view(4, [], 'message.content:1'), kind: 'markup' }
        expect(placeAtEnd([text, view(3, [4, 6])])).toMatchObject({
            parent: 3,
            anchor: 4,
            side: 'after',
        })
    })

    it('is nowhere for a view that left', () => {
        expect(placeAtEnd([])).toBeNull()
    })
})

describe('placeOfGroup', () => {
    /** A menu from its children, with the parents that the app tells. */
    const menu = (
        children: Record<number, number[]>,
        names: Record<number, string> = {},
    ): ViewInfo[] => {
        const views: ViewInfo[] = []
        const visit = (id: number, parent?: number) => {
            views.push({
                ...view(id, children[id] ?? [], names[id]),
                ...(parent !== undefined && { parent }),
            })
            for (const child of children[id] ?? []) visit(child, id)
        }
        visit(1)
        return views
    }
    const isRow = (one: ViewInfo) => !!one.name?.startsWith('row.')

    it('is the end of the column that holds the groups', () => {
        const views = menu(
            { 1: [2, 3], 3: [4, 5], 4: [6, 7], 5: [8, 9] },
            { 6: 'row.a', 7: 'row.b', 8: 'row.c', 9: 'row.d' },
        )
        expect(placeOfGroup(views, isRow)).toMatchObject({
            epoch: 3,
            parent: 3,
            side: 'end',
        })
    })

    it('is beside the only group', () => {
        const views = menu(
            { 1: [2, 3], 3: [4], 4: [6, 7] },
            { 6: 'row.a', 7: 'row.b' },
        )
        expect(placeOfGroup(views, isRow)).toMatchObject({
            parent: 3,
            anchor: 4,
            side: 'after',
        })
    })

    it('counts a row that hangs in a view of its own', () => {
        const views = menu(
            {
                1: [3],
                3: [4, 5],
                4: [10, 11],
                5: [12],
                10: [6],
                11: [7],
                12: [8],
            },
            { 6: 'row.a', 7: 'row.b', 8: 'row.c' },
        )
        expect(placeOfGroup(views, isRow)).toMatchObject({
            parent: 3,
            side: 'end',
        })
    })

    it('is the end of the menu when its rows hang right in it', () => {
        const views = menu({ 1: [6, 7] }, { 6: 'row.a', 7: 'row.b' })
        expect(placeOfGroup(views, isRow)).toMatchObject({
            parent: 1,
            side: 'end',
        })
    })

    it('is the end of the menu when no row has a name', () => {
        expect(placeOfGroup(menu({ 1: [2], 2: [3] }), isRow)).toMatchObject({
            parent: 1,
            side: 'end',
        })
    })

    it('is nowhere without a menu', () => {
        expect(placeOfGroup([], isRow)).toBeNull()
    })
})
