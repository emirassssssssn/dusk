import { hostUi } from '../host'

/**
 * The views that Duskcord draws in Phoenix from React.
 *
 * Phoenix's screens are native Android views. Its Rust core tells its Java side what to show with small operations:
 * create a view of a kind with props, update props, set the children of a view, delete a view. Duskcord sends the
 * same operations for its own views. This file keeps what was sent, and only sends what changed.
 *
 * A surface is a place that the app gives to a React tree, such as the content of a settings page.
 */

/** A value of a prop, as JSON. The app gives each prop the type Phoenix expects, by its name. */
export type PropValue =
    | string
    | number
    | boolean
    | null
    | PropValue[]
    | { [key: string]: PropValue }

export type Props = Record<string, PropValue>

export type Handler = (payload: unknown) => void

export type Op =
    | [op: 'c', id: number, kind: string, props: Props]
    | [op: 'u', id: number, props: Props]
    | [op: 'k', id: number, children: number[]]
    | [op: 'd', id: number]
    | [op: 'r', children: number[]]
    | Order

/** What a view does once: scroll a row to a place, or take the focus. Without a view, none has the focus anymore. */
export type Order =
    | [op: 's', id: number, target: Props]
    | [op: 'f', id: number | null]

/** How large a view is, in the units of React Native. */
export interface Size {
    width: number
    height: number
}

/**
 * Where the numbers of the views start. They only count here: the app gives a view another number for Phoenix
 * each time it shows it there.
 */
const FirstId = 0x5400_0000

let nextId = FirstId

/** Every view that is on screen, by its number. */
const live = new Map<number, ViewNode>()

export class ViewNode {
    readonly id = nextId++
    props: Props
    handlers: Record<string, Handler>
    children: ViewNode[] = []
    parent: ViewNode | Surface | null = null
    /** Whether Phoenix knows this view. */
    sent = false
    /** Hidden by React while something inside it loads. */
    suspended = false
    /** The size that Phoenix told last. It is only up to date while the view listens to `layout`. */
    size: Size | null = null
    /** Who waits for the size of the view, see {@link sizeOf}. React's handlers come and go without them. */
    readonly asked = new Set<() => void>()

    constructor(
        readonly kind: string,
        props: Props,
        handlers: Record<string, Handler>,
    ) {
        this.props = props
        this.handlers = handlers
    }

    get surface(): Surface | null {
        let at: ViewNode | Surface | null = this
        while (at instanceof ViewNode) at = at.parent
        return at
    }
}

/**
 * What a surface is for: Duskcord's section in Phoenix's settings, one page on Phoenix's navigator, or a graft, which
 * is a spot among the views of one of Phoenix's own screens. A surface of the kind `none` shows nowhere. React runs a
 * tree on it so its components can tell what they are, see the alerts.
 */
export type SurfaceKind = 'entry' | 'page' | 'graft' | 'none'

/**
 * Where the views of a graft go: into the children of a view of Phoenix, at its start or its end, or beside one of
 * its children. The app checks the names, as Phoenix uses a view again for something else.
 */
export interface GraftPlace {
    /** Which time of Phoenix's views the numbers are of, see `screens/views.ts`. */
    epoch: number
    parent: number
    parentName?: string
    /** The child that the graft stands beside. At the start or the end, a child that the graft leaves with. */
    anchor?: number
    anchorName?: string
    side: 'start' | 'before' | 'after' | 'end'
}

let nextSurface = 1

/** A number for a new surface. The app tells the surfaces apart by it. */
export function takeSurfaceId(): number {
    return nextSurface++
}

/** Surfaces with changes that the app doesn't have yet. */
const pending = new Set<Surface>()

/** The grafts that the app has, by their numbers. */
const grafts = new Map<number, Surface>()

function samePlace(a: GraftPlace, b: GraftPlace): boolean {
    return (
        a.epoch === b.epoch &&
        a.parent === b.parent &&
        a.parentName === b.parentName &&
        a.anchor === b.anchor &&
        a.anchorName === b.anchorName &&
        a.side === b.side
    )
}

export class Surface {
    children: ViewNode[] = []
    /** The number that the app knows the surface by. A graft gets a new one each time it finds a place. */
    id: number
    /** Called when Phoenix can't show a graft where it was. The graft waits for a new place then. */
    onLost?: () => void
    /** New views and changed props, in the order they happened. */
    private ops: Op[] = []
    /** Views that left. They go last, after their parents got their new children. */
    private gone: Op[] = []
    private dirty = new Set<ViewNode | Surface>()
    /** Whether the app has the surface. A graft without a place has none: its views only know each other. */
    private open: boolean
    private place: GraftPlace | null = null
    private placeTold = false

    constructor(
        id: number,
        readonly kind: SurfaceKind,
    ) {
        this.id = id
        this.open = kind !== 'graft'
    }

    /** Whether the graft has a place, as far as the app told. */
    get placed(): boolean {
        return this.open && this.place !== null
    }

    /** The props as Phoenix gets them: the names of the events a view listens to go into `on`. */
    private wire(node: ViewNode): Props {
        const events = Object.keys(node.handlers)
        if (node.asked.size && !node.handlers.layout) events.push('layout')
        const props: Props = events.length
            ? { ...node.props, on: events }
            : { ...node.props }
        if (node.suspended) props.hidden = true
        return props
    }

    /** Sends a view and everything inside it, the innermost views first, as Phoenix's core does. */
    private create(node: ViewNode) {
        for (const child of node.children) this.create(child)
        if (node.sent) return

        node.sent = true
        live.set(node.id, node)
        this.ops.push(['c', node.id, node.kind, this.wire(node)])
        if (node.children.length) this.dirty.add(node)
    }

    private remove(node: ViewNode) {
        for (const child of node.children) this.remove(child)
        if (!node.sent) return

        node.sent = false
        live.delete(node.id)
        this.dirty.delete(node)
        this.gone.push(['d', node.id])
    }

    private attached(parent: ViewNode | Surface): boolean {
        if (!this.open) return false
        return (
            parent instanceof Surface ||
            (parent.sent && parent.surface === this)
        )
    }

    insert(parent: ViewNode | Surface, child: ViewNode, before?: ViewNode) {
        const from = child.parent
        if (from) {
            const at = from.children.indexOf(child)
            if (at !== -1) from.children.splice(at, 1)
            if (from !== parent && this.attached(from)) this.dirty.add(from)
        }

        const at = before ? parent.children.indexOf(before) : -1
        if (at === -1) parent.children.push(child)
        else parent.children.splice(at, 0, child)
        child.parent = parent

        if (this.attached(parent)) {
            this.create(child)
            this.dirty.add(parent)
            pending.add(this)
        }
    }

    detach(parent: ViewNode | Surface, child: ViewNode) {
        const at = parent.children.indexOf(child)
        if (at !== -1) parent.children.splice(at, 1)
        child.parent = null

        this.remove(child)
        if (this.attached(parent)) {
            this.dirty.add(parent)
            pending.add(this)
        }
    }

    clear() {
        for (const child of [...this.children]) this.detach(this, child)
    }

    /** Takes new props and handlers, and sends the props that differ. */
    update(node: ViewNode, props: Props, handlers: Record<string, Handler>) {
        this.change(node, () => {
            node.props = props
            node.handlers = handlers
        })
    }

    /** Changes something of a view, and sends the props that differ after it. */
    change(node: ViewNode, make: () => void) {
        const before = node.sent ? this.wire(node) : null
        make()
        if (!before) return

        const after = this.wire(node)
        const changed: Props = {}
        let any = false

        for (const name in after)
            if (!same(before[name], after[name])) {
                changed[name] = after[name]!
                any = true
            }
        // A prop that is gone is sent as null, which takes it off the view
        for (const name in before)
            if (!(name in after)) {
                changed[name] = null
                any = true
            }

        if (any) {
            this.ops.push(['u', node.id, changed])
            pending.add(this)
        }
    }

    /**
     * Gives a view props that make it do something once, such as scroll to a place. React knows nothing of them, so
     * it never sends or takes away one of them.
     */
    tell(node: ViewNode, props: Props) {
        this.ops.push(['u', node.id, props])
        this.flush()
    }

    /** Sends an order, after every change before it. */
    order(order: Order) {
        this.flush()
        if (this.kind === 'none' || !this.open) return
        hostUi(JSON.stringify({ s: this.id, k: this.kind, o: [order] }))
    }

    suspend(node: ViewNode, suspended: boolean) {
        if (node.suspended === suspended) return

        node.suspended = suspended
        if (node.sent) {
            this.ops.push([
                'u',
                node.id,
                { hidden: suspended ? true : (node.props.hidden ?? null) },
            ])
            pending.add(this)
        }
    }

    /** Sends what changed since the last call. React calls this once per update of the tree. */
    flush() {
        pending.delete(this)
        if (!this.open) return

        for (const parent of this.dirty)
            if (parent instanceof Surface)
                this.ops.push(['r', parent.children.map(child => child.id)])
            else if (parent.sent)
                this.ops.push([
                    'k',
                    parent.id,
                    parent.children.map(child => child.id),
                ])
        this.dirty.clear()

        const place = this.placeTold ? null : this.place
        if (!this.ops.length && !this.gone.length && !place) return

        const ops = this.ops.concat(this.gone)
        this.ops = []
        this.gone = []
        if (this.kind === 'none') return

        if (!place) {
            hostUi(JSON.stringify({ s: this.id, k: this.kind, o: ops }))
            return
        }

        this.placeTold = true
        hostUi(
            JSON.stringify({
                s: this.id,
                k: this.kind,
                e: place.epoch,
                p: place.parent,
                pn: place.parentName ?? null,
                a: place.anchor ?? null,
                an: place.anchorName ?? null,
                w: place.side,
                o: ops,
            }),
        )
    }

    /** Tells the app that nothing of this surface shows anymore, after its views were removed. */
    close() {
        this.flush()
        if (this.kind === 'none' || !this.open) return
        hostUi(JSON.stringify({ s: this.id, k: this.kind, x: true }))
        if (this.kind === 'graft') this.forget()
    }

    /**
     * Puts a graft at a place, or moves it there. Without a place the graft leaves Phoenix's screen. Its views stay
     * as React has them, and show again at the next place.
     */
    setPlace(place: GraftPlace | null) {
        if (this.kind !== 'graft') return
        if (!place) {
            this.close()
            return
        }
        if (this.open && this.place && samePlace(this.place, place)) return

        if (!this.open) {
            this.id = takeSurfaceId()
            grafts.set(this.id, this)
            this.open = true
            for (const child of this.children) this.create(child)
            this.dirty.add(this)
        }
        this.place = place
        this.placeTold = false
        this.flush()
    }

    /** The app has nothing of the graft anymore. The next place starts from nothing, under a new number. */
    private forget() {
        grafts.delete(this.id)
        pending.delete(this)
        this.open = false
        this.place = null
        this.placeTold = false
        this.ops = []
        this.gone = []
        this.dirty.clear()
        for (const child of this.children) unsend(child)
    }

    /** Phoenix can't show the graft where it was. The app took its views away. */
    lost() {
        if (!this.open) return
        // The app keeps what it knows of the graft until it hears that the graft ended
        hostUi(JSON.stringify({ s: this.id, k: this.kind, x: true }))
        this.forget()
        this.onLost?.()
    }
}

function unsend(node: ViewNode) {
    for (const child of node.children) unsend(child)
    if (!node.sent) return

    node.sent = false
    node.size = null
    live.delete(node.id)
}

function same(a: PropValue | undefined, b: PropValue | undefined): boolean {
    if (a === b) return true
    if (
        typeof a !== 'object' ||
        typeof b !== 'object' ||
        a === null ||
        b === null
    )
        return false
    return JSON.stringify(a) === JSON.stringify(b)
}

/** Sends the changes of every surface. React calls this once per update, which can reach more than one surface. */
export function flushSurfaces() {
    for (const surface of [...pending]) surface.flush()
}

/**
 * The app says that Phoenix can't show a surface anymore. Returns whether it was a graft, which then waits for a
 * new place.
 */
export function graftLost(id: number): boolean {
    const surface = grafts.get(id)
    if (!surface) return false

    surface.lost()
    return true
}

/** The surface of a view that the app has. */
function shownOn(node: ViewNode | null | undefined): Surface | null {
    return node?.sent ? node.surface : null
}

/**
 * Gives a view props that make it do something once, see {@link Surface.tell}. Returns whether the app has the view.
 */
export function tellNode(
    node: ViewNode | null | undefined,
    props: Props,
): boolean {
    const surface = shownOn(node)
    if (!surface) return false

    surface.tell(node!, props)
    return true
}

/** Changes some props of a view outside of React. They go to Phoenix together with what is sent next. */
export function changeNode(node: ViewNode | null | undefined, props: Props) {
    const all = { ...node?.props, ...props }
    if (node) shownOn(node)?.update(node, all, node.handlers)
}

/** Scrolls a row that scrolls sideways. Phoenix takes the place by one of the views inside it. */
export function scrollNode(
    node: ViewNode | null | undefined,
    target: Props,
): boolean {
    const surface = shownOn(node)
    if (!surface) return false

    surface.order(['s', node!.id, target])
    return true
}

/** Gives a view the focus, such as a text field, or takes it away. */
export function focusNode(
    node: ViewNode | null | undefined,
    focused: boolean,
): boolean {
    const surface = shownOn(node)
    if (!surface) return false

    surface.order(['f', focused ? node!.id : null])
    return true
}

/** How long {@link sizeOf} waits for Phoenix, in milliseconds. */
const SizeWait = 500

/**
 * Asks Phoenix for the size of a view. Phoenix tells it when a view listens to `layout`, right away if the view is
 * laid out. If it says nothing, this gives the size that it told last, or null.
 */
export function sizeOf(
    node: ViewNode | null | undefined,
    tell: (size: Size | null) => void,
    wait = SizeWait,
) {
    if (!node || !shownOn(node)) {
        queueMicrotask(() => tell(null))
        return
    }
    if (node.handlers.layout && node.size) {
        const { size } = node
        queueMicrotask(() => tell(size))
        return
    }

    const change = (make: () => void) => {
        const surface = shownOn(node)
        if (!surface) return make()
        surface.change(node, make)
        surface.flush()
    }
    const answer = () => {
        clearTimeout(timer)
        change(() => node.asked.delete(answer))
        tell(node.size)
    }
    const timer = setTimeout(answer, wait)
    change(() => node.asked.add(answer))
}

/** The view with this number, if it is on screen. */
export function liveNode(id: number): ViewNode | undefined {
    return live.get(id)
}

/** How many views are on screen, for tests and diagnostics. */
export function liveNodeCount(): number {
    return live.size
}
