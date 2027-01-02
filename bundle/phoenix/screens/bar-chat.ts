import { hostNow } from '../host'
import {
    channelOfNewChat,
    chatLeft,
    endPress,
    HintWindowMs,
    openPress,
} from './channel'
import { channelOfMost, lastRow, rowsByList, shownRows } from './rows'
import { isOneScreen, ownerOf, pathOf } from './tree'
import { epoch } from './views'
import type { HintKind } from './channel'
import type { Row } from './rows'

/**
 * Which chat each chat bar is for.
 *
 * Phoenix doesn't tell. So each sign of a chat counts for what it is worth, see {@link Worth}, and one that is worth
 * more takes the place of the others. The messages beside a bar say it best, once Duskcord knows them. Until then the
 * row that the user pressed and the requests of Phoenix give a first guess.
 *
 * Another chat can come into a bar that is there already. The messages beside the bar show that, or a request for the
 * chat whose row the user pressed. But that chat can also come in a bar of its own, or without one where the user
 * can't write. So the bar only borrows its channel at first, see {@link loan}.
 */

/** The channel of a bar while nothing told its chat. */
export const UnknownChannel = '0'

/** How long the chat of a pressed row can take to come. */
const PressMs = 10_000

/** The same once messages came for it, or if it was there already. What else belongs to it comes at once then. */
const PressAgainMs = 1000

/** What a sign of the chat is worth. */
const Worth = {
    Nothing: 0,
    /** Phoenix marked the chat as read right before the bar came. */
    ReadBefore: 1,
    /** Phoenix loads messages of the chat, right before the bar came or right after. The first one counts. */
    Loaded: 2,
    /** Phoenix marks the chat as read while the bar is there. */
    Read: 3,
    /** The user pressed the row of the chat. */
    Pressed: 4,
    /** The user types in the chat, or the messages beside the bar are from it. */
    Sure: 5,
} as const

const Before = {
    press: Worth.Pressed,
    load: Worth.Loaded,
    read: Worth.ReadBefore,
} as const

/** What a bar knows of its chat. */
interface Known {
    readonly channel: string
    readonly worth: number
    /** The messages up to this number were there before the chat came into the bar, so they are from the last one. */
    readonly old: number
    /**
     * The messages up to this number that are still there are from the chat of the bar, as they were there together with
     * one of its channel. Zero while no such message was there.
     */
    readonly seen: number
}

const chats = new Set<BarChat>()

/** Counts the times that the user opened or used a chat, or pressed the row of one. */
let uses = 0

/** When the user pressed a row last, by {@link uses}, and the number of the last message that was there then. */
let press = { use: 0, lastRow: 0 }
let pressTimer: ReturnType<typeof setTimeout> | undefined

/**
 * The bar that has the channel of the pressed row, while nothing shows yet where that chat comes. `had` is what the bar
 * knew before. It gets that back if the chat comes elsewhere.
 */
let loan: { chat: BarChat; channel: string; had: Known } | undefined

function giveBack() {
    const last = loan
    loan = undefined
    last?.chat.know(last.had)
}

/** A chat without a bar, as the user can't write there. Such as one with announcements. */
interface ChatToRead {
    channel: string
    readonly epoch: number
    used: number
}

/** These chats, each by the list of its messages. */
const reading = new Map<number, ChatToRead>()

/** The ones whose messages are still on the screen. */
function chatsToRead(): ChatToRead[] {
    for (const [list, chat] of reading)
        if (chat.epoch !== epoch() || !pathOf(list).length) reading.delete(list)
    return [...reading.values()]
}

/** The list shows a chat without a bar, which the user opened just now or used then. */
function read(list: number, channel: string, used = ++uses) {
    reading.set(list, { channel, epoch: epoch(), used })
}

/** Whether the chat is on the screen without this bar. What hints at it was for that place then. */
const isElsewhere = (channel: string, chat: BarChat) =>
    [...chats, ...chatsToRead()].some(
        other => other !== chat && other.channel === channel,
    )

/** The chat of one bar. */
export class BarChat {
    /** Runs when the bar has another channel, with the one from before. */
    changed: (before: string) => void = () => {}

    /** When the user used the bar last, by {@link uses}. */
    used = ++uses

    /** The list of messages that was beside the bar last. */
    list: number | undefined

    private readonly came = this.used
    private known: Known = {
        channel: UnknownChannel,
        worth: Worth.Nothing,
        old: 0,
        seen: 0,
    }
    /** From when on the messages that Phoenix loads can be for this chat. */
    private since = hostNow()

    /** `box` is the message box of the bar. */
    constructor(readonly box: number) {}

    get channel(): string {
        return this.known.channel
    }

    /** The user typed in the bar. */
    use() {
        this.used = ++uses
    }

    know(known: Known) {
        const before = this.channel
        this.known = known
        if (known.channel !== before) this.changed(before)
    }

    /** This is the chat of the bar. So it isn't in another bar that has its channel only until the chat comes. */
    private name(channel: string, worth: number, old = this.known.old) {
        if (loan?.chat === this) loan = undefined
        else if (loan?.channel === channel) giveBack()
        endPress(channel)

        const seen = channel === this.channel ? this.known.seen : 0
        this.know({ channel, worth, old, seen })
    }

    private raise(channel: string, worth: number) {
        if (worth > this.known.worth) this.name(channel, worth)
    }

    /** The messages beside the bar were there before it, and their chat was known. */
    takeOver({ channel }: ChatToRead) {
        if (channel !== UnknownChannel) this.raise(channel, Worth.Read)
    }

    /** The bar was there before the user pressed the row of this chat, which can come into it. */
    private borrow(channel: string) {
        giveBack()
        loan = { chat: this, channel, had: this.known }
        this.know({
            channel,
            worth: Worth.Pressed,
            old: press.lastRow,
            seen: 0,
        })
    }

    /** Whether the bar has this chat for sure, or nearly. */
    isFor(channel: string): boolean {
        return (
            channel === this.channel &&
            this.known.worth >= Worth.Read &&
            loan?.chat !== this
        )
    }

    /** What told a chat right before now counts for this one, unless that chat is elsewhere. */
    guess() {
        this.since = hostNow()
        const told = channelOfNewChat(channel => isElsewhere(channel, this))
        if (told) this.name(told.channel, Before[told.by])
    }

    /** Phoenix connected to Discord, and loads the messages of the open chat now. */
    connected() {
        if (this.known.worth === Worth.Nothing) this.guess()
    }

    /** A request of Phoenix named a channel, and this is the bar that the user used last. */
    hint(kind: HintKind, channel: string) {
        if (kind === 'typing') {
            const isNew = channel !== this.channel
            return this.name(channel, Worth.Sure, isNew ? lastRow() : undefined)
        }
        if (channel === openPress() && channel !== this.channel)
            return this.came < press.use
                ? this.borrow(channel)
                : this.raise(channel, Worth.Pressed)
        if (isElsewhere(channel, this)) return

        // Phoenix also loads chats ahead, and the user marks others as read and forwards messages to them
        if (kind === 'load') {
            if (hostNow() - this.since <= HintWindowMs)
                this.raise(channel, Worth.Loaded)
        } else if (kind === 'read') this.raise(channel, Worth.Read)
        else if (kind === 'send' && this.channel === UnknownChannel)
            this.raise(channel, Worth.Loaded)
    }

    /** Whether the messages on the screen say nothing new, when this is the only bar. */
    isSettled(): boolean {
        const { worth, seen } = this.known
        if (worth !== Worth.Sure || !seen) return false
        for (const { channel } of shownRows())
            if (channel !== this.channel && channel !== null) return false
        return true
    }

    private isOneOf(rows: readonly Row[]) {
        return rows.some(
            ({ channel, came }) =>
                channel === this.channel || came <= this.known.seen,
        )
    }

    /** Looks at the messages beside the bar. */
    see(rows: readonly Row[]) {
        if (this.known.seen && !this.isOneOf(rows)) {
            // All of them came at once. The user went far up or down in the chat, or another chat came into the bar.
            this.know({ ...this.known, worth: Worth.Nothing, seen: 0 })
            this.guess()
        }

        const fresh = rows.filter(row => row.came > this.known.old)
        const most = channelOfMost(fresh)
        if (most && loan?.chat === this && most.channel === loan.had.channel)
            // New messages in the chat from before, so the bar still has that one
            giveBack()
        // A single message can be the one that a thread hangs on
        else if (most && most.count > 1) this.name(most.channel, Worth.Sure)
        else if (most) this.raise(most.channel, Worth.Read)

        const isOwn = this.isOneOf(rows)
        if (isOwn) this.know({ ...this.known, seen: lastRow() })
        // The chat from before is gone from here, so the pressed one came into this bar
        if (loan?.chat === this && (isOwn || fresh.length === rows.length))
            this.name(this.channel, this.known.worth)
    }

    /** Whether messages are still beside the bar that were there before its chat came. */
    hasOld(rows: readonly Row[]) {
        return rows.some(row => row.came <= this.known.old)
    }

    /** The bar left the screen. */
    leave() {
        chats.delete(this)
        // The pressed chat can still come, and then what Phoenix requested for it counts
        if (loan?.chat === this) loan = undefined
        else chatLeft(this.channel)
        // Its messages can stay, as the user can't write there
        if (this.list !== undefined && pathOf(this.list).length)
            read(this.list, this.channel, this.used)
    }
}

/** A bar came onto the screen. */
export function chatOfNewBar(box: number): BarChat {
    const chat = new BarChat(box)
    chat.guess()
    chats.add(chat)
    return chat
}

/** Phoenix connected to Discord. */
export function chatsConnected() {
    for (const chat of chats) chat.connected()
}

/** The user pressed the row of a chat. */
export function chatPressed(channel: string) {
    // The chat of the row before this one doesn't come anymore
    if (loan?.channel !== channel) giveBack()
    press = { use: ++uses, lastRow: lastRow() }

    const here =
        [...chats].find(chat => chat.isFor(channel)) ??
        chatsToRead().find(chat => chat.channel === channel)
    if (here) here.used = ++uses
    waitForPressed(here ? PressAgainMs : PressMs)
}

function waitForPressed(ms: number) {
    clearTimeout(pressTimer)
    pressTimer = setTimeout(pressEnded, ms)
}

/**
 * The pressed chat came nowhere else in time. If the messages from before the press are still beside the bar that has
 * its channel, it isn't there either, unless the chat from before was no more than a guess.
 */
function pressEnded() {
    endPress()
    if (!loan) return

    const { chat, had } = loan
    const rows = besideBars().bars.get(chat)?.rows ?? []
    if (had.worth >= Worth.Read && chat.hasOld(rows)) giveBack()
    loan = undefined
}

/** The channel of the chat that the user used or opened last, as `chatShows` takes it. */
export function chatInUse(): string | null | undefined {
    let last: { channel: string; used: number } | undefined
    for (const chat of [...chatsToRead(), ...chats])
        if (!last || chat.used > last.used) last = chat
    return last?.channel === UnknownChannel ? null : last?.channel
}

/** Every bar with the views around its message box. */
const bars = () => [...chats].map(chat => [chat, pathOf(chat.box)] as const)

/** The bar that is on the screen of a list of messages, and how far out from its message box the two meet. */
function barOf(list: number, all: ReturnType<typeof bars>) {
    const path = pathOf(list)
    const own = ownerOf(path, all)
    return own && isOneScreen(path, own.path, own.meet)
        ? { chat: own.owner, steps: own.meet.b }
        : undefined
}

/** The messages beside each bar: the ones in the nearest list of messages on its screen. And the lists without a bar. */
function besideBars() {
    const all = bars()
    const beside = new Map<BarChat, { steps: number; rows: Row[] }>()
    const alone = new Map<number, Row[]>()
    for (const [list, rows] of rowsByList()) {
        const bar = barOf(list, all)
        if (!bar) {
            alone.set(list, rows)
            continue
        }

        const { chat, steps } = bar
        // The bar came after the messages
        const before = reading.get(list)
        if (before && reading.delete(list)) chat.takeOver(before)

        const nearest = beside.get(chat)
        if (!nearest || steps < nearest.steps) {
            chat.list = list
            beside.set(chat, { steps, rows: [...rows] })
        } else if (steps === nearest.steps) nearest.rows.push(...rows)
    }
    return { bars: beside, alone }
}

/** The pressed chat can come without a bar. Then its messages tell, and no bar has its channel. */
function lookForChatsToRead(alone: ReadonlyMap<number, Row[]>) {
    for (const [list, rows] of alone) {
        const pressed = openPress()
        const channel = channelOfMost(rows)?.channel
        const known = reading.get(list)

        if (pressed === undefined || (channel ?? pressed) !== pressed) {
            if (channel && known) known.channel = channel
            continue
        }
        // Duskcord can have nothing of these messages. They are from the pressed chat if all of them came after that.
        const isNew = rows.every(row => row.came > press.lastRow)
        if (!channel && (!isNew || known?.channel === pressed)) continue

        read(list, pressed)
        if (loan?.channel === pressed) giveBack()
        // Without its messages the bar of the chat can still come, and that is sure to have it
        if (channel) endPress(pressed)
        else waitForPressed(PressAgainMs)
    }
}

/** Shows every bar the messages beside it. */
export function lookAtMessages() {
    const [first, ...others] = chats
    const isQuiet = openPress() === undefined && !reading.size && !others.length
    if (isQuiet && (!first || first.isSettled())) return

    const { bars, alone } = besideBars()
    lookForChatsToRead(alone)
    for (const [chat, { rows }] of bars) chat.see(rows)
}

/** The channel of a list of messages: by the messages in it, else by the chat that is there. */
export function channelOfList(list: number): string | undefined {
    const most = channelOfMost(rowsByList().get(list) ?? [])
    if (most) return most.channel

    const channel = (barOf(list, bars())?.chat ?? reading.get(list))?.channel
    return channel === UnknownChannel ? undefined : channel
}
