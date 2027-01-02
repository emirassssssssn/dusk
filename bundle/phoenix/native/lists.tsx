import React, {
    Fragment,
    forwardRef,
    memo,
    useEffect,
    useImperativeHandle,
    useInsertionEffect,
    useLayoutEffect,
    useMemo,
    useReducer,
    useRef,
} from 'react'
import { changeNode, sizeOf } from '../render/nodes'
import { ParentDirection } from './parts'
import { RefreshControl, Scroller, ScrollView, scrollCalls } from './scroll'
import { View } from './view'
import type { ReactNode, RefObject } from 'react'
import type { Size, ViewNode } from '../render/nodes'
import type { AnyProps } from './parts'

/**
 * React Native's lists.
 *
 * A short list draws every row at once. A longer one draws the rows near the screen and follows the user. If it knows
 * how high its rows are, it also takes rows away that are far off. Otherwise it only draws more, as the place of a
 * row is not known before it was drawn.
 */

/** Up to this many rows are drawn at once. */
const AtOnce = 100

/** How many rows a longer list starts with, and how many more it draws at a time. */
const Step = 40

/** This many rows past the one that a list goes to are drawn first. Without them, it can't get to its place. */
const Beyond = Step

/** A list draws this many rows without being asked, if it starts at its end or doesn't know what the user sees. */
const Ahead = 240

/** Up to this many rows are drawn to go to the end of a list. A longer list goes to the end of what it has drawn. */
const MostToEnd = 2 * Ahead

/** How long a list waits for Phoenix to tell the sizes of new rows, or its new place, in milliseconds. */
const Patience = 250

/** How long it waits at most for a slow phone to lay its rows out. */
const Slow = 3000

/** How long Phoenix rolls to a place, and a bit more. */
const Roll = 300

/** Within this distance of the end, a list that starts there follows new rows. */
const AtEnd = 48

/**
 * How long a list has to rest before it draws rows above the ones that the user reads, in milliseconds. After a swipe,
 * Phoenix rolls on to a place that it chose before. With more rows above, other rows would stand there.
 */
const Rest = 120

interface Frame {
    length: number
    offset: number
    index?: number
}

interface Target {
    index: number
    viewOffset?: number
    viewPosition?: number
    animated?: boolean
    /** Goes past the row, to the end of the list. */
    isEnd?: boolean
}

/** What Phoenix tells about a list: where it is, that it came to rest, or how long something in it is. */
type Told = 'place' | 'rest' | 'size'

/** The index of a row that left. */
const Gone = -1

/** A row that was drawn, to find it again when others come. */
interface Row {
    item: unknown
    key: string
    /** Whether it was the last one of the list. Nothing separates that one from the next. */
    isLast: boolean
}

/** Where code sends a list, and what stood in that row then. */
type Wanted = Target & Omit<Row, 'isLast'>

/** A row, and how far it is from the start of what shows. */
interface Anchor {
    node: ViewNode
    distance: number
}

/** Where a list that starts at its end was sent. That counts as its place until the list is there. */
interface Order {
    /** The row that goes to its place. Without one, the list goes to its end. */
    anchor: Anchor | null
    animated: boolean
    /** How long the list was before. */
    length: number
    /** When the list is there at the latest. */
    until: number
    /** Whether Phoenix carried the order out. What it told before is the place from before. */
    isDone: boolean
    /** Whether the list is rolling there. */
    rolls: boolean
}

/** So many sizes the marker of a list has. */
const Marks = 7

/** What a list knows besides its props: which rows are drawn, and where the user is. */
class Rows {
    readonly scroller = new Scroller()
    readonly cells = new Map<number, ViewNode>()
    props: AnyProps = {}
    count = 0
    /** The rows that are drawn: from [first] up to, and without, [last]. */
    first = 0
    last = 0
    /** How high the footer is, which stands above the rows in a list that starts at its end. */
    footer = 0
    redraw = () => {}

    /** A row to go to as soon as it is drawn. */
    private target: Wanted | null = null
    /** A place to go to as soon as the rows there are drawn. */
    private place: [offset: number, animated: boolean] | null = null
    /** How often code moved the list. Only the last time counts. */
    private calls = 0
    /** Whether a list that starts at its end is there, or on its way there. It follows new rows then. */
    private atEnd = true
    private started = false
    /** For a list that starts at its end: the rows of the last draw, and how many more it wants since then. */
    private shown: Row[] = []
    private more = 0
    /** Whether there is a footer, and whether the last draw had one. */
    private hasFooter = false
    private hadFooter = false
    /** The row that holds still in this draw, as something comes or goes above it. */
    private anchor: Anchor | null = null
    /** Where the list was last sent, until it is there. */
    private order: Order | null = null
    /**
     * A view in a list that starts at its end. Nobody sees it. It gets another size with each order, so Phoenix tells
     * that size in the picture in which it carries the order out.
     */
    readonly marker: RefObject<ViewNode | null> = { current: null }
    mark = 1
    /** When the list last drew more rows by itself, and how long it was then. */
    private grown = { at: 0, length: -1 }
    /** What Phoenix told last. The place that goes with a new size comes one picture after it. */
    private told: Told = 'place'
    /** When the list last moved, as far as Phoenix told. */
    private movedAt = 0
    private endToldAt = -1
    private timer: ReturnType<typeof setTimeout> | undefined
    private restTimer: ReturnType<typeof setTimeout> | undefined

    constructor() {
        this.scroller.onChange = what => this.changed(what)
    }

    item(index: number): unknown {
        const { data, getItem } = this.props
        return getItem ? getItem(data, index) : data[index]
    }

    /** Where a row is, if the list can tell. */
    private frame(index: number): Frame {
        const { data, getItemLayout } = this.props
        return getItemLayout(data, index)
    }

    /** Whether the place of each row is known. In a list that starts at its end, it depends on the whole height. */
    private get fixed(): boolean {
        const { getItemLayout, inverted } = this.props
        return typeof getItemLayout === 'function' && !inverted
    }

    /** Whether the user left the end of a list that starts there, to read older rows. */
    private get isAway(): boolean {
        return Boolean(this.props.inverted) && this.started && !this.atEnd
    }

    /** Takes the props of a render, and settles which rows it draws. */
    take(props: AnyProps) {
        this.props = props
        this.scroller.inverted = Boolean(props.inverted)
        const { data, getItemCount } = props
        this.count = getItemCount ? getItemCount(data) : (data?.length ?? 0)
        this.hasFooter = Boolean(slot(props.ListFooterComponent))
        this.anchor = null

        const { count, fixed } = this
        if (this.shown.length) {
            // New rows come first in the data. In a list that starts at its end, they go below the ones that are
            // there. The list goes on up to the oldest row of before. With none of them, as after a search, it
            // starts anew.
            const places = this.placesNow()
            const kept = places.findLastIndex(place => place !== Gone)
            const same = kept === -1 ? 0 : places[kept]! + 1
            this.last = same && same + this.more
            const { target } = this
            if (same && target)
                target.index = this.indexNow(target, places[kept]! - kept)
            if (same && this.isAway) {
                // Older rows that came above the user wait until the list asks for them, see [wantsMore]
                const wanted = target ? target.index + Beyond : 0
                this.first = 0
                this.last = Math.min(count, Math.max(this.last, wanted))
                this.hold(places)
                return
            }
        }
        if (count <= AtOnce) {
            this.first = 0
            this.last = count
            return
        }

        const wanted = this.started
            ? this.target?.index
            : Number(props.initialScrollIndex)
        const begin = Math.min(count - 1, Math.max(0, wanted || 0))
        const few = Math.min(
            AtOnce,
            Math.max(10, Number(props.initialNumToRender) || 10),
        )
        if (!fixed) {
            this.first = 0
            this.last = Math.min(
                count,
                Math.max(this.last, Step, few, begin && begin + Beyond),
            )
        } else if (this.scroller.viewport) {
            ;[this.first, this.last] = this.around(1.5)
        } else if (!this.started) {
            this.first = begin
            this.last = Math.min(count, begin + few)
        } else {
            this.first = Math.min(this.first, count)
            this.last = Math.min(this.last, count)
        }
    }

    /** The index that each row of the last draw has now. */
    private placesNow(): number[] {
        const { shown, count } = this
        const { keyExtractor } = this.props
        const isSame = ({ item: before, key }: Row, index: number) => {
            const item = this.item(index)
            return item === before || keyOf(item, index, keyExtractor) === key
        }
        if (shown.length <= count && shown.every(isSame))
            return shown.map((_, index) => index)

        const places = new Map<unknown, number>()
        const most = Math.min(count, shown.length + Ahead)
        for (let index = 0; index < most; index++) {
            const item = this.item(index)
            places.set(keyOf(item, index, keyExtractor), index)
            // Its key can hold its place, which is another one now
            if (typeof item === 'object') places.set(item, index)
        }
        return shown.map(
            ({ item, key }) =>
                (typeof item === 'object' ? places.get(item) : undefined) ??
                places.get(key) ??
                Gone,
        )
    }

    /** The index that the row of a call has now. If it left, it counts as moved like the rows that are drawn. */
    private indexNow(wanted: Wanted, shift: number): number {
        const { index, item, key, isEnd } = wanted
        const { count, props } = this
        if (isEnd) return count - 1

        let sameKey = Gone
        for (let place = 0; place < count; place++) {
            const other = this.item(place)
            // Its key can hold its place, which is another one now
            if (typeof item === 'object' && other === item) return place
            if (keyOf(other, place, props.keyExtractor) === key) sameKey = place
        }
        return sameKey === Gone ? index + shift : sameKey
    }

    /** The first row that ends below [offset]. */
    private rowAt(offset: number): number {
        let low = 0
        let high = this.count - 1
        while (low < high) {
            const middle = (low + high) >> 1
            const { offset: start, length } = this.frame(middle)
            if (start + length > offset) high = middle
            else low = middle + 1
        }
        return low
    }

    /** The rows on the screen, with this many screens of rows before and after them. */
    private around(screens: number): [first: number, last: number] {
        const { offset, viewport } = this.scroller
        const more = viewport * screens
        return [
            this.rowAt(offset - more),
            Math.min(this.count, this.rowAt(offset + viewport + more) + 1),
        ]
    }

    /** How much room the rows take that are not drawn. Nothing for a list whose rows have no known height. */
    get gaps(): [before: number, after: number] {
        const { first, last, count } = this
        if (!this.fixed || !count || last <= first) return [0, 0]

        const end = (index: number) => {
            const { offset, length } = this.frame(index)
            return offset + length
        }
        return [
            first > 0 ? this.frame(first).offset - this.frame(0).offset : 0,
            last < count ? end(count - 1) - end(last - 1) : 0,
        ]
    }

    private changed(what: Told) {
        this.told = what
        if (what === 'place') this.movedAt = Date.now()
        if (what === 'rest') this.movedAt = 0
        if (this.props.inverted) this.follow(what)
        this.look()
    }

    /** Draws more rows if the user comes near the last one, and tells when there are no more. */
    private look() {
        if (this.wantsMore()) this.redraw()
        this.tellEnd()
    }

    /** Whether Phoenix still has to tell how long the list is since it drew more, or where it is since then. */
    private get isWaiting(): boolean {
        const { grown, scroller } = this
        const isNew = grown.at > Date.now() - Patience
        return (isNew && scroller.length === grown.length) || this.isOnTheWay
    }

    /** Whether nothing moves. If something does, the list looks again once it rests. */
    private rests(): boolean {
        if (Date.now() - this.movedAt >= Rest) return true
        this.restTimer ??= setTimeout(() => {
            this.restTimer = undefined
            this.look()
        }, Rest)
        return false
    }

    /** Whether the list has to draw other rows than it does, now that the user is where they are. */
    private wantsMore(): boolean {
        const { count, first, last, fixed, scroller } = this
        const { offset, viewport, length } = scroller
        if (!viewport || (!first && last >= count)) return false

        if (fixed) {
            const [from, to] = this.around(0.75)
            return from < first || to > last
        }

        // The rows that came last have to be measured first. Maybe they are enough.
        if (!length || this.isWaiting) return false

        const { inverted } = this.props
        if (inverted && this.atEnd && last < Ahead) return this.grow()
        const left = inverted ? offset : length - offset - viewport
        // No row comes above the user while they swipe, so there have to be enough for a swipe
        if (this.isAway)
            return left < viewport * 4 && this.rests() && this.grow()
        return left < viewport * 2 && this.grow()
    }

    /** Draws more rows next time. */
    private grow(): boolean {
        if (this.last >= this.count) return false

        this.grown = { at: Date.now(), length: this.scroller.length }
        this.more += Step
        this.last = Math.min(this.count, this.last + Step)
        return true
    }

    /** How much room a row takes along the list. Not a number before Phoenix told it. */
    private lengthOf(node: ViewNode | undefined): number {
        const size = node?.size
        if (!size) return Number.NaN
        return this.scroller.horizontal ? size.width : size.height
    }

    /** Has the first row on the screen stay where it is, if something comes or goes above it. */
    private hold(places: number[]) {
        const { cells, count, scroller, shown } = this
        // A list on its way counts from where it goes, and not from where it is
        const sent = this.isOnTheWay ? this.order!.anchor : null
        const rowOf = (view?: ViewNode) =>
            shown.findLastIndex((_, row) => view && cells.get(row) === view)
        const oldest = cells.get(shown.length - 1)
        if (!oldest) return
        const known: Anchor =
            sent && rowOf(sent.node) !== -1
                ? sent
                : {
                      node: oldest,
                      distance: scroller.distanceOf(this.footer),
                  }

        // What separates the last row from the next one comes and goes above it
        const changes = (row: number) =>
            Boolean(this.props.ItemSeparatorComponent) &&
            shown[row]!.isLast !== (places[row] === count - 1)

        // The places of the rows below follow from their sizes
        let top = -1
        let { distance } = known
        let isSure = true
        for (let row = rowOf(known.node); row >= 0; row--) {
            const node = cells.get(row)
            const length = this.lengthOf(node)
            if (Number.isNaN(length)) isSure = false
            const end = distance + (length || 0)
            const place = places[row]!
            if (node && place !== Gone && place < this.last) {
                top = row
                this.anchor = { node, distance }
                if (end > 0 && !changes(row)) break
            }
            distance = end
        }
        if (top === -1) return

        const shift = places[top]! - top
        const isSame = places.every(
            (place, row) => row < top || place - row === shift,
        )
        if (!isSame) return
        // The rows above it are the same ones, so what comes or goes is above all of them
        const isLonger =
            this.hasFooter !== this.hadFooter ||
            this.last - shift !== shown.length ||
            changes(shown.length - 1)
        if (!isLonger) this.anchor = null
        else if (!isSure) this.anchor = known
    }

    /** Sends the list to its end, or a row to its place. */
    private send(anchor: Anchor | null, animated: boolean) {
        const { scroller } = this
        this.mark = 1 + (this.mark % Marks)
        changeNode(this.marker.current, { width: this.mark })
        if (anchor) scroller.toNode(anchor.node, anchor.distance, animated)
        else scroller.to(0, animated)

        const { length } = scroller
        const until = Date.now() + Slow
        this.order = {
            anchor,
            animated,
            length,
            until,
            isDone: false,
            rolls: false,
        }
    }

    /** Whether the list is still on its way to where it was sent. */
    private get isOnTheWay(): boolean {
        return this.order !== null && Date.now() < this.order.until
    }

    /** Phoenix laid the list out, and told the size of its marker. It carries out the order in the same picture. */
    marked = ({ width }: Size) => {
        if (Math.abs(width - this.mark) < 0.5) this.carriedOut()
    }

    private carriedOut() {
        const { order } = this
        if (!order || order.isDone) return
        order.isDone = true
        // The place comes with the next picture, if it is another one
        order.until = Date.now() + Patience
    }

    /** Whether the list is where it was sent, now that Phoenix tells something. */
    private arrives(order: Order, what: Told): boolean {
        // Without a marker, the order is carried out once Phoenix told the sizes of what is new
        const { cells, marker, scroller } = this
        if (
            !marker.current?.size &&
            (scroller.length !== order.length ||
                [...cells.values()].every(({ size }) => size))
        )
            this.carriedOut()

        if (!this.isOnTheWay) return true
        if (what === 'size' || !order.isDone) return false
        if (!order.animated || what === 'rest') return true
        if (!order.rolls) order.until = Date.now() + Roll
        order.rolls = true
        return false
    }

    /** The place that Phoenix told counts again, unless something has another size since then. */
    private settle() {
        if (this.told === 'size') return
        const { offset, viewport, length } = this.scroller
        this.order = null
        if (viewport && length) this.atEnd = length - offset - viewport < AtEnd
    }

    /** Keeps a list that starts at its end there, until the user leaves. */
    private follow(what: Told) {
        const { order, scroller } = this
        const isThere = order
            ? this.arrives(order, what)
            : what !== 'size' && scroller.wasMoved
        if (isThere) this.settle()
        if (this.atEnd && what === 'size') scroller.to(0, false)
    }

    /** Code sends a list that starts at its end somewhere. It goes on following new rows only if that is its end. */
    private leave(anchor: Anchor | null, animated: boolean) {
        this.atEnd = !anchor || this.leftBelow(anchor) < AtEnd
        this.send(anchor, animated)
        this.wait()
    }

    /** How far from its end the list is with a row at its place. Not a number before Phoenix told all sizes. */
    private leftBelow({ node, distance }: Anchor): number {
        const { cells, scroller } = this
        let length = this.footer
        let top = 0
        for (let row = this.last - 1; row >= 0; row--) {
            const cell = cells.get(row)
            if (cell === node) top = length
            length += this.lengthOf(cell)
        }
        // Phoenix may not have told yet how long the list is with these rows
        const end = Math.max(scroller.length, length) - scroller.viewport
        const offset = scroller.distanceOf(top, 0) - distance
        return end - Math.min(Math.max(0, offset), end)
    }

    private tellEnd() {
        const { onEndReached, onEndReachedThreshold, inverted } = this.props
        const { offset, viewport, length } = this.scroller
        if (!onEndReached || !viewport || !length || this.last < this.count)
            return
        if (this.isWaiting) return

        // The last row of a list that starts at its end is the one at the top. At its start, Phoenix may not have
        // scrolled there yet.
        const distanceFromEnd =
            inverted && !this.atEnd
                ? offset
                : length - viewport - (inverted ? 0 : offset)
        if (distanceFromEnd > (onEndReachedThreshold ?? 2) * viewport) {
            this.endToldAt = -1
            return
        }
        // Once for each length, as the list tells it again when it got longer
        if (this.endToldAt === length) return
        this.endToldAt = length
        onEndReached({ distanceFromEnd })
    }

    /** React just made the new rows. Where the list has to be with them goes to Phoenix in the same message. */
    made(shown: Row[]) {
        const { anchor, order } = this
        if (!this.started || !this.props.inverted) return
        if (this.atEnd) {
            // A list that rolls there goes on, unless a row came or left
            const rolls = order?.animated && this.isOnTheWay
            if (!rolls || !this.hasSame(shown)) this.scroller.to(0, false)
        } else if (anchor?.node.parent) this.send(anchor, false)
    }

    /** Whether this draw has the same rows as the last one. */
    private hasSame(shown: Row[]): boolean {
        const before = this.shown
        return (
            this.hasFooter === this.hadFooter &&
            shown.length === before.length &&
            shown.every(({ key }, row) => key === before[row]!.key)
        )
    }

    /** The rows are with Phoenix now. */
    drawn(shown: Row[]) {
        const { target, place, scroller } = this
        const { inverted, initialScrollIndex } = this.props
        this.place = null
        this.shown = inverted ? shown : []
        this.more = 0
        this.hadFooter = this.hasFooter
        if (!this.hasFooter) this.footer = 0
        if (place) scroller.to(...place)

        if (!this.started) {
            this.started = true
            if (inverted) scroller.to(0, false)
            const index = Number(initialScrollIndex) || 0
            if (index > 0) this.goTo({ index, animated: false })
        } else if (target) this.goTo(target)
        if (this.isAway && this.wantsMore()) this.redraw()
    }

    /** Looks again after a while. Phoenix tells nothing of rows that take no room, and maybe nothing at all. */
    wait() {
        clearTimeout(this.timer)
        if (this.last >= this.count && !this.isWaiting) return

        this.timer = setTimeout(() => {
            if (this.isOnTheWay) {
                this.wait()
                return
            }
            if (this.order) this.settle()
            this.grown.length = -1
            const { fixed, last } = this
            const { viewport, length } = this.scroller
            const isBlind = !viewport || (!fixed && !length)
            // A list with known places can have any number of rows, so it doesn't draw all of them
            if (!isBlind) this.look()
            else if ((!fixed || last < Ahead) && this.grow()) this.redraw()
        }, Patience)
    }

    stop() {
        clearTimeout(this.timer)
        clearTimeout(this.restTimer)
    }

    /** Code moves the list. Where it sent the list before counts no more. */
    private newCall(): number {
        this.target = null
        this.place = null
        return ++this.calls
    }

    goTo(target: Target) {
        const { index, viewOffset = 0, viewPosition = 0, animated } = target
        const { scroller, count } = this
        const { inverted, ListHeaderComponent } = this.props
        const call = this.newCall()
        const row = Math.min(Math.max(0, index), count - 1)
        if (row < 0) return
        const moves = animated !== false

        if (this.fixed) {
            const { offset, length } = this.frame(row)
            const free = Math.max(0, scroller.viewport - length)
            this.go(offset - viewOffset - viewPosition * free, moves)
            return
        }

        // The first row of a list that starts at its end is at the end, where the list follows new ones
        const isNewest = inverted && !row && !target.isEnd
        if (isNewest && viewOffset >= 0 && !slot(ListHeaderComponent)) {
            this.leave(null, moves)
            return
        }

        const node = this.cells.get(row)
        const wanted = Math.min(count, row + Beyond)
        if (!node || (this.last < wanted && !target.isEnd)) {
            const item = this.item(row)
            const key = keyOf(item, row, this.props.keyExtractor)
            this.target = { ...target, index: row, item, key }
            this.redraw()
            return
        }
        const go = (distance: number) => {
            if (inverted) this.leave({ node, distance }, moves)
            else scroller.toNode(node, distance, moves)
        }
        if (target.isEnd) {
            if (inverted) go(scroller.distanceOf(this.footer, 0))
            else scroller.toEnd(moves)
            return
        }

        // A list that starts at its end counts from there, and the distance here is from the start
        const shift = inverted ? -viewOffset : viewOffset
        const part = inverted ? 1 - viewPosition : viewPosition
        if (!part) {
            go(shift)
            return
        }

        // Where the row goes depends on its size and on how much shows. Phoenix tells the size of a view after those
        // of the views inside it.
        const measure: typeof sizeOf = (view, tell) =>
            sizeOf(view, size => call === this.calls && tell(size), Slow)
        measure(node, size => {
            const settle = () => {
                const length = scroller.horizontal ? size?.width : size?.height
                const free = Math.max(0, scroller.viewport - (length ?? 0))
                go(shift + part * free)
            }
            if (scroller.viewport) settle()
            else measure(scroller.node.current, settle)
        })
    }

    /** Scrolls to the end of the list. The rows there are drawn first, unless they are too many. */
    goToEnd(animated: boolean) {
        const { count, last, fixed } = this
        const rows = count <= MostToEnd ? count : last
        if (fixed) this.go(Number.POSITIVE_INFINITY, animated)
        else this.goTo({ index: rows - 1, animated, isEnd: true })
    }

    /** Scrolls to a place. The rows there are drawn first, so they are there when it shows. */
    go(offset: number, animated: boolean) {
        const { scroller, count } = this
        this.newCall()
        const wanted = Math.max(0, offset)
        if (this.props.inverted) {
            this.goFromEnd(wanted, animated)
            return
        }

        if (this.fixed && count && !animated && scroller.viewport) {
            // Phoenix may not have told yet how long the list is with the rows that it has now
            const { offset: last, length } = this.frame(count - 1)
            const end = Math.max(scroller.length, last + length)
            const most = Math.max(0, end - scroller.viewport)
            // Counts as the place from now on. Phoenix tells it again when it shows it.
            scroller.offset = Math.min(wanted, most)
            if (this.wantsMore()) {
                this.place = [wanted, animated]
                this.redraw()
                return
            }
        }
        scroller.to(wanted, animated)
    }

    /** Scrolls a list that starts at its end to a place, which counts from there. */
    private goFromEnd(offset: number, animated: boolean) {
        const { viewport, length } = this.scroller
        if (!offset) {
            this.leave(null, animated)
            return
        }
        // That place isn't known before Phoenix laid the rows out
        const node = this.cells.get(this.last - 1)
        if (!node || !viewport || !length) return
        const place = Math.max(0, length - viewport - offset)
        const distance = this.scroller.distanceOf(this.footer, place)
        this.leave({ node, distance }, animated)
    }
}

/** A component, or something already rendered, as the slots of React Native's lists take them. */
export function slot(part: unknown, props?: AnyProps): ReactNode {
    if (!part) return null
    if (React.isValidElement(part)) return part
    if (typeof part === 'function' || typeof part === 'object')
        return React.createElement(part as React.ComponentType<AnyProps>, props)
    return null
}

/** What stands before or after the rows. */
function end(part: unknown, style: unknown): ReactNode {
    const shown = slot(part)
    return shown && style ? <View style={style}>{shown}</View> : shown
}

function keyOf(
    item: any,
    index: number,
    extract?: (item: any, index: number) => string,
): string {
    if (extract) return String(extract(item, index))
    const key = item?.key ?? item?.id
    return key === undefined ? String(index) : String(key)
}

const separators = { highlight() {}, unhighlight() {}, updateProps() {} }

/** Phoenix tells the size of a view that listens, and the view keeps it. */
const keepsSize = () => {}

interface CellProps {
    rows: Rows
    item: unknown
    index: number
    isLast: boolean
    /** Whether the list starts at its end. It has to know how high its rows are then. */
    inverted: boolean
    horizontal: boolean
    render?: (info: AnyProps) => ReactNode
    component?: React.ComponentType<AnyProps>
    separator?: unknown
    /** The list draws a row again when this changes, and not before, as React Native does. */
    extra?: unknown
}

/** One row, with what separates it from the next one. */
const Cell = memo(function Cell(props: CellProps) {
    const { rows, item, index, isLast, inverted, horizontal } = props
    const { render, component: Component } = props
    const direction = horizontal ? 'row' : 'column'
    const info = { item, index, separators, extraData: props.extra }
    const separator =
        !isLast &&
        slot(props.separator, { leadingItem: item, highlighted: false })

    return (
        <ParentDirection.Provider value={direction}>
            <view
                ref={(node: ViewNode | null) => {
                    if (node) rows.cells.set(index, node)
                    else rows.cells.delete(index)
                }}
                align="stretch"
                direction={direction}
                onLayout={inverted ? keepsSize : undefined}
            >
                {inverted && separator}
                {Component ? <Component {...info} /> : render?.(info)}
                {!inverted && separator}
            </view>
        </ParentDirection.Provider>
    )
})

/** The calls of a list for its `ref`. */
function listCalls(rows: Rows) {
    return {
        ...scrollCalls({
            get horizontal() {
                return rows.scroller.horizontal
            },
            to: (offset, animated) => rows.go(offset, animated),
            toEnd: animated => rows.goToEnd(animated),
        }),
        scrollToOffset: ({ offset = 0, animated = true } = {}) =>
            rows.go(offset, animated !== false),
        scrollToIndex: (target: Target) => rows.goTo(target),
        scrollToItem({ item, ...more }: AnyProps) {
            for (let index = 0; index < rows.count; index++)
                if (rows.item(index) === item) {
                    rows.goTo({ ...more, index })
                    return
                }
        },
        recordInteraction() {},
    }
}

export const VirtualizedList = forwardRef(function VirtualizedList(
    props: AnyProps,
    ref,
) {
    const own = useRef<Rows>(null)
    const rows = (own.current ??= new Rows())
    const [, redraw] = useReducer((count: number) => count + 1, 0)
    rows.redraw = redraw
    rows.take(props)

    const view = useRef<object>(null)
    useImperativeHandle(
        ref,
        () => Object.assign({}, view.current, listCalls(rows)),
        [rows],
    )
    useInsertionEffect(() => rows.made(shown))
    useLayoutEffect(() => rows.drawn(shown))
    useEffect(() => rows.wait())
    useEffect(() => () => rows.stop(), [rows])

    const { first, last, count } = rows
    const horizontal = Boolean(props.horizontal)
    const inverted = Boolean(props.inverted)

    const shown: Row[] = []
    const cells: ReactNode[] = []
    for (let index = first; index < last; index++) {
        const item = rows.item(index)
        const key = keyOf(item, index, props.keyExtractor)
        const isLast = index === count - 1
        shown.push({ item, key, isLast })
        cells.push(
            <Cell
                component={props.ListItemComponent}
                extra={props.extraData}
                horizontal={horizontal}
                index={index}
                inverted={inverted}
                isLast={isLast}
                item={item}
                key={key}
                render={props.renderItem}
                rows={rows}
                separator={props.ItemSeparatorComponent}
            />,
        )
    }
    if (inverted) cells.reverse()

    const gap = (length: number, key: string) =>
        length > 0 ? (
            <view
                key={key}
                {...(horizontal ? { width: length } : { height: length })}
            />
        ) : null
    const [before, after] = rows.gaps
    const header = end(
        props.ListHeaderComponent,
        props.ListHeaderComponentStyle,
    )
    const footer = end(
        props.ListFooterComponent,
        props.ListFooterComponentStyle,
    )

    return (
        <ScrollView
            {...pass(props)}
            ref={view}
            refreshControl={
                props.refreshControl ??
                (props.onRefresh ? (
                    <RefreshControl
                        refreshing={props.refreshing}
                        onRefresh={props.onRefresh}
                    />
                ) : undefined)
            }
            scroller={rows.scroller}
        >
            {inverted
                ? footer && (
                      <View
                          onLayout={({ nativeEvent }: AnyProps) => {
                              const { width, height } = nativeEvent.layout
                              rows.footer = horizontal ? width : height
                          }}
                      >
                          {footer}
                      </View>
                  )
                : header}
            {gap(inverted ? after : before, 'before')}
            {count ? cells : slot(props.ListEmptyComponent)}
            {gap(inverted ? before : after, 'after')}
            {inverted ? header : footer}
            {inverted && (
                <view
                    ref={rows.marker}
                    absolute
                    gravity="top|start"
                    height={1}
                    onLayout={rows.marked}
                    width={rows.mark}
                />
            )}
        </ScrollView>
    )
})

/** The props of a list that are none of the scroll view's. */
const Own = new Set([
    'CellRendererComponent',
    'ItemSeparatorComponent',
    'ListEmptyComponent',
    'ListFooterComponent',
    'ListFooterComponentStyle',
    'ListHeaderComponent',
    'ListHeaderComponentStyle',
    'ListItemComponent',
    'children',
    'columnWrapperStyle',
    'data',
    'extraData',
    'getItem',
    'getItemCount',
    'getItemLayout',
    'inverted',
    'keyExtractor',
    'numColumns',
    'onRefresh',
    'refreshControl',
    'refreshing',
    'renderItem',
    'sections',
])

function pass(props: AnyProps): AnyProps {
    const out: AnyProps = {}
    for (const name in props) if (!Own.has(name)) out[name] = props[name]
    return out
}

const at = (data: ArrayLike<unknown>, index: number) => data[index]
const lengthOf = (data: ArrayLike<unknown> | null | undefined) =>
    data?.length ?? 0

/** The items of each row. A row that holds the same items as before stays the same one, so it isn't drawn again. */
function linesOf(
    data: ArrayLike<unknown>,
    columns: number,
    before: unknown[][],
): unknown[][] {
    const lines: unknown[][] = []
    for (let from = 0; from < data.length; from += columns) {
        const old = before[lines.length]
        const line = Array.from(
            { length: Math.min(columns, data.length - from) },
            (_, place) => data[from + place],
        )
        const isSame =
            old?.length === line.length &&
            line.every((item, place) => item === old[place])
        lines.push(isSame ? old : line)
    }
    return lines
}

/** A list of an array, with more than one item in a row if it says so. */
function useArray(props: AnyProps, isEven: boolean): AnyProps {
    const { data, numColumns, columnWrapperStyle: lineStyle } = props
    const { renderItem, ListItemComponent, keyExtractor } = props
    const columns =
        typeof numColumns === 'number' && numColumns > 1
            ? Math.floor(numColumns)
            : 1

    const lines = useRef<unknown[][]>([])
    const inLines = useMemo(() => {
        if (columns === 1) return

        const draw = (info: AnyProps) =>
            ListItemComponent ? (
                <ListItemComponent {...info} />
            ) : (
                renderItem?.(info)
            )
        return {
            ListItemComponent: undefined,
            keyExtractor: (items: unknown[], row: number) =>
                items
                    .map((item, place) =>
                        keyOf(item, row * columns + place, keyExtractor),
                    )
                    .join(':'),
            renderItem: ({ item: items, index: row }: AnyProps) => (
                <View style={[{ flexDirection: 'row' }, lineStyle]}>
                    {Array.from(
                        { length: isEven ? columns : items.length },
                        (_, place) => {
                            const Part = isEven ? View : Fragment
                            const style = isEven ? { style: { flex: 1 } } : {}
                            return (
                                // biome-ignore lint/suspicious/noArrayIndexKey: A part is its place in the row
                                <Part key={place} {...style}>
                                    {place < items.length &&
                                        draw({
                                            item: items[place],
                                            index: row * columns + place,
                                            separators,
                                        })}
                                </Part>
                            )
                        },
                    )}
                </View>
            ),
        }
    }, [
        columns,
        renderItem,
        ListItemComponent,
        keyExtractor,
        lineStyle,
        isEven,
    ])

    const list = { getItem: at, getItemCount: lengthOf, ...props }
    if (!inLines) return list

    lines.current = linesOf(data ?? [], columns, lines.current)
    return { ...list, ...inLines, data: lines.current }
}

export const FlatList = forwardRef(function FlatList(props: AnyProps, ref) {
    return <VirtualizedList {...useArray(props, false)} ref={ref} />
})

/** The list of `@shopify/flash-list`, whose columns are all as wide as each other. */
export const FlashList = forwardRef(function FlashList(props: AnyProps, ref) {
    return <VirtualizedList {...useArray(props, true)} ref={ref} />
})

/** One row of a list with sections: the top of a section, something in it, or its bottom. */
interface SectionRow {
    kind: 'top' | 'item' | 'bottom'
    section: AnyProps
    key: string
    item?: unknown
    index: number
    isLast?: boolean
}

function rowsOf(
    sections: AnyProps[],
    extract?: (item: unknown, index: number) => string,
): SectionRow[] {
    return sections.flatMap((section, at) => {
        const key = section.key ?? String(at)
        const items: unknown[] = Array.from(section.data ?? [])
        return [
            { kind: 'top', section, key: `${key}:header`, index: -1 },
            ...items.map(
                (item, index): SectionRow => ({
                    kind: 'item',
                    section,
                    key: `${key}:${keyOf(item, index, section.keyExtractor ?? extract)}`,
                    item,
                    index,
                    isLast: index === items.length - 1,
                }),
            ),
            { kind: 'bottom', section, key: `${key}:footer`, index: -1 },
        ]
    })
}

export const SectionList = forwardRef(function SectionList(
    props: AnyProps,
    ref,
) {
    const { sections = [], keyExtractor, renderItem, inverted } = props
    const { renderSectionHeader, renderSectionFooter, getItemLayout } = props
    const { ItemSeparatorComponent, SectionSeparatorComponent } = props
    const data = useMemo(
        () => rowsOf(sections, keyExtractor),
        [sections, keyExtractor],
    )

    const list = useRef<ReturnType<typeof listCalls>>(null)
    const given = useRef(sections)
    given.current = sections
    useImperativeHandle(
        ref,
        () => ({
            ...list.current,
            /** The top of a section counts as its first row, as in React Native. */
            scrollToLocation({
                sectionIndex = 0,
                itemIndex = 0,
                ...more
            }: AnyProps) {
                let index = itemIndex
                for (const { data } of given.current.slice(0, sectionIndex))
                    index += lengthOf(data) + 2
                list.current?.scrollToIndex({ ...more, index })
            },
        }),
        [],
    )

    return (
        <VirtualizedList
            {...props}
            ref={list}
            ItemSeparatorComponent={undefined}
            ListEmptyComponent={props.ListEmptyComponent}
            data={data}
            extraData={props.extraData}
            getItem={at}
            getItemCount={lengthOf}
            getItemLayout={
                getItemLayout
                    ? (_: unknown, index: number) =>
                          getItemLayout(sections, index)
                    : undefined
            }
            keyExtractor={(row: SectionRow) => row.key}
            renderItem={({ item: row }: { item: SectionRow }) => {
                const { kind, section, item, index } = row
                // A list that starts at its end goes up, so what comes after something stands above it
                const inOrder = (before: ReactNode, after: ReactNode) => (
                    <>
                        {inverted ? after : before}
                        {inverted ? before : after}
                    </>
                )
                const edge = slot(SectionSeparatorComponent, { section })
                if (kind === 'top')
                    return inOrder(renderSectionHeader?.({ section }), edge)
                if (kind === 'bottom')
                    return inOrder(edge, renderSectionFooter?.({ section }))
                return inOrder(
                    (section.renderItem ?? renderItem)?.({
                        item,
                        index,
                        section,
                        separators,
                    }),
                    !row.isLast &&
                        slot(
                            section.ItemSeparatorComponent ??
                                ItemSeparatorComponent,
                            { section, leadingItem: item },
                        ),
                )
            }}
        />
    )
})
