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
 * What a surface is for: Duskcord's section in Phoenix's settings, or one page on Phoenix's navigator. A surface of
 * the kind `none` shows nowhere. React runs a tree on it so its components can tell what they are, see the alerts.
 */
export type SurfaceKind = 'entry' | 'page' | 'none'

export class Surface {
    children: ViewNode[] = []
    /** New views and changed props, in the order they happened. */
    private ops: Op[] = []
    /** Views that left. They go last, after their parents got their new children. */
    private gone: Op[] = []
    private dirty = new Set<ViewNode | Surface>()

    constructor(
        readonly id: number,
        readonly kind: SurfaceKind,
    ) {}

    /** The props as Phoenix gets them: the names of the events a view listens to go into `on`. */
    private wire(node: ViewNode): Props {
        const events = Object.keys(node.handlers)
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
        }
    }

    detach(parent: ViewNode | Surface, child: ViewNode) {
        const at = parent.children.indexOf(child)
        if (at !== -1) parent.children.splice(at, 1)
        child.parent = null

        this.remove(child)
        if (this.attached(parent)) this.dirty.add(parent)
    }

    clear() {
        for (const child of [...this.children]) this.detach(this, child)
    }

    /** Takes new props and handlers, and sends the props that differ. */
    update(node: ViewNode, props: Props, handlers: Record<string, Handler>) {
        const before = node.sent ? this.wire(node) : null

        node.props = props
        node.handlers = handlers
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

        if (any) this.ops.push(['u', node.id, changed])
    }

    suspend(node: ViewNode, suspended: boolean) {
        if (node.suspended === suspended) return

        node.suspended = suspended
        if (node.sent)
            this.ops.push([
                'u',
                node.id,
                { hidden: suspended ? true : (node.props.hidden ?? null) },
            ])
    }

    /** Sends what changed since the last call. React calls this once per update of the tree. */
    flush() {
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

        if (!this.ops.length && !this.gone.length) return

        const ops = this.ops.concat(this.gone)
        this.ops = []
        this.gone = []
        if (this.kind === 'none') return
        hostUi(JSON.stringify({ s: this.id, k: this.kind, o: ops }))
    }

    /** Tells the app that nothing of this surface shows anymore, after its views were removed. */
    close() {
        this.flush()
        if (this.kind === 'none') return
        hostUi(JSON.stringify({ s: this.id, k: this.kind, x: true }))
    }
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

/** The view with this number, if it is on screen. */
export function liveNode(id: number): ViewNode | undefined {
    return live.get(id)
}

/** How many views are on screen, for tests and diagnostics. */
export function liveNodeCount(): number {
    return live.size
}
