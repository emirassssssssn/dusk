import { createElement, createRef, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../host', () => import('./host'))

import {
    FlashList,
    FlatList,
    SectionList,
    Text,
    View,
    VirtualizedList,
} from '../components'
import { phoenix } from './host'
import { clear, draw, ofKind, one, settle, shown, tell, texts } from './screen'
import { ScrollView } from './scroll-view'
import type { Shown } from './host'

beforeEach(() => {
    vi.useFakeTimers()
    clear()
})
afterEach(() => void vi.useRealTimers())

const numbers = (count: number, from = 0) =>
    Array.from({ length: count }, (_, index) => `row ${from + index}`)

const row = ({ item }: { item: unknown }) =>
    createElement(Text, {}, String(item))

/** The view that holds the rows. */
const contentOf = (view: Shown) =>
    shown().find(({ id }) => id === view.children[0])!

/** Phoenix tells how large the list and its rows are. */
function measure(viewport: number, content: number) {
    const view = one('scroll')
    tell(view, 'layout', { width: 400, height: viewport })
    tell(contentOf(view), 'layout', { width: 400, height: content })
}

/** The user scrolls. */
function scroll(offset: number, viewport: number, content: number) {
    const place = { offset, viewport, content }
    tell(one('scroll'), 'scrollOffset', place)
}

/** What Phoenix was last told to scroll to, by the view that it puts at a distance from the top. */
const revealed = () =>
    shown()
        .filter(view => view.props.reveal)
        .map(view => ({ id: view.id, ...(view.props.reveal as object) }))
        .sort((a: any, b: any) => b.seq - a.seq)[0] as any

describe('a list', () => {
    it('draws a few rows at once, with what stands around and between them', () => {
        draw(
            createElement(FlatList, {
                data: ['a', 'b', 'c'],
                renderItem: row,
                ListHeaderComponent: () => createElement(Text, {}, 'top'),
                ListFooterComponent: createElement(Text, {}, 'bottom'),
                ItemSeparatorComponent: () => createElement(Text, {}, '-'),
            }),
        )
        expect(texts()).toEqual(['top', 'a', '-', 'b', '-', 'c', 'bottom'])
    })

    it('says that it is empty', () => {
        draw(
            createElement(FlatList, {
                data: [],
                renderItem: row,
                ListEmptyComponent: createElement(Text, {}, 'nothing here'),
            }),
        )
        expect(texts()).toEqual(['nothing here'])
    })

    it('draws more rows as the user comes near its end', () => {
        draw(createElement(FlatList, { data: numbers(300), renderItem: row }))
        expect(texts()).toEqual(numbers(40))

        // The rows that are there fill more than the two screens below the user
        measure(500, 40 * 50)
        expect(texts()).toHaveLength(40)

        scroll(700, 500, 2000)
        expect(texts()).toHaveLength(80)
        measure(500, 80 * 50)
        scroll(900, 500, 4000)
        expect(texts()).toHaveLength(80)
    })

    it('draws everything after a while if Phoenix tells no sizes', async () => {
        draw(createElement(FlatList, { data: numbers(130), renderItem: row }))
        expect(texts()).toHaveLength(40)
        await settle(300)
        expect(texts()).toHaveLength(80)
        await settle(300)
        await settle(300)
        expect(texts()).toEqual(numbers(130))
    })

    it('goes on if its rows take no room', async () => {
        draw(
            createElement(FlatList, {
                data: numbers(130),
                renderItem: () => createElement(View, { testID: 'hidden' }),
            }),
        )
        measure(500, 20)
        const rows = () =>
            shown().filter(view => view.props.accessibilityId === 'hidden')
        for (let count = 0; count < 4; count++) await settle(300)
        expect(rows()).toHaveLength(130)
    })

    it('only draws the rows that are new', () => {
        const draws = vi.fn(row)
        draw(createElement(FlatList, { data: numbers(300), renderItem: draws }))
        measure(500, 2000)
        scroll(700, 500, 2000)
        expect(draws).toHaveBeenCalledTimes(80)
    })

    it('goes to a row that is not drawn yet', async () => {
        const ref = createRef<any>()
        draw(
            createElement(FlatList, {
                ref,
                data: numbers(300),
                renderItem: row,
            }),
        )
        measure(500, 2000)

        ref.current.scrollToIndex({ index: 150, viewOffset: 8 })
        await settle()
        expect(texts().length).toBeGreaterThan(150)
        const { id, top, animated } = revealed()
        expect([top, animated]).toEqual([8, true])
        const target = shown().find(view => view.id === id)!
        expect(shown(target.children)[0]!.props.text).toBe('row 150')

        // In the middle of the screen, which takes the size of the row
        ref.current.scrollToItem({
            item: 'row 20',
            viewPosition: 0.5,
            animated: false,
        })
        const asked = shown().find(
            view =>
                (view.props.on as string[] | undefined)?.includes('layout') &&
                shown(view.children)[0]?.props.text === 'row 20',
        )!
        tell(asked, 'layout', { width: 400, height: 50 })
        expect(revealed()).toMatchObject({
            id: asked.id,
            top: 225,
            animated: false,
        })
    })

    it('tells once that its end is near', () => {
        const ends = vi.fn()
        draw(
            createElement(FlatList, {
                data: numbers(20),
                renderItem: row,
                onEndReached: ends,
                onEndReachedThreshold: 0.5,
            }),
        )
        measure(500, 2000)
        scroll(100, 500, 2000)
        expect(ends).not.toHaveBeenCalled()

        scroll(1300, 500, 2000)
        scroll(1400, 500, 2000)
        expect(ends.mock.calls).toEqual([[{ distanceFromEnd: 200 }]])
    })

    it('tells of its end only once the last rows have their sizes', async () => {
        const ends = vi.fn()
        draw(
            createElement(FlatList, {
                data: numbers(100 + 40),
                renderItem: row,
                onEndReached: ends,
                onEndReachedThreshold: 1,
            }),
        )
        const screen = new ScrollView(500)
        await screen.wait()
        // So far that the last rows come in at once
        await screen.drag(40 * 50 - 600)
        await screen.drag(80 * 50 - 600)
        await screen.drag(120 * 50 - 600)
        expect(texts()).toHaveLength(140)
        expect(ends).not.toHaveBeenCalled()

        await screen.drag(140 * 50 - 900)
        expect(ends.mock.calls).toEqual([[{ distanceFromEnd: 400 }]])
    })

    it('tells of its end although the last rows take no room', async () => {
        const ends = vi.fn()
        draw(
            createElement(FlatList, {
                data: numbers(130),
                renderItem: row,
                onEndReached: ends,
                onEndReachedThreshold: 1,
            }),
        )
        const screen = new ScrollView(500, (_, [text]) =>
            Number(String(text).slice(4)) < 40 ? 50 : 0,
        )
        await screen.drag(40 * 50 - 600)
        for (let count = 0; count < 4; count++) await screen.wait()
        expect(texts()).toHaveLength(130)
        expect(ends).toHaveBeenCalledTimes(1)
    })
})

describe('a list that knows how high its rows are', () => {
    const size = 20
    const rows = { length: 100_000 }

    const huge = (more: object = {}) =>
        createElement(VirtualizedList, {
            data: rows,
            getItem: (_: unknown, index: number) => index,
            getItemCount: (data: typeof rows) => data.length,
            getItemLayout: (_: unknown, index: number) => ({
                index,
                length: size,
                offset: 12 + size * index,
            }),
            initialNumToRender: 25,
            keyExtractor: String,
            renderItem: row,
            contentContainerStyle: { paddingVertical: 12 },
            ...more,
        })

    /** The height of the rows that are not drawn, before and after the ones that are. */
    const gaps = () => {
        const inside = contentOf(one('scroll')).children.map(
            id => phoenix.views.get(id)!,
        )
        const height = (view: Shown) =>
            view.children.length ? 0 : Number(view.props.height)
        return [height(inside[0]!), height(inside.at(-1)!)]
    }

    const length = rows.length * size

    it('draws only the rows near the screen, and keeps the room of the others', () => {
        draw(huge())
        expect(texts()).toHaveLength(25)
        expect(gaps()).toEqual([0, length - 25 * size])

        measure(600, length + 24)
        const near = texts().map(Number)
        expect(near[0]).toBe(0)
        expect(near.length).toBeGreaterThanOrEqual(75)
        expect(near.length).toBeLessThan(90)

        scroll(1_000_000, 600, length + 24)
        const far = texts().map(Number)
        expect(far[0]).toBeGreaterThan(49_900)
        expect(far[0]).toBeLessThan(50_000)
        expect(far.at(-1)).toBeGreaterThan(50_030)
        expect(far.length).toBeLessThan(130)
        const [before, after] = gaps()
        expect(before! + far.length * size + after!).toBe(length)

        // A small move keeps the rows as they are
        const { made } = phoenix
        scroll(1_000_040, 600, length + 24)
        expect(phoenix.made).toBe(made)
    })

    it('has the rows of a place before it goes there', async () => {
        const ref = createRef<any>()
        draw(huge({ ref }))
        measure(600, length + 24)

        ref.current.scrollToOffset({ offset: 400_000, animated: false })
        const content = contentOf(one('scroll'))
        expect(content.props.reveal).toBeUndefined()
        await settle()
        expect(content.props.reveal).toEqual({
            seq: expect.any(Number),
            animated: false,
            top: -400_000,
        })
        const there = texts().map(Number)
        expect(there[0]).toBeLessThan(19_999)
        expect(there.at(-1)).toBeGreaterThan(20_030)

        // Past the end there are only the last rows
        ref.current.scrollToOffset({ offset: 1e9, animated: false })
        await settle()
        expect(texts().at(-1)).toBe('99999')
        expect(texts().length).toBeGreaterThan(30)
    })

    it('stays small if Phoenix tells no sizes', async () => {
        draw(huge())
        for (let count = 0; count < 12; count++) await settle(300)
        expect(texts().length).toBeGreaterThan(200)
        expect(texts().length).toBeLessThan(300)
    })
})

describe('a list that starts at its end', () => {
    /** The newest entry comes first in the data and shows at the bottom. */
    const entries = (count: number) => numbers(count).reverse()
    const list = (count: number, more: object = {}) =>
        createElement(FlatList, {
            data: entries(count),
            inverted: true,
            renderItem: row,
            keyExtractor: String,
            ...more,
        })

    it('has the first row at the bottom and stays there', () => {
        const again = draw(list(3))
        expect(texts()).toEqual(['row 0', 'row 1', 'row 2'])
        const { id } = contentOf(one('scroll'))
        expect(revealed().id).toBe(id)
        expect(revealed().top).toBeLessThan(-1e6)

        measure(100, 150)
        const { seq } = revealed()
        again(list(4))
        expect(texts().at(-1)).toBe('row 3')
        expect(revealed().seq).toBeGreaterThan(seq)
    })

    it('lets the user read older rows while new ones come', () => {
        const again = draw(list(20))
        measure(500, 1000)
        scroll(500, 500, 1000)
        scroll(120, 500, 1000)

        const { seq } = revealed()
        again(list(21))
        measure(500, 1050)
        expect(revealed().seq).toBe(seq)

        // Back at the bottom, it follows again
        scroll(530, 500, 1050)
        again(list(22))
        expect(revealed().seq).toBeGreaterThan(seq)
    })

    it('keeps the place of the user when it draws older rows above', async () => {
        draw(list(500))
        // While the user is at the end, it draws some rows more than the screen shows
        measure(500, 40 * 50)
        for (let count = texts().length; count < 240; count += 40)
            measure(500, texts().length * 50)
        const count = texts().length
        expect(count).toBe(240)
        expect(texts()[0]).toBe('row 260')

        const content = count * 50
        scroll(content - 500, 500, content)
        scroll(900, 500, content)
        await settle(150)
        expect(texts().length).toBe(280)
        const { id, top } = revealed()
        const oldest = shown().find(view => view.id === id)!
        expect(shown(oldest.children)[0]!.props.text).toBe('row 260')
        expect(top).toBe(-900)
    })

    it('leaves room for what stands above its rows', async () => {
        draw(
            list(500, {
                ListFooterComponent: createElement(Text, null, 'older'),
            }),
        )
        const footer = phoenix.views.get(contentOf(one('scroll')).children[0]!)!
        expect(texts()[0]).toBe('older')
        tell(footer, 'layout', { width: 400, height: 60 })
        // One text is the footer's
        const rows = () => texts().length - 1
        measure(500, rows() * 50 + 60)
        for (let count = rows(); count < 240; count += 40)
            measure(500, rows() * 50 + 60)
        expect(rows()).toBe(240)

        const content = 240 * 50 + 60
        scroll(content - 500, 500, content)
        scroll(900, 500, content)
        await settle(150)
        expect(revealed().top).toBe(60 - 900)
    })

    it('tells that the user is at its last row, which is the one at the top', () => {
        const reached = vi.fn()
        draw(
            list(20, {
                onEndReached: ({ distanceFromEnd }: any) =>
                    reached(distanceFromEnd),
                onEndReachedThreshold: 0.1,
            }),
        )
        // Phoenix shows the top until it scrolled to the end
        measure(500, 1000)
        scroll(500, 500, 1000)
        expect(reached).not.toHaveBeenCalled()

        scroll(300, 500, 1000)
        expect(reached).not.toHaveBeenCalled()
        scroll(40, 500, 1000)
        expect(reached.mock.calls).toEqual([[40]])
    })

    it('draws few rows again when a search ends', () => {
        const again = draw(list(5))
        measure(500, 250)
        again(list(5000))

        expect(texts().length).toBe(40)
        expect(texts().at(-1)).toBe('row 4999')
    })

    it('keeps its rows while old ones leave for new ones', () => {
        const window = (from: number) =>
            list(0, { data: numbers(300, from).reverse() })
        const again = draw(window(0))
        const [oldest] = texts()
        again(window(3))

        expect(texts()[0]).toBe(oldest)
        expect(texts().at(-1)).toBe('row 302')
    })

    it('counts from its end for scripts', () => {
        const ref = createRef<any>()
        const places = vi.fn()
        draw(
            list(20, {
                ref,
                onScroll: ({ nativeEvent }: any) =>
                    places(nativeEvent.contentOffset.y),
            }),
        )
        measure(500, 1000)
        scroll(500, 500, 1000)
        scroll(380, 500, 1000)
        expect(places.mock.calls).toEqual([[0], [120]])

        ref.current.scrollToOffset({ offset: 200 })
        expect(revealed().top).toBe(-300)
        ref.current.scrollToOffset({ offset: 0 })
        expect(revealed().top).toBeLessThan(-1e6)
        ref.current.scrollToEnd()
        expect(revealed().top + 0).toBe(0)
    })
})

describe('a list that starts at its end, on a phone', () => {
    interface Entry {
        id: string
    }
    /** So many entries, the newest one first. */
    const entries = (count: number, newest: number): Entry[] =>
        Array.from({ length: count }, (_, index) => ({
            id: String(newest - index),
        }))
    const entry = ({ item }: { item: Entry }) =>
        createElement(Text, {}, item.id)

    let setData: (data: Entry[]) => void
    let setFooter: (shown: boolean) => void
    const ends = vi.fn()

    /** A page with such a list, as a plugin has for a log. */
    function Page({ data: first, footer = false, ...more }: any) {
        const [data, take] = useState<Entry[]>(first)
        const [hasFooter, show] = useState<boolean>(footer)
        setData = take
        setFooter = show
        return createElement(FlatList, {
            inverted: true,
            data,
            renderItem: entry,
            keyExtractor: (item: Entry) => item.id,
            onEndReached: ends,
            onEndReachedThreshold: 0.5,
            ListFooterComponent: hasFooter
                ? createElement(Text, {}, 'loading')
                : null,
            ...more,
        })
    }

    async function open(
        data: Entry[],
        more: object = {},
        heightOf = (_: Shown, [text]: unknown[]): number =>
            text === 'loading' ? 60 : 50,
    ) {
        ends.mockClear()
        draw(createElement(Page, { data, ...more }))
        const screen = new ScrollView(500, heightOf)
        await screen.wait(1000)
        return screen
    }

    it('shows the newest row first, and draws enough for a swipe', async () => {
        const screen = await open(entries(500, 1000))
        expect(texts()).toHaveLength(240)
        expect(texts().at(-1)).toBe('1000')
        expect(screen.seen()).toBe('991, 0 hidden')
    })

    it('never moves what the user reads while older rows come above', async () => {
        const screen = await open(entries(500, 1000), {
            style: { paddingVertical: 10 },
            contentContainerStyle: { paddingTop: 12, paddingBottom: 30 },
            ListFooterComponent: createElement(Text, {}, 'loading'),
        })
        const drawn = new Set<number>()
        while (screen.offset > 0) {
            const wanted = Math.max(0, screen.offset - 420)
            const wish = screen.seen(wanted)
            await screen.drag(wanted)
            expect(screen.seen()).toBe(wish)
            drawn.add(texts().length)
        }
        // It drew them 40 at a time, and told of the end once it was there
        expect([...drawn]).toEqual([241, 281, 321, 361, 401, 441, 481, 501])
        expect(ends).toHaveBeenCalledTimes(1)
    })

    it('draws no rows above the user while the list rolls', async () => {
        const screen = await open(entries(500, 1000))
        await screen.drag(2100)
        expect(texts()).toHaveLength(240)

        // Phoenix chose where to stop before, so more rows above would stand there instead
        screen.swipe(-1700)
        const wish = screen.seen(400)
        await screen.wait(480)
        expect(screen.seen()).toBe(wish)
        expect(texts()).toHaveLength(240)

        await screen.wait(600)
        expect(screen.seen()).toBe(wish)
        expect(texts().length).toBeGreaterThan(240)
    })

    it('draws them too if Phoenix does not tell that the list rests', async () => {
        await open(entries(500, 1000))
        // It tells nothing if the finger brings the list back to where it last came to rest
        const place = { viewport: 500, content: 240 * 50 }
        tell(one('scroll'), 'scrollOffset', { offset: 1900, ...place })
        await settle(100)
        tell(one('scroll'), 'scrollOffset', { offset: 1800, ...place })
        await settle(100)
        expect(texts()).toHaveLength(240)
        await settle(150)
        expect(texts()).toHaveLength(280)
    })

    it('holds still while a page of older rows comes, and asks for one page at a time', async () => {
        const screen = await open(entries(30, 1000))
        ends.mockClear()
        await screen.drag(200)
        expect(ends).toHaveBeenCalledTimes(1)
        expect(screen.seen()).toBe('975, 0 hidden')

        setData(entries(60, 1000))
        await screen.wait()
        expect(screen.seen()).toBe('975, 0 hidden')
        expect(texts()).toHaveLength(60)
        await screen.wait(2000)
        expect(ends).toHaveBeenCalledTimes(1)

        // Near the end again, which is another one now
        await screen.drag(200)
        expect(screen.seen()).toBe('945, 0 hidden')
        expect(ends).toHaveBeenCalledTimes(2)
    })

    it('asks for more as long as what came is not enough', async () => {
        const screen = await open(entries(30, 1000))
        ends.mockClear()
        await screen.drag(0)
        expect(ends).toHaveBeenCalledTimes(1)
        // Two rows are less than half a screen
        setData(entries(32, 1000))
        await screen.wait()
        expect(screen.seen()).toBe('971, 0 hidden')
        expect(ends).toHaveBeenCalledTimes(2)
    })

    it('holds still while something comes and goes above its rows', async () => {
        const screen = await open(entries(30, 1000))
        await screen.drag(600)
        const wish = '983, 0 hidden'
        expect(screen.seen()).toBe(wish)

        setFooter(true)
        await screen.wait()
        expect(texts()[0]).toBe('loading')
        expect(screen.seen()).toBe(wish)

        setFooter(false)
        await screen.wait()
        expect(texts()[0]).toBe('971')
        expect(screen.seen()).toBe(wish)

        // It goes again after Phoenix told how high it is, and before it tells where the list is with it
        setFooter(true)
        await screen.wait(16)
        setFooter(false)
        await screen.wait()
        expect(screen.seen()).toBe(wish)

        // It counts for no row that comes later
        setFooter(true)
        await screen.wait()
        setData(entries(60, 1000))
        setFooter(false)
        await screen.wait()
        expect(screen.seen()).toBe(wish)
        await screen.drag(100)
        expect(screen.seen()).toBe('943, 0 hidden')
        setData(entries(90, 1000))
        await screen.wait()
        expect(screen.seen()).toBe('943, 0 hidden')
    })

    it('stays where the user is when rows below them come, go or get another key', async () => {
        const screen = await open(entries(500, 1000))
        await screen.drag(5000)
        const wish = '861, 0 hidden'
        expect(screen.seen()).toBe(wish)

        const steps: Record<string, Entry[]> = {
            'new ones': entries(503, 1003),
            'the newest one gone': entries(502, 1002),
            'the newest one under another key': [
                { id: 'sent' },
                ...entries(501, 1001),
            ],
            'one of the others gone': entries(501, 1001).filter(
                ({ id }) => id !== '995',
            ),
            'many new ones': entries(600, 1100),
        }
        for (const [what, data] of Object.entries(steps)) {
            setData(data)
            await screen.wait()
            expect(screen.seen(), what).toBe(wish)
        }
    })

    it('stays where the user is when rows above them leave or come', async () => {
        const screen = await open(entries(90, 1000))
        await screen.drag(2000)
        const wish = '951, 0 hidden'
        expect(screen.seen()).toBe(wish)

        const steps: Record<string, Entry[]> = {
            'the oldest one gone': entries(89, 1000),
            'a new one, and the oldest one gone': entries(89, 1001),
            'one between gone': entries(89, 1001).filter(
                ({ id }) => id !== '930',
            ),
            'that one back': entries(89, 1001),
            'every second one gone': entries(89, 1001).filter(
                ({ id }) => Number(id) % 2,
            ),
            'all of them back': entries(89, 1001),
            'older ones gone, and many new ones': entries(95, 1040),
        }
        for (const [what, data] of Object.entries(steps)) {
            setData(data)
            await screen.wait()
            expect(screen.seen(), what).toBe(wish)
        }

        // The row at the top leaves too. Those below stay where they are, and an older one takes its place.
        setData(entries(95, 1040).filter(({ id }) => id !== '951'))
        await screen.wait()
        expect(screen.seen()).toBe('950, 0 hidden')
    })

    it('knows how high each row is for that', async () => {
        const heightOf = (_: Shown, [id]: unknown[]) =>
            20 + (Number(id) % 7) * 10
        const screen = await open(entries(90, 1000), {}, heightOf)
        await screen.drag(1000)
        const wish = screen.seen()
        for (const gone of ['915', '920', '925']) {
            expect(texts()).toContain(gone)
            setData(entries(90, 1000).filter(({ id }) => id !== gone))
            await screen.wait()
            expect(screen.seen(), gone).toBe(wish)
        }
    })

    it('lets the user read on while new lines push the oldest ones out', async () => {
        const screen = await open(entries(90, 1000))
        await screen.drag(3000)
        const place = () => Number.parseInt(screen.seen(), 10)
        const before = place()

        // A new line every third picture, and the finger all the time
        for (let picture = 0; picture < 60; picture++) {
            if (picture % 3 === 0) setData(entries(90, 1001 + picture / 3))
            screen.pull(-15)
            await screen.wait(16)
        }
        await screen.wait()
        // The finger moved by 900, which is 18 rows
        expect(before - place()).toBeGreaterThanOrEqual(12)
        expect(before - place()).toBeLessThanOrEqual(19)
    })

    it('knows its rows again by themselves if their keys hold their place', async () => {
        const data = entries(500, 1000)
        const screen = await open(data, {
            keyExtractor: (item: Entry, index: number) => `${item.id}-${index}`,
        })
        await screen.drag(5000)
        setData([{ id: 'new' }, ...data])
        await screen.wait()
        expect(screen.seen()).toBe('861, 0 hidden')
    })

    it('starts anew with other rows, as after a search', async () => {
        const screen = await open(entries(500, 1000))
        await screen.drag(5000)
        setData(entries(500, 9000))
        await screen.wait()
        expect(texts().at(-1)).toBe('9000')
        expect(texts().length).toBeLessThan(500)

        setData([])
        await screen.wait()
        expect(texts()).toEqual([])
        setData(entries(5, 1000))
        await screen.wait()
        expect(texts()).toHaveLength(5)
    })

    it('goes to a row that it did not draw yet', async () => {
        const ref = createRef<any>()
        const screen = await open(entries(500, 1000), { ref })
        await screen.drag(5000)
        ref.current.scrollToIndex({ index: 300, animated: false })
        await screen.wait()
        // At the start of a list that starts at its end, which is the bottom
        expect(screen.seen()).toBe('691, 0 hidden')
    })

    it.each([
        ['drawn', 30, '961, 0 hidden'],
        ['not drawn yet', 300, '691, 0 hidden'],
    ])(
        'goes from its end to a row that is %s, and stays there',
        async (_, index, wish) => {
            for (const animated of [false, true]) {
                clear()
                const ref = createRef<any>()
                const data = entries(500, 1000)
                const screen = await open(data, { ref })
                ref.current.scrollToIndex({ index, animated })
                await screen.wait(1000)
                expect(screen.seen()).toBe(wish)

                setData(entries(501, 1001))
                await screen.wait(1000)
                expect(screen.seen()).toBe(wish)
            }
        },
    )

    it('opens at the row that it should start with', async () => {
        for (const count of [60, 500]) {
            clear()
            const data = entries(count, 1000)
            const screen = await open(data, { initialScrollIndex: 30 })
            expect(screen.seen()).toBe('961, 0 hidden')
        }
    })

    it('goes on with new rows if code sent it where it was', async () => {
        const ref = createRef<any>()
        const screen = await open(entries(60, 1000), { ref })
        ref.current.scrollToIndex({ index: 0, animated: false })
        setData(entries(61, 1001))
        await screen.wait()
        expect(screen.seen()).toBe('992, 0 hidden')
        setData(entries(62, 1002))
        await screen.wait()
        expect(screen.seen()).toBe('993, 0 hidden')
    })

    it('stays at its end if code asks for a place before the rows have one', async () => {
        const ref = createRef<any>()
        draw(createElement(Page, { data: entries(60, 1000), ref }))
        ref.current.scrollToOffset({ offset: 1000, animated: false })
        const screen = new ScrollView(500)
        await screen.wait(1000)
        expect(screen.seen()).toBe('991, 0 hidden')
    })

    it('goes where code sends it although a new row comes right then', async () => {
        const ref = createRef<any>()
        const screen = await open(entries(60, 1000), { ref })
        ref.current.scrollToOffset({ offset: 1000, animated: false })
        setData(entries(61, 1001))
        await screen.wait()
        expect(screen.seen()).toBe('971, 0 hidden')
    })

    it('goes to a place that code counts from its end', async () => {
        const ref = createRef<any>()
        const screen = await open(entries(60, 1000), { ref })
        ref.current.scrollToOffset({ offset: 1000, animated: false })
        await screen.wait()
        expect(screen.seen()).toBe('971, 0 hidden')
        ref.current.scrollToEnd({ animated: false })
        await screen.wait()
        expect(screen.seen()).toBe('941, 0 hidden')
        ref.current.scrollToOffset({ offset: 0, animated: false })
        await screen.wait()
        expect(screen.seen()).toBe('991, 0 hidden')
    })

    /** The newest entry comes and the oldest one leaves, as in a log that is full. */
    const turned = (data: Entry[], times = 1) => [
        ...entries(times, Number(data[0]!.id) + times),
        ...data.slice(0, -times),
    ]

    it('goes where code sends it although rows come and go on the way', async () => {
        const changes: Record<string, (data: Entry[]) => void> = {
            'something above the rows': () => setFooter(true),
            'a new row for the oldest one': data => setData(turned(data)),
            'older rows': data => setData([...data, ...entries(20, 910)]),
            'a new row': data => setData([{ id: '1001' }, ...data]),
        }
        for (const [what, change] of Object.entries(changes))
            for (const isAway of [true, false])
                for (const viewPosition of [0, 0.5, 1])
                    for (const animated of [false, true])
                        for (const later of [0, 16, 96, 272]) {
                            clear()
                            const ref = createRef<any>()
                            const data = entries(90, 1000)
                            const screen = await open(data, { ref })
                            if (isAway) await screen.drag(2000, 1000)
                            ref.current.scrollToIndex({
                                index: 60,
                                animated,
                                viewPosition,
                            })
                            await screen.wait(later)
                            change(data)
                            await screen.wait(1000)
                            const how = { what, isAway, animated, later }
                            expect(
                                screen.placeOf('940'),
                                JSON.stringify(how),
                            ).toBe((1 - viewPosition) * 450)
                        }
    })

    it('goes where a row sends it in the moment in which it gets its size', async () => {
        for (const later of [0, 16, 32]) {
            clear()
            const ref = createRef<any>()
            const data = entries(90, 1000)
            const jump = vi.fn(() =>
                ref.current.scrollToIndex({
                    index: 60,
                    viewPosition: 1,
                    animated: false,
                }),
            )
            const screen = await open(data, {
                ref,
                renderItem: ({ item }: { item: Entry }) =>
                    createElement(
                        View,
                        { onLayout: item.id === '905' ? jump : undefined },
                        createElement(Text, {}, item.id),
                    ),
            })
            await screen.drag(0, 1000)
            // The row comes together with others above the user, for which the list holds still in the same picture
            setData([...data, ...entries(20, 910)])
            for (let at = 0; !jump.mock.calls.length && at < 50; at++)
                await screen.wait(16)
            expect(jump).toHaveBeenCalledTimes(1)
            await screen.wait(later)
            setFooter(true)
            await screen.wait(1000)
            expect(screen.placeOf('940'), `after ${later} ms`).toBe(0)
        }
    })

    it('rolls to its place although the phone leaves pictures out', async () => {
        for (const later of [64, 128, 192, 224, 256]) {
            clear()
            const ref = createRef<any>()
            const screen = await open(entries(90, 1000), { ref })
            ref.current.scrollToIndex({ index: 60, viewPosition: 1 })
            await screen.wait(96)
            screen.stall(48)
            await screen.wait(later)
            setFooter(true)
            await screen.wait(1000)
            expect(screen.placeOf('940'), `after ${later} ms`).toBe(0)
        }
    })

    it('stays at its end when a row there gets longer', async () => {
        let setLong: (isLong: boolean) => void = () => {}
        const Long = () => {
            const [isLong, set] = useState(false)
            setLong = set
            return createElement(Text, {}, isLong ? 'long' : 'short')
        }
        const screen = await open(
            entries(60, 1000),
            {
                renderItem: ({ item }: { item: Entry }) =>
                    item.id === '998' ? createElement(Long) : entry({ item }),
            },
            (_, [text]) => (text === 'long' ? 300 : 50),
        )
        expect(screen.seen()).toBe('991, 0 hidden')
        setLong(true)
        await screen.wait()
        // The row takes the room of five more
        expect(screen.seen()).toBe('996, 0 hidden')

        await screen.drag(1000)
        setLong(false)
        await screen.wait()
        expect(screen.seen()).toBe('961, 0 hidden')
    })

    it('goes to its newest row although more of them come on the way', async () => {
        for (const later of [0, 16, 96, 240]) {
            clear()
            const ref = createRef<any>()
            const data = entries(90, 1000)
            const screen = await open(data, { ref })
            await screen.drag(1000, 1000)
            ref.current.scrollToOffset({ offset: 0 })
            await screen.wait(later)
            setData(turned(data))
            await screen.wait(1000)
            expect(screen.seen(), `after ${later} ms`).toBe('992, 0 hidden')
            setData(turned(data, 3))
            await screen.wait(1000)
            expect(screen.seen(), `after ${later} ms`).toBe('994, 0 hidden')
        }
    })

    it('rolls on to its newest row although it is drawn again on the way', async () => {
        for (const later of [0, 96]) {
            clear()
            const ref = createRef<any>()
            const data = entries(60, 1000)
            const screen = await open(data, { ref })
            await screen.drag(500, 1000)
            ref.current.scrollToOffset({ offset: 0 })
            await screen.wait(later)
            setData([...data])
            await screen.wait(48)
            expect(screen.offset, `after ${later} ms`).toBeLessThan(2000)
            await screen.wait(1000)
            expect(screen.offset, `after ${later} ms`).toBe(screen.end)
        }
    })

    it('goes there at once if something comes or leaves on the way', async () => {
        const data = entries(60, 1000)
        const changes = [
            () => setData([{ id: '1001' }, ...data]),
            () => setData(data.slice(1)),
            () => setData(turned(data)),
            () => setData([...data, ...entries(3, 940)]),
            () => setData(data.slice(0, -1)),
            () => setFooter(true),
        ]
        for (const change of changes) {
            clear()
            const ref = createRef<any>()
            const screen = await open(data, { ref })
            await screen.drag(500, 1000)
            ref.current.scrollToOffset({ offset: 0 })
            await screen.wait(96)
            change()
            // In the same picture, as the rows would stand elsewhere in it otherwise
            await screen.wait(16)
            expect(screen.offset, `${change}`).toBe(screen.end)
            await screen.wait(1000)
            expect(screen.offset, `${change}`).toBe(screen.end)
        }
    })

    it('stays at its end when the keyboard opens or a row there grows, also after a call', async () => {
        let grow = () => {}
        const Newest = () => {
            const [isLong, set] = useState(false)
            grow = () => set(true)
            return createElement(Text, {}, isLong ? 'long' : 'short')
        }
        const more = {
            renderItem: ({ item }: { item: Entry }) =>
                item.id === '1000' ? createElement(Newest) : entry({ item }),
        }
        const changes: Array<(screen: ScrollView) => void> = [
            screen => void (screen.viewport = 250),
            () => grow(),
        ]
        const data = entries(60, 1000)
        // The list waits a while for what the call did, and looks again some time later
        const times = [0, 96, 256, 272, 336, 400, 480, 600]
        for (const change of changes)
            for (const from of [0, 400])
                for (const animated of [false, true])
                    for (const later of times) {
                        clear()
                        const ref = createRef<any>()
                        const screen = await open(
                            data,
                            { ref, ...more },
                            (_, [text]) => (text === 'long' ? 250 : 50),
                        )
                        if (from) await screen.drag(screen.end - from, 1000)
                        ref.current.scrollToOffset({ offset: 0, animated })
                        await screen.wait(later)
                        change(screen)
                        await screen.wait(16)
                        // A row can come before Phoenix tells where the list is now
                        setData([{ id: '1001' }, ...data])
                        await screen.wait(1000)
                        const how = JSON.stringify({ from, animated, later })
                        expect(screen.offset, how).toBe(screen.end)
                        setData([...entries(6, 1006), ...data])
                        await screen.wait()
                        expect(screen.offset, how).toBe(screen.end)
                    }
    })

    it('goes on with new rows after a call that moved it nowhere', async () => {
        const calls: Array<[number, (list: any) => void]> = [
            [8, list => list.scrollToEnd()],
            [8, list => list.scrollToIndex({ index: 3 })],
            [8, list => list.scrollToIndex({ index: 5, viewPosition: 1 })],
            [60, list => list.scrollToIndex({ index: 1, viewPosition: 1 })],
            [60, list => list.scrollToOffset({ offset: 20, animated: false })],
        ]
        for (const [count, call] of calls)
            for (const later of [0, 32, 100, 200, 400]) {
                clear()
                const ref = createRef<any>()
                const data = entries(count, 1000)
                const screen = await open(data, { ref })
                call(ref.current)
                await screen.wait(later)
                setData([...entries(3, 1003), ...data])
                await screen.wait(1000)
                setData([...entries(23, 1023), ...data])
                await screen.wait(1000)
                const how = `${call} ${later} ms`
                expect(screen.seen(), how).toBe('1014, 0 hidden')
            }
    })

    it('goes on with new rows if a row just changed, and a call moved it nowhere', async () => {
        const ref = createRef<any>()
        const data = entries(8, 1000)
        const screen = await open(data, { ref })
        // The new row isn't measured yet when the call comes, and takes the same room as the one before
        setData([{ id: 'sent' }, ...data.slice(1)])
        await settle()
        ref.current.scrollToEnd()
        await screen.wait(1000)
        setData([...entries(6, 1006), ...data])
        await screen.wait(1000)
        expect(screen.seen()).toBe('997, 0 hidden')
    })

    it('goes where the last call sends it', async () => {
        const newest = (list: any) =>
            list.scrollToOffset({ offset: 0, animated: false })
        const first = (list: any) =>
            list.scrollToIndex({ index: 0, animated: false })
        const to = (index: number, viewPosition: number) => (list: any) =>
            list.scrollToIndex({ index, viewPosition, animated: false })
        const calls: Array<[(list: any) => void, (list: any) => void, string]> =
            [
                [to(60, 1), newest, '991'],
                [to(60, 0), first, '991'],
                [to(300, 1), newest, '991'],
                [to(300, 0), first, '991'],
                [list => list.scrollToEnd(), newest, '991'],
                [to(300, 1), to(60, 1), '940'],
                [to(60, 0.5), to(300, 1), '700'],
                [newest, to(60, 1), '940'],
            ]
        for (const [one, other, wish] of calls) {
            clear()
            const ref = createRef<any>()
            const screen = await open(entries(400, 1000), { ref })
            one(ref.current)
            other(ref.current)
            await screen.wait(1000)
            expect(screen.seen(), `${one} ${other}`).toBe(`${wish}, 0 hidden`)
        }
    })

    it('goes where code sends it, and comes back, on a slow phone', async () => {
        for (const stall of [0, 240, 300, 1200])
            for (const viewPosition of [0, 1])
                for (const animated of [false, true]) {
                    clear()
                    const ref = createRef<any>()
                    const data = entries(400, 1000)
                    const screen = await open(data, { ref })
                    const how = JSON.stringify({ stall, viewPosition })
                    ref.current.scrollToIndex({
                        index: 300,
                        animated,
                        viewPosition,
                    })
                    screen.stall(stall)
                    await screen.wait(3000)
                    const place = (1 - viewPosition) * 450
                    expect(screen.placeOf('700'), how).toBe(place)

                    ref.current.scrollToEnd({ animated })
                    screen.stall(stall)
                    await screen.wait(3000)
                    expect(screen.seen(), how).toBe('601, 0 hidden')

                    ref.current.scrollToOffset({ offset: 0, animated })
                    screen.stall(stall)
                    await screen.wait(3000)
                    setData(turned(data))
                    await screen.wait(1000)
                    expect(screen.seen(), how).toBe('992, 0 hidden')
                }
    })

    it('goes to the same row if others come and go in the same turn', async () => {
        const data = entries(400, 1000)
        const without = (...gone: string[]) =>
            data.filter(({ id }) => !gone.includes(id))
        const copies = data.map(item => ({ ...item }))
        const changes: Array<[Entry[], string]> = [
            [[...entries(2, 1002), ...data], '700'],
            [without('990'), '700'],
            // Of these, the list has drawn none
            [without('750', '740', '730'), '700'],
            [[...entries(2, 1002), ...without('750', '990')], '700'],
            // The row itself left, so the next older one takes its place
            [[...entries(2, 1002), ...without('700')], '699'],
        ]
        const byId = (item: Entry) => item.id
        const byPlace = (item: Entry, index: number) => `${item.id}-${index}`
        const renewed: typeof changes = [
            [
                [
                    ...entries(2, 1002),
                    ...copies.filter(({ id }) => id !== '750'),
                ],
                '700',
            ],
        ]
        for (const [keyExtractor, all] of [
            [byId, [...changes, ...renewed]],
            [byPlace, changes],
        ] as const)
            for (const [next, wish] of all) {
                clear()
                const ref = createRef<any>()
                const jump = () => {
                    ref.current.scrollToIndex({
                        index: 300,
                        viewPosition: 1,
                        animated: false,
                    })
                    setData(next)
                }
                const screen = await open(data, {
                    ref,
                    keyExtractor,
                    renderItem: ({ item }: { item: Entry }) =>
                        createElement(Text, { onPress: jump }, item.id),
                })
                expect(tell(ofKind('text').at(-1)!, 'press')).toBe(true)
                await screen.wait(1000)
                expect(screen.seen()).toBe(`${wish}, 0 hidden`)
            }
    })

    it('goes to its end although older rows come in the same turn', async () => {
        const ref = createRef<any>()
        const data = entries(300, 1000)
        const jump = () => {
            ref.current.scrollToEnd({ animated: false })
            setData([...data, ...entries(30, 700)])
        }
        const screen = await open(data, {
            ref,
            renderItem: ({ item }: { item: Entry }) =>
                createElement(Text, { onPress: jump }, item.id),
        })
        expect(tell(ofKind('text').at(-1)!, 'press')).toBe(true)
        await screen.wait(1000)
        expect(screen.seen()).toBe('671, 0 hidden')
    })

    it('has what separates two rows between them, also when older ones come', async () => {
        const separated = {
            ItemSeparatorComponent: () => createElement(Text, {}, '-'),
        }
        const heightOf = (_: Shown, all: unknown[]) =>
            all.reduce((sum: number, text) => sum + (text === '-' ? 8 : 50), 0)
        const data = entries(60, 1000)
        const screen = await open(data, separated, heightOf)
        expect(texts().slice(0, 3)).toEqual(['941', '-', '942'])
        expect(texts().at(-1)).toBe('1000')

        await screen.drag(300)
        const wish = screen.placeOf('950')
        setData([...data, ...entries(20, 940)])
        await screen.wait()
        expect(screen.placeOf('950')).toBe(wish)
        setData(data)
        await screen.wait()
        expect(screen.placeOf('950')).toBe(wish)

        // At the top, the row that was the last one gets something above it
        await screen.drag(0)
        expect(screen.placeOf('945')).toBe(4 * 58 - 8)
        setData([...data, ...entries(20, 940)])
        await screen.wait()
        expect(screen.placeOf('945')).toBe(4 * 58 - 8)
    })

    it('tells where it has to be in the same message as the new rows', async () => {
        const screen = await open(entries(500, 1000))
        phoenix.messages.length = 0
        await screen.drag(1000)
        const rows = phoenix.messages.filter(ops =>
            ops.some(([kind]) => kind === 'c'),
        )
        expect(rows.length).toBeGreaterThan(0)
        for (const ops of rows)
            expect(ops.some(op => op[0] === 'u' && 'reveal' in op[2])).toBe(
                true,
            )
    })
})

describe('a long list, on a phone', () => {
    const open = async (more: object) => {
        draw(
            createElement(FlatList, {
                data: numbers(300),
                renderItem: row,
                ...more,
            }),
        )
        const screen = new ScrollView(500)
        await screen.wait(1000)
        return screen
    }

    it('goes to its end, which it has to draw first', async () => {
        for (const animated of [false, true]) {
            clear()
            const ref = createRef<any>()
            const screen = await open({ ref })
            expect(texts().length).toBeLessThan(300)
            ref.current.scrollToEnd({ animated })
            await screen.wait()
            expect(screen.seen()).toBe('row 290, 0 hidden')
        }
    })

    it('goes to the end of what it has drawn if it is too long', async () => {
        for (const inverted of [false, true]) {
            clear()
            const ref = createRef<any>()
            const screen = await open({ ref, inverted, data: numbers(2000) })
            const count = texts().length
            const last = inverted ? count - 1 : count - 10
            ref.current.scrollToEnd({ animated: false })
            await screen.wait(32)
            expect(screen.seen()).toBe(`row ${last}, 0 hidden`)
            await screen.wait(1000)
            expect(texts().length).toBeLessThan(600)
        }
    })

    it('goes to a row at the edge of what it has drawn, and right to its place', async () => {
        const list = { data: numbers(600), getItemLayout: undefined }
        for (const inverted of [false, true])
            for (const viewPosition of [0, 0.5, 1]) {
                clear()
                const ref = createRef<any>()
                const screen = await open({ ref, inverted, ...list })
                const count = texts().length
                for (const index of [count - 1, count - 4]) {
                    ref.current.scrollToIndex({
                        index,
                        viewPosition,
                        animated: false,
                    })
                    await screen.wait(1000)
                    const part = inverted ? 1 - viewPosition : viewPosition
                    expect(
                        screen.placeOf(`row ${index}`),
                        `${inverted} ${viewPosition} ${index}`,
                    ).toBe(part * 450)
                }
            }
    })

    it('goes no farther than Phoenix can count', async () => {
        const top = () => Number(revealed().top)
        for (const inverted of [false, true]) {
            clear()
            const ref = createRef<any>()
            await open({ inverted, ref })
            ref.current.scrollToOffset({ offset: Number.MAX_VALUE })
            expect(Math.abs(top())).toBe(inverted ? 0 : 1e7)
        }
    })

    it('goes where the last call sends it', async () => {
        const to = (index: number, viewPosition: number) => (list: any) =>
            list.scrollToIndex({ index, viewPosition, animated: false })
        const top = (list: any) =>
            list.scrollToOffset({ offset: 0, animated: false })
        for (const [one, other, wish] of [
            [to(200, 0), top, 'row 0'],
            [to(30, 0.5), top, 'row 0'],
            [to(200, 0), to(20, 0), 'row 20'],
            [top, to(200, 0), 'row 200'],
        ] as const) {
            clear()
            const ref = createRef<any>()
            const screen = await open({ ref })
            one(ref.current)
            other(ref.current)
            await screen.wait(1000)
            expect(screen.seen(), `${one} ${other}`).toBe(`${wish}, 0 hidden`)
        }
    })

    it('puts a row in the middle although the press for it draws the list again', async () => {
        const ref = createRef<any>()
        function Page() {
            const [selected, select] = useState(-1)
            const press = (index: number) => {
                select(index)
                ref.current.scrollToIndex({
                    index,
                    viewPosition: 0.5,
                    animated: false,
                })
            }
            return createElement(FlatList, {
                ref,
                data: numbers(60),
                extraData: selected,
                renderItem: ({ item, index }: any) =>
                    createElement(
                        Text,
                        { onPress: () => press(index) },
                        index === selected ? 'selected' : item,
                    ),
            })
        }
        draw(createElement(Page))
        const screen = new ScrollView(500)
        await screen.wait(600)

        expect(tell(ofKind('text')[30]!, 'press')).toBe(true)
        await screen.wait(48)
        expect(screen.placeOf('selected')).toBe(225)
        await screen.wait(4000)
        expect(screen.placeOf('selected')).toBe(225)
    })

    it('puts a row in the middle as soon as it opens', async () => {
        const ref = createRef<any>()
        draw(
            createElement(FlatList, {
                data: numbers(90),
                renderItem: row,
                ref,
            }),
        )
        ref.current.scrollToIndex({
            index: 50,
            viewPosition: 0.5,
            animated: false,
        })
        const screen = new ScrollView(500)
        await screen.wait(1000)
        expect(screen.seen()).toBe('row 45, 25 hidden')
    })
})

describe('a list with columns', () => {
    const data = ['a', 'b', 'c', 'd', 'e']

    it('puts items side by side, and leaves the last row as it is', () => {
        draw(
            createElement(FlatList, {
                data,
                renderItem: row,
                numColumns: 2,
                columnWrapperStyle: { gap: 8 },
            }),
        )
        const rows = shown().filter(view => view.props.direction === 'row')
        expect(rows.map(view => view.props.gap)).toEqual([8, 8, 8])
        expect(rows.map(view => view.children.length)).toEqual([2, 2, 1])
        expect(texts()).toEqual(data)
    })

    it('makes them as wide as each other in a flash list', () => {
        const places = vi.fn(row)
        draw(
            createElement(FlashList, {
                data,
                renderItem: places,
                numColumns: 2,
            }),
        )
        const rows = shown().filter(view => view.props.direction === 'row')
        const parts = rows.flatMap(view =>
            view.children.map(id => phoenix.views.get(id)!),
        )
        expect(rows.map(view => view.children.length)).toEqual([2, 2, 2])
        expect(new Set(parts.map(view => view.props.flex))).toEqual(
            new Set([1]),
        )
        expect(places.mock.calls.map(([info]: any) => info.index)).toEqual([
            0, 1, 2, 3, 4,
        ])
    })

    it('draws a row again only if one of its items is another one', () => {
        const draws = vi.fn(row)
        const list = (items: string[]) =>
            createElement(FlashList, {
                data: items,
                renderItem: draws,
                numColumns: 2,
            })
        const again = draw(list(data))
        draws.mockClear()
        again(list([...data.slice(0, 4), 'x']))
        expect(draws.mock.calls.map(([info]: any) => info.item)).toEqual(['x'])
    })
})

describe('a list with sections', () => {
    const sections = [
        { title: 'One', data: ['a', 'b'] },
        { title: 'Two', data: ['c'] },
    ]
    const title = ({ section }: any) => createElement(Text, {}, section.title)

    it('draws the top, the items and the bottom of each one', () => {
        draw(
            createElement(SectionList, {
                sections,
                renderItem: row,
                renderSectionHeader: title,
                renderSectionFooter: ({ section }: any) =>
                    createElement(Text, {}, `end of ${section.title}`),
                ItemSeparatorComponent: () => createElement(Text, {}, '-'),
            }),
        )
        expect(texts()).toEqual([
            'One',
            'a',
            '-',
            'b',
            'end of One',
            'Two',
            'c',
            'end of Two',
        ])
    })

    it('goes up if it starts at its end, with what separates its items between them', () => {
        draw(
            createElement(SectionList, {
                sections,
                inverted: true,
                renderItem: row,
                renderSectionHeader: title,
                renderSectionFooter: ({ section }: any) =>
                    createElement(Text, {}, `end of ${section.title}`),
                ItemSeparatorComponent: () => createElement(Text, {}, '-'),
                SectionSeparatorComponent: () => createElement(Text, {}, '='),
            }),
        )
        expect(texts()).toEqual([
            'end of Two',
            '=',
            'c',
            '=',
            'Two',
            'end of One',
            '=',
            'b',
            '-',
            'a',
            '=',
            'One',
        ])
    })

    it('goes to a place in a section', () => {
        const ref = createRef<any>()
        draw(
            createElement(SectionList, {
                ref,
                sections,
                renderItem: row,
                renderSectionHeader: title,
            }),
        )
        ref.current.scrollToLocation({ sectionIndex: 1, itemIndex: 1 })
        const target = shown().find(view => view.id === revealed().id)!
        expect(shown(target.children)[0]!.props.text).toBe('c')
    })
})

it('hands its look and its size to who asked', () => {
    const sizes = vi.fn()
    draw(
        createElement(
            View,
            {},
            createElement(FlatList, {
                data: numbers(2),
                renderItem: row,
                style: { height: 200 },
                onLayout: ({ nativeEvent }: any) => sizes(nativeEvent.layout),
            }),
        ),
    )
    expect(one('scroll').props.height).toBe(200)
    measure(200, 90)
    expect(sizes.mock.calls).toEqual([
        [{ x: 0, y: 0, width: 400, height: 200 }],
    ])
})
