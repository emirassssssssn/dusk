/** The saved messages and the options, as they are kept in the file of the plugin. */

export type Look = 'highlight' | 'line' | 'none'

export interface Entry {
    kind: 'deleted' | 'edited'
    /** The ID of the message. */
    id: string
    channelId: string
    guildId?: string
    authorId: string
    /** The name of the author when it happened. */
    author: string
    /** Such as `#general · Server` or `Direct message`. */
    place: string
    /** The text that was deleted, or the text before the edit. */
    content: string
    /** The text after the edit. */
    after?: string
    /** The names of files. Their addresses stop working once the message is gone. */
    files?: string[]
    sentAt: number
    /** When it was deleted or edited. */
    at: number
}

export interface Options {
    /** Whether deleted messages stay in the chat, marked. */
    keepInChat: boolean
    look: Look
    saveDeleted: boolean
    saveEdits: boolean
    ignoreOwn: boolean
    ignoreBots: boolean
    servers: boolean
    directMessages: boolean
    /** The most entries the log keeps. */
    limit: number
    /** How many days entries stay. 0 keeps them until the limit. */
    days: number
}

export interface Storage extends Options {
    entries: Entry[]
}

export const DefaultOptions: Options = {
    keepInChat: true,
    look: 'highlight',
    saveDeleted: true,
    saveEdits: true,
    ignoreOwn: true,
    ignoreBots: false,
    servers: true,
    directMessages: true,
    limit: 1000,
    days: 7,
}

export const Defaults: Storage = { ...DefaultOptions, entries: [] }

export const Limits = [200, 1000, 5000]
export const DayChoices = [1, 7, 30, 0]

/** Discord's longest messages, with Nitro. Longer text can't be real. */
const MaxText = 4000

const DayLength = 24 * 3600 * 1000

/** Options from a file that may be old, or changed by hand. */
export function readOptions(cache: Partial<Storage> | undefined): Options {
    const options = { ...DefaultOptions }
    if (!cache) return options

    for (const key of Object.keys(DefaultOptions) as (keyof Options)[])
        if (typeof cache[key] === typeof DefaultOptions[key])
            (options as any)[key] = cache[key]

    if (!['highlight', 'line', 'none'].includes(options.look))
        options.look = DefaultOptions.look
    if (!Limits.includes(options.limit)) options.limit = DefaultOptions.limit
    if (!DayChoices.includes(options.days)) options.days = DefaultOptions.days
    return options
}

export const readEntries = (cache: Partial<Storage> | undefined): Entry[] =>
    Array.isArray(cache?.entries) ? cache.entries : []

export const cutText = (text: string) =>
    text.length > MaxText ? `${text.slice(0, MaxText)}…` : text

/** Newest first, without old entries and with no more than the limit. */
export function prune(
    entries: Entry[],
    options: Options,
    now: number,
): Entry[] {
    const oldest = options.days ? now - options.days * DayLength : -Infinity
    const kept: Entry[] = []
    for (const entry of entries) {
        if (kept.length >= options.limit) break
        if (entry.at >= oldest) kept.push(entry)
    }
    return kept
}

export type Filter = 'all' | 'deleted' | 'edited'

/** Entries that have all words of the search, in their text, author or place. */
export function search(
    entries: Entry[],
    filter: Filter,
    query: string,
): Entry[] {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    return entries.filter(entry => {
        if (filter !== 'all' && entry.kind !== filter) return false
        if (!words.length) return true
        const text = [
            entry.content,
            entry.after ?? '',
            entry.author,
            entry.place,
        ]
            .join('\n')
            .toLowerCase()
        return words.every(word => text.includes(word))
    })
}

/** The versions of a message from its edits, oldest first. */
export function versionsOf(entries: Entry[], id: string) {
    const edits = entries
        .filter(entry => entry.kind === 'edited' && entry.id === id)
        .sort((a, b) => a.at - b.at)
    if (!edits.length) return []

    const versions = [{ text: edits[0]!.content, at: edits[0]!.sentAt }]
    for (const edit of edits)
        versions.push({ text: edit.after ?? '', at: edit.at })
    return versions
}

export function countEntries(entries: Entry[]) {
    let deleted = 0
    for (const entry of entries) if (entry.kind === 'deleted') deleted++
    return { deleted, edited: entries.length - deleted }
}

const pad = (value: number) => (value < 10 ? `0${value}` : String(value))

/** A short time for lists, like `14:05` today or `19 Dec 14:05` before. */
export function formatWhen(time: number, now: number): string {
    const date = new Date(time)
    const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`
    const today = new Date(now)
    if (
        date.getFullYear() === today.getFullYear() &&
        date.getMonth() === today.getMonth() &&
        date.getDate() === today.getDate()
    )
        return clock

    const month = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[
        date.getMonth()
    ]
    const year =
        date.getFullYear() === today.getFullYear()
            ? ''
            : ` ${date.getFullYear()}`
    return `${date.getDate()} ${month}${year} ${clock}`
}
