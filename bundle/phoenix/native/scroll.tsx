import { forwardRef, useContext, useRef } from 'react'
import { scrollNode, tellNode } from '../render/nodes'
import { nativeEvent, ParentDirection, shared, useHandle } from './parts'
import { flattenStyle, leafProps, viewProps } from './style'
import { useLightTheme } from './theme'
import type { RefObject } from 'react'
import type { PropValue, Size, ViewNode } from '../render/nodes'
import type { AnyProps } from './parts'
import type { Direction } from './style'

/**
 * React Native's scroll view. Phoenix scrolls its views itself. It tells where one is when asked, and takes a place to
 * go to.
 */

/** Farther than any page goes. Phoenix stops at the end, and can't count much farther. */
const End = 1e7

/** How long after an order a move still counts as the one that was ordered, in milliseconds. */
const OrderTime = 400

/** Phoenix scrolls once for each new number. */
let orders = 1

/** One side of an inset prop, `padding` or `margin`, by its place: left, top, right, bottom. */
function inset(node: ViewNode, name: string, side: number): number {
    const value = node.props[name] as PropValue[] | undefined
    return Number(value?.[side]) || 0
}

/** Where a scroll view is, as far as Phoenix told, and the ways to move it. */
export class Scroller {
    /** The view that scrolls, and the one inside it that holds what scrolls. */
    node: RefObject<ViewNode | null> = { current: null }
    readonly content: RefObject<ViewNode | null> = { current: null }
    horizontal = false
    /** Whether scripts count from the end, as in a list that starts there. Phoenix always counts from the start. */
    inverted = false
    props: AnyProps = {}

    /** Along the way it scrolls: how far it is, how much of it shows, and how much there is. */
    offset = 0
    viewport = 0
    length = 0
    /** The same sizes across that way. */
    private across = { viewport: 0, length: 0 }

    /** Where to go once the row has its sizes. Phoenix can't scroll it before. */
    private later: [offset: number, animated: boolean] | null = null
    private laidOut = false
    private moving = false
    private dragged = false
    /** Whether the last place came from a move, and not from more or less in the view. */
    wasMoved = false
    private orderedAt = 0

    /** For a list: the place or a size changed, or the view came to rest. */
    onChange?: (what: 'place' | 'rest' | 'size') => void

    /** Scrolls to a place, counted from where the view starts for scripts. */
    to(offset: number, animated: boolean) {
        if (!this.inverted) this.go(offset, animated)
        else if (offset <= 0) this.go(End, animated)
        else this.go(this.length - this.viewport - offset, animated)
    }

    toEnd(animated: boolean) {
        this.go(this.inverted ? 0 : End, animated)
    }

    private go(to: number, animated: boolean) {
        const offset = Math.max(-End, Math.min(to, End))
        const view = this.node.current
        const content = this.content.current
        if (!view || !content) return

        this.orderedAt = Date.now()
        if (!this.horizontal) {
            // Phoenix puts a view at a distance from the top. This one holds everything that scrolls.
            const top = inset(view, 'padding', 1) + inset(content, 'margin', 1)
            this.toNode(content, top - offset, animated)
            return
        }

        if (!this.laidOut) {
            this.later = [offset, animated]
            return
        }
        const first = content.children[0]
        if (!first) return
        const left =
            inset(view, 'padding', 0) +
            inset(content, 'margin', 0) +
            inset(content, 'padding', 0) +
            inset(first, 'margin', 0)
        this.toNode(first, left - offset, animated)
    }

    /** How far something at a place in the content is from the start of what shows, now or with another offset. */
    distanceOf(place: number, offset = this.offset): number {
        const view = this.node.current
        const content = this.content.current
        if (!view || !content) return place - offset

        const side = this.horizontal ? 0 : 1
        const before =
            inset(view, 'padding', side) +
            inset(content, 'margin', side) +
            inset(content, 'padding', side)
        return before + place - offset
    }

    /** Scrolls until a view inside is this far from the start of what shows. */
    toNode(node: ViewNode, distance: number, animated: boolean) {
        this.orderedAt = Date.now()
        if (this.horizontal) {
            const index = this.content.current?.children.indexOf(node) ?? -1
            if (index !== -1)
                scrollNode(this.node.current, {
                    index,
                    align: 'start',
                    offset: distance,
                    animated,
                })
        } else
            tellNode(node, {
                reveal: { seq: orders++, animated, top: distance },
            })
    }

    private event() {
        const { horizontal, inverted, viewport, length, across } = this
        const offset = inverted
            ? Math.max(0, length - viewport - this.offset)
            : this.offset
        const size = (along: number, other: number) =>
            horizontal
                ? { width: along, height: other }
                : { width: other, height: along }

        return nativeEvent({
            contentOffset: horizontal
                ? { x: offset, y: 0 }
                : { x: 0, y: offset },
            contentSize: size(length, across.length),
            layoutMeasurement: size(viewport, across.viewport),
            contentInset: { top: 0, right: 0, bottom: 0, left: 0 },
            zoomScale: 1,
        })
    }

    private keep(payload: unknown): boolean {
        const { offset, viewport, content } = (payload ?? {}) as Record<
            string,
            unknown
        >
        if (typeof offset !== 'number') return false

        this.wasMoved = !this.length || content === this.length
        this.offset = offset
        if (typeof viewport === 'number') this.viewport = viewport
        if (typeof content === 'number') this.length = content
        return true
    }

    private get ordered() {
        return Date.now() - this.orderedAt < OrderTime
    }

    /** Phoenix told where the view is. It does so once for each picture on the screen while the view moves. */
    moved = (payload: unknown) => {
        if (!this.keep(payload)) return

        const { onScroll, onScrollBeginDrag } = this.props
        if (!this.moving) {
            this.moving = true
            this.dragged = !this.ordered
            if (this.dragged) onScrollBeginDrag?.(this.event())
        }
        onScroll?.(this.event())
        this.onChange?.('place')
    }

    /** The view came to rest. */
    settled = (payload: unknown) => {
        if (!this.keep(payload)) return

        const { onScrollEndDrag, onMomentumScrollEnd } = this.props
        if (this.dragged) onScrollEndDrag?.(this.event())
        this.moving = this.dragged = false
        onMomentumScrollEnd?.(this.event())
        this.onChange?.('rest')
    }

    resized({ width, height }: Size) {
        this.viewport = this.horizontal ? width : height
        this.across.viewport = this.horizontal ? height : width
        this.onChange?.('size')
    }

    contentResized({ width, height }: Size) {
        const view = this.node.current
        // Phoenix counts the room around the content too when it tells the place
        const around =
            view && !this.horizontal
                ? inset(view, 'padding', 1) + inset(view, 'padding', 3)
                : 0
        this.length = this.horizontal ? width : height + around
        this.across.length = this.horizontal ? height : width

        this.laidOut = true
        const { later } = this
        this.later = null
        if (later) this.go(...later)

        this.props.onContentSizeChange?.(width, height)
        this.onChange?.('size')
    }
}

interface Place {
    x?: number
    y?: number
    animated?: boolean
}

/** The calls of a scroll view for its `ref`. A list goes to places in its own way. */
export function scrollCalls(
    scroller: Pick<Scroller, 'horizontal' | 'to' | 'toEnd'>,
) {
    const calls = {
        scrollTo(to?: number | Place, x?: number, animated?: boolean) {
            const place =
                typeof to === 'number' ? { x, y: to, animated } : (to ?? {})
            scroller.to(
                (scroller.horizontal ? place.x : place.y) ?? 0,
                place.animated !== false,
            )
        },
        scrollToEnd: (options?: Place | null) =>
            scroller.toEnd(options?.animated !== false),
        flashScrollIndicators() {},
        getScrollResponder: (): object => calls,
        getNativeScrollRef: (): object => calls,
        getScrollableNode: () => null,
        getInnerViewNode: () => null,
        getInnerViewRef: () => null,
    }
    return calls
}

const Moves = [
    'onScroll',
    'onScrollBeginDrag',
    'onScrollEndDrag',
    'onMomentumScrollEnd',
]

export const ScrollView = forwardRef(function ScrollView(props: AnyProps, ref) {
    useLightTheme()
    const parent = useContext(ParentDirection)
    const { horizontal, refreshControl } = props

    // A list brings its own, to know which rows to draw
    const own = useRef<Scroller>(null)
    const scroller: Scroller =
        props.scroller ?? (own.current ??= new Scroller())
    const node = useHandle(ref, () => scrollCalls(scroller))
    scroller.node = node
    scroller.horizontal = Boolean(horizontal)
    scroller.props = props

    const outer = leafProps(flattenStyle(props.style), parent)
    const content = flattenStyle(props.contentContainerStyle)
    const inner = viewProps(
        horizontal ? { flexDirection: 'row', ...content } : content,
        'column',
    )

    // A list takes the room that is left, unless its style gives it a size
    if (horizontal) outer.width ??= 'fill'
    else {
        outer.width ??= 'fill'
        if (
            outer.height === undefined &&
            outer.flex === undefined &&
            outer.maxHeight === undefined
        )
            outer.flex = 1
        inner.width ??= 'fill'
    }

    const isList = Boolean(scroller.onChange)
    const tells = isList || Moves.some(name => props[name])
    const locked = props.scrollEnabled === false ? true : undefined
    const { onLayout, ...common } = shared(props)
    const refresh = (refreshControl?.props ?? {}) as AnyProps
    const Kind = horizontal ? 'hscroll' : 'scroll'

    return (
        <Kind
            ref={node}
            {...outer}
            {...common}
            keyboardShouldPersistTaps={
                props.keyboardShouldPersistTaps === 'never'
                    ? 'never'
                    : 'handled'
            }
            scrollLocked={horizontal ? undefined : locked}
            dragLocked={horizontal ? locked : undefined}
            paging={props.pagingEnabled ? true : undefined}
            scrollIndicator={
                props.showsVerticalScrollIndicator === false ? false : undefined
            }
            horizontalScrollIndicator={
                props.showsHorizontalScrollIndicator === false
                    ? false
                    : undefined
            }
            scrollOffset={tells ? true : undefined}
            scrollSettle={tells ? true : undefined}
            onScrollOffset={tells ? scroller.moved : undefined}
            onScrollSettle={tells ? scroller.settled : undefined}
            onLayout={
                isList
                    ? (size: Size) => {
                          scroller.resized(size)
                          onLayout?.(size)
                      }
                    : onLayout
            }
            refreshing={
                refresh.onRefresh ? Boolean(refresh.refreshing) : undefined
            }
            onRefresh={
                refresh.onRefresh ? () => refresh.onRefresh() : undefined
            }
        >
            <ParentDirection.Provider value={inner.direction as Direction}>
                <view
                    ref={scroller.content}
                    {...inner}
                    onLayout={
                        isList || horizontal || props.onContentSizeChange
                            ? (size: Size) => scroller.contentResized(size)
                            : undefined
                    }
                >
                    {props.children}
                </view>
            </ParentDirection.Provider>
        </Kind>
    )
})

/** Only carries its props to the list around it. */
export function RefreshControl(_props: AnyProps) {
    return null
}
