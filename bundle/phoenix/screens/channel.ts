import { hostNow } from '../host'
import { listen, screensOn } from './views'

/**
 * Which channel the user has open.
 *
 * Phoenix keeps that in its core. Duskcord takes it from what shows it:
 *
 * - the messages on the screen, see `rows.ts`,
 * - the row of a channel or of a direct message that the user presses, which opens its chat,
 * - the requests that Phoenix makes for a chat, which the app tells by their kind, see `ChannelHints.kt`: the typing
 *   that it reports, the message that it sends, the message that it marks as read, and the messages that it loads.
 *
 * The user types in the chat that they are in, so that names its channel. A press names the channel of the chat that
 * comes next. The other requests say less, as Phoenix also makes them for a chat that is not on the screen: it loads
 * one ahead, sends a message that the user forwards to one, and marks one as read from the list of chats. Each chat
 * bar has its own chat, and `bar-chat.ts` says what counts for it.
 *
 * So the channel can be a guess for a moment. A chat that nothing told of has the channel `0` for plugins. Duskcord
 * sends nothing in the account's name with a channel from here.
 */

/** What told a channel. */
export type HintKind = 'press' | 'typing' | 'send' | 'read' | 'load'

/** How long a press on a row and a request count for a chat that comes onto the screen. */
export const HintWindowMs = 3000

interface Hint {
    id: string
    at: number
}

/** The views of Phoenix that open a chat when pressed, by the start of their names. The channel's id follows. */
const Rows = ['navigation.channel:', 'dm.row:'] as const

const Id = /^\d{1,20}$/

/**
 * The row that the user pressed last, until its chat is on the screen or doesn't come anymore. `isAsked` says that
 * Phoenix requested something for that chat since.
 */
let pressed: (Hint & { isAsked?: boolean }) | undefined
/** The last chat that Phoenix loaded or marked as read. */
let fetched: (Hint & { by: 'load' | 'read' }) | undefined
/** The last channel that a chat was known for. It stays the open one after the user left its chat. */
let known: string | undefined
/** The chat on the screen: its channel, null while nothing told its channel, undefined without a chat. */
let shown: string | null | undefined
let told: string | undefined

const hintListeners = new Set<(kind: HintKind, id: string) => void>()
const openListeners = new Set<() => void>()

/** The channel of the open chat, if something told it. */
export const openChannel = (): string | undefined =>
    shown === undefined ? known : (shown ?? undefined)

/** The channel of the chat on the screen, null while nothing told it, and undefined without a chat. */
export const shownChat = () => shown

function announce() {
    const now = openChannel()
    if (now === told) return

    told = now
    for (const listener of [...openListeners]) listener()
}

/**
 * Something told a channel: the app for a request of Phoenix's core, or a press on a row. What is no kind or no
 * channel is left out.
 */
export function hintChannel(kind: unknown, id: unknown) {
    if (typeof id !== 'string' || !Id.test(id)) return

    if (pressed?.id === id && (kind === 'load' || kind === 'read'))
        pressed.isAsked = true

    switch (kind) {
        case 'press':
            pressed = { id, at: hostNow() }
            break
        case 'load':
            fetched = { id, at: hostNow(), by: kind }
            break
        case 'typing':
            known = id
            break
        case 'send':
        case 'read':
            // Without the chat bars nothing better tells the open chat
            if (!screensOn()) known = id
            else if (kind === 'read') fetched = { id, at: hostNow(), by: kind }
            break
        default:
            return
    }

    for (const listener of [...hintListeners]) listener(kind, id)
    announce()
}

/** Hears every hint, after it was taken here. */
export function onChannelHint(
    listener: (kind: HintKind, id: string) => void,
): () => void {
    hintListeners.add(listener)
    return () => void hintListeners.delete(listener)
}

/**
 * The channel of a chat that comes onto the screen now, if a press or a request told it. `isShown` tells whether
 * another chat on the screen has a channel, as Phoenix made the request for that one then.
 */
export function channelOfNewChat(
    isShown: (channel: string) => boolean,
): { channel: string; by: 'press' | 'load' | 'read' } | undefined {
    const now = hostNow()
    // A slow phone shows a chat long after Phoenix asked for its messages
    if (pressed && (pressed.isAsked || now - pressed.at <= HintWindowMs))
        return { channel: pressed.id, by: 'press' }
    if (fetched && now - fetched.at <= HintWindowMs && !isShown(fetched.id))
        return { channel: fetched.id, by: fetched.by }
    return undefined
}

/** The chat whose row the user pressed, while it can still come onto the screen. */
export const openPress = (): string | undefined => pressed?.id

/** The pressed chat is on the screen, or it doesn't come anymore. The next chat that comes is another one. */
export function endPress(id = pressed?.id) {
    if (pressed?.id === id) pressed = undefined
}

/** The chat left the screen. What Phoenix requested for it says nothing of the one that comes. */
export function chatLeft(id: string) {
    if (fetched?.id === id) fetched = undefined
}

/**
 * The chat bars tell which chat is on the screen: its channel, null for a chat whose channel nothing told yet, and
 * undefined when no chat shows.
 */
export function chatShows(channel: string | null | undefined) {
    shown = channel
    if (channel) known = channel
    announce()
}

/** Runs the listener when {@link openChannel} answers another channel than before. */
export function onOpenChannel(listener: () => void): () => void {
    openListeners.add(listener)
    return () => void openListeners.delete(listener)
}

/**
 * Hears the rows of chats that the user presses. `opensChat` says no for a channel whose row opens no chat, such as
 * a voice channel. Does nothing if scripts can't follow Phoenix's screens.
 */
export function startChannelRows(opensChat: (id: string) => boolean) {
    if (!screensOn()) return

    listen(
        [{ kind: 'press', names: Rows.map(start => `${start}*`) }],
        event => {
            const name = event.name ?? ''
            const start = Rows.find(start => name.startsWith(start))
            if (!start) return

            const id = name.slice(start.length)
            if (Id.test(id) && opensChat(id)) hintChannel('press', id)
        },
    )
}
