import { channels } from '../discord/gateway'
import { findMessage } from '../discord/history'
import { MessageStore } from '../modules/stores'
import { pathOf } from './tree'
import { watch } from './views'

/**
 * The messages that are on Phoenix's screen, and the channels that they are from.
 *
 * Phoenix names the view with the text of a message after the id of the message. Duskcord knows the channel of every
 * message that it saw, see `discord/history.ts`. So the messages tell which chat shows them.
 */

export interface Row {
    /** The view with the text of the message. */
    readonly view: number
    readonly message: string
    /** Counts the messages that came onto the screen. One that came later has a bigger number. */
    readonly came: number
    /**
     * The channel of the message. Undefined while Duskcord doesn't know the message. Null for a message that says
     * nothing of the chat: a thread has the id of the message that it hangs on, and both chats show that one.
     */
    channel?: string | null
    /** The list that shows the message. A message in a menu is in none. */
    list?: number
}

const Content = 'message.content:'

const rows = new Map<number, Row>()
let count = 0

/** The number of the message that came last, see {@link Row.came}. */
export const lastRow = () => count

export const shownRows = (): Iterable<Row> => rows.values()

/** Looks up the messages that nothing told of yet. Returns whether that found one. */
function learn(): boolean {
    let found = false
    for (const row of rows.values()) {
        if (row.channel !== undefined) continue
        const message = findMessage(row.message)
        if (!message) continue
        row.channel = channels.has(row.message) ? null : message.channel_id
        found = true
    }
    return found
}

/** The messages of each list on the screen, by the view of the list. */
export function rowsByList(): Map<number, Row[]> {
    const lists = new Map<number, Row[]>()
    for (const row of rows.values()) {
        // A row stays in its list for as long as it is there
        row.list ??= pathOf(row.view).find(view => view.kind === 'list')?.id
        if (row.list === undefined) continue

        const list = lists.get(row.list)
        if (list) list.push(row)
        else lists.set(row.list, [row])
    }
    return lists
}

/** The channel that more than half of the messages are from, of those whose channel is known. */
export function channelOfMost(
    messages: readonly Row[],
): { channel: string; count: number } | undefined {
    const counts = new Map<string, number>()
    let known = 0
    for (const { channel } of messages) {
        if (!channel) continue
        known++
        counts.set(channel, (counts.get(channel) ?? 0) + 1)
    }
    for (const [channel, count] of counts)
        if (count * 2 > known) return { channel, count }
    return undefined
}

/** Follows the messages on the screen. Runs `changed` after some came or left, and after Duskcord learned of one. */
export function startRows(changed: () => void) {
    const clear = () => rows.clear()
    watch({
        names: [`${Content}*`],
        changed(view, name, came) {
            if (!came) return void rows.delete(view)
            const message = name.slice(Content.length)
            rows.set(view, { view, message, came: ++count })
        },
        settled() {
            learn()
            changed()
        },
        reset: clear,
        stopped: clear,
    })
    MessageStore.addChangeListener(() => {
        if (learn()) changed()
    })
}
