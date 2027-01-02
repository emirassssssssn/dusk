import { phoenix } from './host'
import { one, settle, shown, tell } from './screen'
import type { Shown } from './host'

/** How long a picture is on the screen, in milliseconds. */
const Picture = 16

/** After this many pictures without a move by the user, Phoenix tells that the view came to rest. */
const Settled = 4

/** In how many pictures Phoenix rolls to a place that it was told. */
const Roll = 16

interface Row {
    row: Shown
    top: number
    height: number
    texts: unknown[]
    /** What in the row wants to know its size, from the inside out. */
    inside: Shown[]
}

/** Puts a view at a distance from the top of what shows, once for each new number. */
interface Order {
    seq: number
    top: number
    animated: boolean
}

/**
 * Phoenix's scroll view around a list, one picture after the other, as Discord 361 has it. It lays the rows out, goes
 * where it was told, and tells the list. A new size comes right away, and the place that goes with it one picture later.
 * A view tells its size after the views inside it.
 */
export class ScrollView {
    offset = 0
    private readonly id = one('scroll').id
    /** The number of the last order that it carried out. */
    private order = 0
    private readonly sizes = new Map<number, string>()
    /** How much showed and how long everything in the view was when it was last laid out. */
    private laidOut = { viewport: 0, content: 0 }
    private told = { offset: 0, viewport: 0, content: 0 }
    /** Where the view still rolls after a swipe. It chose these places when the finger left. */
    private rolls: number[] = []
    /** Where it still rolls as it was told. The next order ends that. */
    private way: number[] = []
    private quiet = Settled
    /** Whether the user moved the view since it last told that it rests. It tells nothing of the moves of scripts. */
    private byUser = false
    /** How many pictures a slow phone still leaves out. */
    private busy = 0
    /** The rows as they stood after so many messages. */
    private known = { sent: -1, rows: [] as Row[] }

    constructor(
        /** How much of it shows, which the keyboard can change. */
        public viewport: number,
        readonly heightOf: (row: Shown, texts: unknown[]) => number = () => 50,
    ) {}

    private get view(): Shown {
        return phoenix.views.get(this.id)!
    }

    private get content(): Shown {
        return phoenix.views.get(this.view.children[0]!)!
    }

    /** The room above and below everything in the view, which its own style asks for, and the same of the content. */
    private get room() {
        const sides = ({ props }: Shown) => props.padding as number[] | null
        const [, top = 0, , bottom = 0] = sides(this.view) ?? []
        const [, above = 0, , below = 0] = sides(this.content) ?? []
        return { top, bottom, above, below }
    }

    /** What lies over the content and takes no room in it. */
    private get marks(): Shown[] {
        return this.content.children
            .map(id => phoenix.views.get(id)!)
            .filter(({ props }) => props.absolute)
    }

    /** What stands in the list from the top down, and where. */
    private get rows(): Row[] {
        if (this.known.sent !== phoenix.sent)
            this.known = { sent: phoenix.sent, rows: this.layOut() }
        return this.known.rows
    }

    private layOut(): Row[] {
        const { room, content, marks } = this
        let top = room.top + room.above
        const inFlow = content.children
            .map(id => phoenix.views.get(id)!)
            .filter(view => !marks.includes(view))
        return inFlow.map(row => {
            const texts = textsOf(row)
            const height = this.heightOf(row, texts)
            top += height
            const inside = shown(row.children)
                .filter(({ props }) =>
                    (props.on as string[] | undefined)?.includes('layout'),
                )
                .reverse()
            return { row, top: top - height, height, texts, inside }
        })
    }

    private get length(): number {
        const { above, below } = this.room
        return this.rows.reduce(
            (sum, { height }) => sum + height,
            above + below,
        )
    }

    /** As Phoenix tells it together with the place. */
    private get whole(): number {
        return this.length + this.room.top + this.room.bottom
    }

    /** The text of the row at the top of what shows, or would show at another place, and how much of it is hidden. */
    seen(offset = this.offset): string {
        const row = this.rows.find(({ top, height }) => top + height > offset)
        return row
            ? `${row.texts.at(-1)}, ${offset - row.top} hidden`
            : 'nothing'
    }

    /** How far the row with a text is from the top of what shows. */
    placeOf(text: string): number | undefined {
        const row = this.rows.find(({ texts }) => texts.includes(text))
        return row && row.top - this.offset
    }

    /** The farthest place. */
    get end(): number {
        return Math.max(0, this.whole - this.viewport)
    }

    private go(offset: number) {
        this.offset = Math.min(Math.max(0, offset), this.end)
    }

    private picture() {
        const before = this.offset
        const step = this.way.shift()
        if (step !== undefined) this.go(step)
        const roll = this.rolls.shift()
        if (roll !== undefined) this.go(roll)
        this.quiet = this.offset === before ? this.quiet + 1 : 0
        if (this.laidOut.content) this.tellPlace()

        this.laidOut = { viewport: this.viewport, content: this.whole }
        // What the list answers to a size comes too late for this picture
        const { rows, content, length, room } = this
        for (const { row, top } of [{ row: content, top: room.top }, ...rows]) {
            const order = row.props.reveal as Order | undefined
            if (!order || order.seq <= this.order) continue
            this.order = order.seq
            this.way = order.animated ? this.wayTo(top - order.top) : []
            if (!order.animated) this.go(top - order.top)
        }
        this.go(this.offset)
        const marks = this.marks.map(row => ({
            row,
            height: Number(row.props.height),
            width: Number(row.props.width),
        }))
        for (const { row, height, width = 400 } of [
            ...rows.flatMap(({ row, height, inside }) =>
                [...inside, row].map(view => ({ row: view, height })),
            ),
            ...marks,
            { row: content, height: length },
            { row: this.view, height: this.viewport },
        ] as Array<{ row: Shown; height: number; width?: number }>) {
            const size = `${width}x${height}`
            if (this.sizes.get(row.id) === size) continue
            // A view that starts to listen later hears it then
            if (tell(row, 'layout', { width, height }))
                this.sizes.set(row.id, size)
        }
    }

    /** The places of a roll, which starts and ends slowly. Phoenix chooses where it ends when it starts. */
    private wayTo(wanted: number): number[] {
        const from = this.offset
        const to = Math.min(Math.max(0, wanted), this.end)
        return Array.from({ length: Roll }, (_, at) => {
            const part = (1 - Math.cos((Math.PI * (at + 1)) / Roll)) / 2
            return from + (to - from) * part
        })
    }

    private tellPlace() {
        const { offset, laidOut, told } = this
        const place = { offset, ...laidOut }
        if (
            offset !== told.offset ||
            laidOut.viewport !== told.viewport ||
            laidOut.content !== told.content
        ) {
            this.told = place
            tell(this.view, 'scrollOffset', place)
        }
        if (!this.byUser || this.quiet !== Settled) return
        this.byUser = false
        tell(this.view, 'scrollSettle', place)
    }

    /** Lets time pass. */
    async wait(ms = 400) {
        for (let at = 0; at < ms; at += Picture) {
            await settle(Picture)
            if (this.busy) this.busy--
            else this.picture()
        }
    }

    /** The phone needs this long for the next picture. */
    stall(ms: number) {
        this.busy = Math.ceil(ms / Picture)
    }

    /** The finger takes the list to a place, and lies still there. */
    async drag(offset: number, ms?: number) {
        this.go(offset)
        this.byUser = true
        this.quiet = 0
        await this.wait(ms)
    }

    /** The finger moves the list a bit, from wherever it is now. */
    pull(by: number) {
        this.go(this.offset + by)
        this.byUser = true
        this.quiet = 0
    }

    /** The finger leaves the list with a swipe. It rolls on for a while, by places that it chose before. */
    swipe(distance: number, pictures = 30) {
        const from = this.offset
        this.byUser = true
        this.rolls = Array.from(
            { length: pictures },
            (_, at) => from + (distance * (at + 1)) / pictures,
        )
    }
}

function textsOf(view: Shown): unknown[] {
    return shown([view.id])
        .filter(({ kind }) => kind === 'text')
        .map(({ props }) => props.text)
}
