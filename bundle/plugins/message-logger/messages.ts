import { cutText } from './log'
import type { Entry, Options } from './log'

/** What the plugin uses of a message in Discord's MessageStore. */
export interface MessageRecord {
    id: string
    content?: string
    author?: {
        id: string
        username?: string
        globalName?: string | null
        bot?: boolean
    }
    attachments?: { filename?: string }[]
    flags?: number
    state?: string
    timestamp?: { valueOf(): number | string }
}

export interface Channel {
    id: string
    name?: string
    type?: number
    guild_id?: string | null
}

/** Messages that only the user sees, which Discord removes when they are dismissed. */
const Ephemeral = 1 << 6

const DirectMessage = 1

/** Whether the options say to save something about this message. */
export function shouldSave(
    message: MessageRecord,
    guildId: string | null | undefined,
    options: Options,
    userId: string | undefined,
): boolean {
    const { author } = message
    if (!author) return false
    // Messages that are still sending, or failed, only ever existed here
    if (message.state && message.state !== 'SENT') return false
    if ((message.flags ?? 0) & Ephemeral) return false
    if (options.ignoreOwn && author.id === userId) return false
    if (options.ignoreBots && author.bot) return false
    return guildId ? options.servers : options.directMessages
}

export function describePlace(
    channel: Channel | undefined,
    guildName: string | undefined,
): string {
    if (channel?.guild_id || guildName)
        return `#${channel?.name ?? 'unknown'} · ${guildName ?? 'Server'}`
    if (channel?.type === DirectMessage || !channel?.name)
        return 'Direct message'
    return `${channel.name} (group)`
}

export function toEntry(
    kind: Entry['kind'],
    message: MessageRecord,
    {
        channelId,
        guildId,
        place,
        now,
        after,
    }: {
        channelId: string
        guildId: string | null | undefined
        place: string
        now: number
        after?: string
    },
): Entry {
    const { author } = message
    const files = (message.attachments ?? [])
        .map(file => file.filename)
        .filter((name): name is string => typeof name === 'string')
    const sentAt = Number(message.timestamp?.valueOf() ?? Number.NaN)

    const entry: Entry = {
        kind,
        id: message.id,
        channelId,
        authorId: author?.id ?? '',
        author: author?.globalName || author?.username || 'Unknown user',
        place,
        content: cutText(message.content ?? ''),
        sentAt: Number.isFinite(sentAt) ? sentAt : now,
        at: now,
    }
    if (guildId) entry.guildId = guildId
    if (files.length) entry.files = files
    if (after !== undefined) entry.after = cutText(after)
    return entry
}

/** A packed ARGB color, like React Native gives Android. */
const color = (alpha: number, red: number, green: number, blue: number) =>
    (Math.round(alpha * 255) << 24) | (red << 16) | (green << 8) | blue | 0

/** Discord's red for danger. */
export const Highlights = {
    highlight: {
        backgroundColor: color(0.12, 242, 63, 67),
        gutterColor: color(1, 242, 63, 67),
    },
    line: {
        backgroundColor: color(0, 242, 63, 67),
        gutterColor: color(1, 242, 63, 67),
    },
}
