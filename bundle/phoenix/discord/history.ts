/**
 * The messages that Duskcord knows, the way Discord's `MessageStore` keeps them in the other client.
 *
 * Phoenix keeps its messages in its core, out of reach of scripts. Duskcord's Kotlin side passes on what comes by on
 * the way to the core: the messages that Phoenix loads for a chat, and what the gateway tells about messages. The
 * store in `modules/stores.ts` fills these tables when the actions for them go by, so a plugin that keeps an action
 * back also keeps the store as it was, as in the other client.
 *
 * Discord's store only knows the messages of chats that the user opened. The gateway tells about every chat. So a
 * message counts once something told that its chat was opened, see {@link chatOpened}. While nothing told of any
 * chat, each one counts, as Duskcord then can't tell them apart.
 */

/** A user as Discord's own record names the fields. */
export interface User {
    id: string
    username: string
    globalName: string | null
    discriminator: string
    avatar: string | null
    bot: boolean
}

export function toUser(raw: Record<string, any>): User {
    return {
        id: raw.id,
        username: raw.username ?? '',
        globalName: raw.global_name ?? null,
        discriminator: raw.discriminator ?? '0',
        avatar: raw.avatar ?? null,
        bot: raw.bot === true,
    }
}

/** A message as Discord's gateway and its web address tell it. An update holds only some of the fields. */
export interface RawMessage {
    id: string
    channel_id: string
    [key: string]: any
}

const time = (value: unknown): Date | null => {
    const at = typeof value === 'string' ? new Date(value) : undefined
    return at && !Number.isNaN(at.valueOf()) ? at : null
}

const list = (value: unknown): any[] => (Array.isArray(value) ? value : [])

/** What Discord told of a message, in its own names, kept with the record of it. */
const Raw = Symbol('raw')

/** A message as Discord's own record names the fields, with the questions that it answers. */
export class MessageRecord {
    readonly id: string = ''
    readonly channel_id: string = ''
    readonly type: number = 0
    readonly content: string = ''
    readonly author: User | undefined
    readonly timestamp: Date = new Date(0)
    readonly editedTimestamp: Date | null = null
    readonly attachments: any[] = []
    readonly embeds: any[] = []
    readonly reactions: any[] = []
    readonly stickerItems: any[] = []
    readonly components: any[] = []
    /** The ids of the users that it mentions. */
    readonly mentions: string[] = []
    readonly mentionRoles: string[] = []
    readonly mentionEveryone: boolean = false
    /** Whether it mentions the user, by name or with everyone. Roles of the user aren't known here. */
    readonly mentioned: boolean = false
    readonly flags: number = 0
    readonly pinned: boolean = false
    readonly tts: boolean = false
    readonly nonce: string | null = null
    readonly webhookId: string | null = null
    readonly applicationId: string | null = null
    readonly messageReference: any = null
    readonly interactionMetadata: any = null
    readonly poll: any = undefined
    /** A message that Discord told of is sent. */
    readonly state: string = 'SENT'

    constructor(fields: Partial<MessageRecord>, raw?: RawMessage) {
        Object.assign(this, fields)
        // Not among the fields, as Discord's own record has none
        Object.defineProperty(this, Raw, { value: raw })
    }

    /** The same message with other fields. Records never change, so a list that holds them is a picture of its time. */
    merge(fields: Partial<MessageRecord>, raw?: RawMessage): MessageRecord {
        const old = (this as { [Raw]?: RawMessage })[Raw]
        return new MessageRecord(
            { ...this, ...fields },
            raw && old ? { ...old, ...raw } : old,
        )
    }

    set<K extends keyof MessageRecord>(
        field: K,
        value: MessageRecord[K],
    ): MessageRecord {
        return this.merge({ [field]: value })
    }

    getChannelId() {
        return this.channel_id
    }

    isEdited() {
        return this.editedTimestamp !== null
    }

    hasFlag(flag: number) {
        return (this.flags & flag) === flag
    }

    isPoll() {
        return this.poll != null
    }

    getReaction(emoji: { id?: string | null; name?: string }) {
        return this.reactions.find(reaction =>
            emoji.id
                ? reaction.emoji?.id === emoji.id
                : !reaction.emoji?.id && reaction.emoji?.name === emoji.name,
        )
    }

    toJS() {
        return { ...this }
    }
}

/**
 * The fields of a record that Discord told. What it didn't tell is left out, as an update of a message tells only
 * what changed. [me] is the id of the user.
 */
export function toFields(
    raw: RawMessage,
    me: string | undefined,
): Partial<MessageRecord> {
    const fields: Record<string, unknown> = {
        id: raw.id,
        channel_id: raw.channel_id,
    }

    if (typeof raw.type === 'number') fields.type = raw.type
    if (typeof raw.content === 'string') fields.content = raw.content
    if (raw.author && typeof raw.author.id === 'string')
        fields.author = toUser(raw.author)
    if (raw.timestamp) fields.timestamp = time(raw.timestamp) ?? new Date(0)
    if ('edited_timestamp' in raw)
        fields.editedTimestamp = time(raw.edited_timestamp)
    if ('attachments' in raw) fields.attachments = list(raw.attachments)
    if ('embeds' in raw) fields.embeds = list(raw.embeds)
    if ('reactions' in raw) fields.reactions = list(raw.reactions)
    if ('sticker_items' in raw) fields.stickerItems = list(raw.sticker_items)
    if ('components' in raw) fields.components = list(raw.components)
    if ('mention_roles' in raw) fields.mentionRoles = list(raw.mention_roles)
    if ('mentions' in raw || 'mention_everyone' in raw) {
        const ids = list(raw.mentions).map(user => user?.id)
        fields.mentions = ids
        fields.mentionEveryone = raw.mention_everyone === true
        fields.mentioned =
            raw.mention_everyone === true ||
            (me !== undefined && ids.includes(me))
    }
    if (typeof raw.flags === 'number') fields.flags = raw.flags
    if ('pinned' in raw) fields.pinned = raw.pinned === true
    if ('tts' in raw) fields.tts = raw.tts === true
    if (raw.nonce != null) fields.nonce = String(raw.nonce)
    if (raw.webhook_id) fields.webhookId = raw.webhook_id
    if (raw.application_id) fields.applicationId = raw.application_id
    if (raw.message_reference) fields.messageReference = raw.message_reference
    if (raw.interaction_metadata)
        fields.interactionMetadata = raw.interaction_metadata
    if (raw.poll) fields.poll = raw.poll

    return fields as Partial<MessageRecord>
}

/** Whether the first id is older. Discord's ids count up, and a longer number is a bigger one. */
export const isOlder = (a: string, b: string) =>
    a.length === b.length ? a < b : a.length < b.length

/** The messages of one chat, oldest first, as Discord's own list of them. A list never changes: a change makes another. */
export class ChannelMessages {
    readonly _array: readonly MessageRecord[]
    readonly hasMoreAfter = false
    readonly loadingMore = false

    constructor(
        readonly channelId: string,
        messages: readonly MessageRecord[] = [],
        /** Whether Phoenix loaded messages of the chat. */
        readonly ready = false,
        readonly hasMoreBefore = true,
    ) {
        this._array = messages
    }

    get length() {
        return this._array.length
    }

    /** Where the message is, or where it would be. */
    private place(id: string): number {
        let low = 0
        let high = this._array.length
        while (low < high) {
            const middle = (low + high) >> 1
            if (isOlder(this._array[middle]!.id, id)) low = middle + 1
            else high = middle
        }
        return low
    }

    get(id: string): MessageRecord | undefined {
        const found = this._array[this.place(id)]
        return found?.id === id ? found : undefined
    }

    getByIndex(index: number): MessageRecord | undefined {
        return this._array[index]
    }

    /** The message after this one. */
    getAfter(id: string): MessageRecord | null {
        const at = this.place(id)
        return this._array[this._array[at]?.id === id ? at + 1 : at] ?? null
    }

    getBefore(id: string): MessageRecord | null {
        return this._array[this.place(id) - 1] ?? null
    }

    has(id: string) {
        return this.get(id) !== undefined
    }

    first() {
        return this._array[0]
    }

    last() {
        return this._array[this._array.length - 1]
    }

    toArray(): MessageRecord[] {
        return [...this._array]
    }

    forEach(
        visit: (message: MessageRecord, index: number) => unknown,
        self?: unknown,
        reverse = false,
    ) {
        const messages = reverse ? this.toArray().reverse() : this._array
        messages.forEach(visit, self)
    }

    /** As `forEach`. Discord's own list passes the messages by in this one that it cut off. */
    forAll(
        visit: (message: MessageRecord, index: number) => unknown,
        self?: unknown,
    ) {
        this._array.forEach(visit, self)
    }

    map<T>(make: (message: MessageRecord, index: number) => T): T[] {
        return this._array.map(make)
    }

    reduce<T>(step: (made: T, message: MessageRecord) => T, start: T): T {
        return this._array.reduce(step, start)
    }

    filter(test: (message: MessageRecord) => unknown): MessageRecord[] {
        return this._array.filter(test)
    }

    find(test: (message: MessageRecord) => unknown) {
        return this._array.find(test)
    }

    findOldest(test: (message: MessageRecord) => unknown) {
        return this._array.find(test)
    }

    findNewest(test: (message: MessageRecord) => unknown) {
        return this._array.findLast(test)
    }

    some(test: (message: MessageRecord) => unknown) {
        return this._array.some(test)
    }

    every(test: (message: MessageRecord) => unknown) {
        return this._array.every(test)
    }

    /** The list with these messages in it, each in its place. A message that it has is taken over. */
    with(
        messages: readonly MessageRecord[],
        ready = this.ready,
        hasMoreBefore = this.hasMoreBefore,
    ): ChannelMessages {
        const last = this.last()
        const first = messages[0]
        // The usual one: a new message at the end
        if (messages.length === 1 && (!last || isOlder(last.id, first!.id)))
            return new ChannelMessages(
                this.channelId,
                [...this._array, first!],
                ready,
                hasMoreBefore,
            )

        const all = new Map(this._array.map(message => [message.id, message]))
        for (const message of messages) all.set(message.id, message)
        return new ChannelMessages(
            this.channelId,
            [...all.values()].sort((a, b) =>
                a.id === b.id ? 0 : isOlder(a.id, b.id) ? -1 : 1,
            ),
            ready,
            hasMoreBefore,
        )
    }

    without(ids: ReadonlySet<string>): ChannelMessages {
        return new ChannelMessages(
            this.channelId,
            this._array.filter(message => !ids.has(message.id)),
            this.ready,
            this.hasMoreBefore,
        )
    }

    /**
     * The list with no more than this many messages. The oldest ones go. But if the user reads older ones around the
     * message [reading], those stay as well as the newest, half of each, and what lies between them goes.
     */
    cut(count: number, reading?: string): ChannelMessages {
        const { length } = this
        if (length <= count) return this

        const half = count >> 1
        const place = reading === undefined ? length : this.place(reading)
        const from = Math.max(0, place - (half >> 1))
        const messages =
            from < length - count
                ? [
                      ...this._array.slice(from, from + half),
                      ...this._array.slice(length - half),
                  ]
                : this._array.slice(length - count)
        return new ChannelMessages(
            this.channelId,
            messages,
            this.ready,
            this.hasMoreBefore || messages[0] !== this.first(),
        )
    }
}

/** How many messages of one chat stay, of one that the user opened and of one that only the gateway told about. */
export const MaxOpened = 1000
export const MaxUnopened = 50

/** How many messages stay in all chats together. */
export const MaxMessages = 4000

/** A page with fewer known messages than this after it is the end of its chat. */
const NearEnd = 50

/** The chats with their messages. The one that changed last is at the end. */
const chats = new Map<string, ChannelMessages>()
let count = 0

/** The chats that the user opened in this run. */
const opened = new Set<string>()

/** The chats whose older messages Phoenix loaded last, as the user scrolled up or went to one, with one of these. */
const readings = new Map<string, string>()

const Nothing = new Map<string, ChannelMessages>()

/** An empty list for a chat, the same one at each call, as React takes another for a change. */
function empty(channel: string): ChannelMessages {
    let list = Nothing.get(channel)
    if (!list) {
        if (Nothing.size >= 200) Nothing.clear()
        Nothing.set(channel, (list = new ChannelMessages(channel)))
    }
    return list
}

const counts = (channel: string) => !opened.size || opened.has(channel)

/** Something told that the user has or had this chat open. Returns whether that is new. */
export function chatOpened(channel: string): boolean {
    if (opened.has(channel)) return false
    opened.add(channel)
    return true
}

/** The messages of a chat, and an empty list for a chat that the user didn't open. */
export const messagesOf = (channel: string): ChannelMessages =>
    (counts(channel) && chats.get(channel)) || empty(channel)

export const messageOf = (
    channel: string,
    id: string,
): MessageRecord | undefined =>
    counts(channel) ? chats.get(channel)?.get(id) : undefined

/** The message with this id, in whatever chat it is. */
export function findMessage(id: string): MessageRecord | undefined {
    for (const chat of chats.values()) {
        const message = chat.get(id)
        if (message) return message
    }
    return undefined
}

/** What Discord told of a message, in its own names. Also for a chat that the user didn't open. */
export const rawOf = (channel: string, id: string): RawMessage | undefined =>
    (chats.get(channel)?.get(id) as { [Raw]?: RawMessage } | undefined)?.[Raw]

function keep(next: ChannelMessages) {
    const { channelId } = next
    count += next.length - (chats.get(channelId)?.length ?? 0)
    // To the end, as the chat that changed last
    chats.delete(channelId)
    chats.set(channelId, next)
}

/** Lets go of the messages of chats that the user didn't open, then of the chats that changed the longest ago. */
function makeRoom(except: string) {
    for (const isUnopened of [true, false])
        for (const channel of [...chats.keys()]) {
            if (count <= MaxMessages) return
            if (channel === except) continue
            if (isUnopened && opened.has(channel)) continue
            count -= chats.get(channel)!.length
            chats.delete(channel)
            readings.delete(channel)
        }
}

/**
 * Keeps messages that Discord told of. [loaded] is set for a page of messages that Phoenix loaded for the chat, and
 * tells whether there are older ones. Returns whether the store now answers something else.
 *
 * A message that such a page lacks stays. A plugin can have kept it when somebody deleted it, and Phoenix's core never
 * heard of that.
 */
export function keepMessages(
    channel: string,
    raws: readonly RawMessage[],
    me: string | undefined,
    loaded?: { hasMoreBefore: boolean },
): boolean {
    const before = chats.get(channel) ?? new ChannelMessages(channel)
    const records = raws
        .filter(raw => raw && typeof raw.id === 'string')
        .map(raw => new MessageRecord(toFields(raw, me), raw))
    if (!records.length && !loaded) return false

    if (loaded && records.length) {
        const newest = records.reduce((a, b) => (isOlder(a.id, b.id) ? b : a))
        const end = before.getByIndex(before.length - NearEnd) ?? before.first()
        if (end && isOlder(newest.id, end.id)) readings.set(channel, newest.id)
        else readings.delete(channel)
    }

    // Only the page with the oldest message knows whether there are older ones
    const oldest = before.first()
    const isOldest =
        !oldest ||
        records.some(
            record => record.id === oldest.id || isOlder(record.id, oldest.id),
        )
    const after = before.with(
        records,
        before.ready || loaded !== undefined,
        loaded && isOldest ? loaded.hasMoreBefore : before.hasMoreBefore,
    )
    const most = opened.has(channel) || loaded ? MaxOpened : MaxUnopened
    keep(after.cut(most, readings.get(channel)))
    makeRoom(channel)
    return counts(channel)
}

/** Changes a message that Duskcord knows. Discord tells of changes to others as well, which stay unknown. */
export function changeMessage(raw: RawMessage, me: string | undefined) {
    const chat = chats.get(raw.channel_id)
    const message = chat?.get(raw.id)
    if (!chat || !message) return false

    keep(chat.with([message.merge(toFields(raw, me), raw)]))
    return counts(raw.channel_id)
}

/** Takes deleted messages away. */
export function dropMessages(channel: string, ids: readonly string[]) {
    const chat = chats.get(channel)
    if (!chat || !ids.some(id => chat.has(id))) return false

    keep(chat.without(new Set(ids)))
    return counts(channel)
}

/** Takes the messages of chats away that are gone. */
export function forgetChats(isGone: (channel: string) => boolean): boolean {
    let changed = false
    for (const [channel, chat] of [...chats])
        if (isGone(channel)) {
            count -= chat.length
            chats.delete(channel)
            readings.delete(channel)
            changed = true
        }
    return changed
}

/** Starts from nothing, as for another account. */
export function forgetMessages() {
    chats.clear()
    opened.clear()
    readings.clear()
    count = 0
}

/** How many messages are kept, for a test and for the engine's own status. */
export const keptMessages = () => count
