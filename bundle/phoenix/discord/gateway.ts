import { registerCallable } from '../env/bridge'
import { describe } from '../env/console'
import { hostLog, LogLevel } from '../host'
import { hintChannel } from '../screens/channel'
import { FluxDispatcher } from './flux'
import { chatOpened, forgetChats, forgetMessages, toUser } from './history'
import { expect as expectAction } from './incoming'
import { outgoing } from './messages'
import { presencesChanged } from './presences'
import type { Payload } from './flux'
import type { RawMessage, User } from './history'

/**
 * What Discord's gateway tells Phoenix, as the actions that Discord's React Native client dispatches for it.
 *
 * Duskcord's Kotlin side stands where Phoenix's Java side hands the gateway's messages to the core. It passes on
 * the ones about messages, channels and servers as they are, and of the first message of a connection only the
 * user's name and the names of servers and channels, see `GatewayFeed.kt`. It also passes on the messages that
 * Phoenix loads for a chat, see `MessageReplies.kt`, the voice channel that this phone is in, see `OwnVoice.kt`,
 * and who is online on what kind of device, see `Presences.kt`. Plugins listen to the actions and ask the stores,
 * as in the other client.
 *
 * Discord's action for an open connection, `CONNECTION_OPEN`, is not dispatched yet. Duskcord opens its setup guide
 * and its window with what changed after that action, and both can only show in Phoenix's settings. The stores get
 * the user, the servers and the channels without it.
 */

interface RawChannel {
    id: string
    type?: number
    name?: string | null
    guild_id?: string | null
}

interface RawGuild {
    id: string
    name?: string | null
    member_count?: number | null
    properties?: { name?: string | null }
    channels?: RawChannel[]
    threads?: RawChannel[]
    unavailable?: boolean
}

/** A channel with the questions that Discord's own record of a channel answers. */
export class Channel {
    readonly id: string
    readonly type: number
    readonly name: string
    readonly guild_id: string | null

    constructor(raw: RawChannel, guildId?: string | null) {
        this.id = raw.id
        this.type = typeof raw.type === 'number' ? raw.type : 0
        this.name = raw.name ?? ''
        this.guild_id = raw.guild_id ?? guildId ?? null
    }

    getGuildId() {
        return this.guild_id
    }

    /** A chat with one person or with a group, outside every server. */
    isPrivate() {
        return this.type === 1 || this.type === 3
    }

    isDM() {
        return this.type === 1
    }

    isGroupDM() {
        return this.type === 3
    }

    isMultiUserDM() {
        return this.type === 3
    }

    isThread() {
        return this.type === 10 || this.type === 11 || this.type === 12
    }

    isVocal() {
        return this.type === 2 || this.type === 13
    }
}

/** The channel, or one with nothing but its id if Discord's gateway didn't tell of it, such as an old thread. */
export const channelOf = (id: string): Channel =>
    channels.get(id) ?? new Channel({ id })

export interface Guild {
    id: string
    name: string
}

/** What the stores answer from, see `modules/stores.ts`. */
export const channels = new Map<string, Channel>()
export const guilds = new Map<string, Guild>()
export const memberCounts = new Map<string, number>()
export const users = new Map<string, User>()

/** People who wrote a message are remembered, as Discord's own store does. This many at most. */
const MaxUsers = 2000

let currentUser: string | undefined
let version = 0
let isReady = false

/** The user of the account, once the gateway told. */
export const currentUserId = () => currentUser

/** Goes up whenever a table changed, so a store knows when a list that it made is old. */
export const dataVersion = () => version

/** Whether the gateway told who the user is. */
export const gatewayReady = () => isReady

const readyListeners = new Set<() => void>()

/** Runs the listener after the first message of a connection filled the tables. */
export function onGatewayReady(listener: () => void) {
    readyListeners.add(listener)
}

function rememberUser(raw: unknown) {
    if (!isRecord(raw) || typeof raw.id !== 'string') return

    const user = toUser(raw)
    if (users.size >= MaxUsers && !users.has(user.id))
        for (const id of users.keys())
            if (id !== currentUser) {
                users.delete(id)
                break
            }

    users.set(user.id, user)
    version++
}

function isRecord(value: unknown): value is Record<string, any> {
    return value != null && typeof value === 'object'
}

function rememberChannel(raw: unknown, guildId?: string | null) {
    if (!isRecord(raw) || typeof raw.id !== 'string') return undefined

    const channel = new Channel(raw as RawChannel, guildId)
    channels.set(channel.id, channel)
    version++
    return channel
}

function rememberGuild(raw: unknown) {
    if (!isRecord(raw) || typeof raw.id !== 'string') return

    const { id, properties, member_count: count } = raw as RawGuild
    guilds.set(id, { id, name: raw.name ?? properties?.name ?? '' })
    version++
    if (typeof count === 'number') memberCounts.set(id, count)
    rememberChannels(raw.channels, id)
    rememberChannels(raw.threads, id)
}

function rememberChannels(raw: unknown, guildId: string) {
    if (Array.isArray(raw))
        for (const channel of raw) rememberChannel(channel, guildId)
}

function forgetGuild(id: unknown) {
    if (typeof id !== 'string') return

    guilds.delete(id)
    memberCounts.delete(id)
    version++
    forgetChats(channel => channels.get(channel)?.guild_id === id)
    for (const channel of [...channels.values()])
        if (channel.guild_id === id) channels.delete(channel.id)
}

function dispatch(payload: Payload) {
    // Read at each call, as the bundle puts its own function there for the listeners of plugins
    Promise.resolve(FluxDispatcher.dispatch(payload)).catch(error =>
        hostLog(
            LogLevel.Error,
            `Discord's action ${payload.type} failed: ${describe(error)}`,
        ),
    )
}

/** The first message of a connection: who the user is, and the servers and channels there are. */
function ready(
    user: Record<string, unknown> | null,
    rawGuilds: RawGuild[] | null,
    rawChannels: RawChannel[] | null,
) {
    channels.clear()
    guilds.clear()
    memberCounts.clear()
    version++

    for (const guild of rawGuilds ?? []) rememberGuild(guild)
    for (const channel of rawChannels ?? []) rememberChannel(channel)
    if (user && typeof user.id === 'string') {
        // Another account knows other chats
        if (currentUser !== undefined && currentUser !== user.id)
            forgetMessages()
        currentUser = user.id
        rememberUser(user)
    }
    isReady = true

    for (const listener of [...readyListeners])
        try {
            listener()
        } catch (error) {
            hostLog(
                LogLevel.Error,
                `A store failed on the gateway's first message: ${describe(error)}`,
            )
        }
}

/**
 * One message of the gateway, as the text that Discord sent. With a number, Phoenix waits for it until the patches
 * of plugins had their say, see `incoming.ts`.
 */
function event(kind: string, text: string, waits?: number | null) {
    let data: unknown
    try {
        data = (JSON.parse(text) as { d?: unknown }).d
    } catch {
        // Without the reason, which could quote the message
        hostLog(LogLevel.Warn, `A ${kind} of Discord's gateway is no JSON`)
    }

    const settle = expectAction(
        kind,
        isRecord(data) ? data : undefined,
        waits ?? undefined,
    )
    try {
        if (isRecord(data)) act(kind, data)
    } finally {
        settle()
    }
}

/** Dispatches Discord's action for a message of the gateway. */
function act(kind: string, data: Record<string, any>) {
    const guildId: string | undefined = data.guild_id ?? undefined

    switch (kind) {
        case 'MESSAGE_CREATE':
            rememberUser(data.author)
            return dispatch({
                type: kind,
                guildId,
                channelId: data.channel_id,
                message: data,
                optimistic: false,
                isPushNotification: false,
            })
        case 'MESSAGE_UPDATE':
            return dispatch({ type: kind, guildId, message: data })
        case 'MESSAGE_DELETE':
            return dispatch({
                type: kind,
                guildId,
                id: data.id,
                channelId: data.channel_id,
            })
        case 'MESSAGE_DELETE_BULK':
            return dispatch({
                type: kind,
                guildId,
                ids: data.ids,
                channelId: data.channel_id,
            })
        case 'CHANNEL_CREATE': {
            const channel = rememberChannel(data)
            return channel && dispatch({ type: kind, channel })
        }
        case 'CHANNEL_UPDATE': {
            // Discord's client gathers these into one action
            const channel = rememberChannel(data)
            return (
                channel &&
                dispatch({ type: 'CHANNEL_UPDATES', channels: [channel] })
            )
        }
        case 'CHANNEL_DELETE':
        case 'THREAD_DELETE': {
            const channel = channels.get(data.id) ?? rememberChannel(data)
            channels.delete(data.id)
            version++
            forgetChats(id => id === data.id)
            return channel && dispatch({ type: kind, channel })
        }
        case 'THREAD_CREATE': {
            const channel = rememberChannel(data)
            return (
                channel &&
                dispatch({
                    type: kind,
                    channel,
                    isNewlyCreated: data.newly_created === true,
                })
            )
        }
        case 'THREAD_UPDATE': {
            const channel = rememberChannel(data)
            return channel && dispatch({ type: kind, channel })
        }
        // The open threads of a server that the user opened
        case 'THREAD_LIST_SYNC':
            if (!guildId) return
            rememberChannels(data.threads, guildId)
            return dispatch({
                type: kind,
                guildId,
                channelIds: data.channel_ids,
                threads: data.threads,
                mostRecentMessages: data.most_recent_messages,
                members: data.members,
            })
        case 'GUILD_CREATE':
            rememberGuild(data)
            return dispatch({ type: kind, guild: data })
        case 'GUILD_DELETE':
            forgetGuild(data.id)
            return dispatch({
                type: kind,
                guild: { id: data.id, unavailable: data.unavailable },
            })
    }
}

/** Which messages Phoenix asked for: how many, and the message before, after or around which they are. */
interface Page {
    limit?: number | null
    before?: string | null
    after?: string | null
    around?: string | null
}

/** Discord gives this many messages when nothing else was asked for. */
const DefaultLimit = 50

/**
 * Messages of a chat that Phoenix loaded, as the text that Discord sent: a page of messages (`load`), the newest
 * first, or the message that the user just sent (`send`).
 */
function loaded(
    kind: string,
    channel: string,
    text: string,
    page?: Page | null,
) {
    let data: unknown
    try {
        data = JSON.parse(text)
    } catch {
        // Without the reason, which could quote a message
        hostLog(LogLevel.Warn, `The messages that Phoenix loaded are no JSON`)
        return
    }

    const messages = (Array.isArray(data) ? data : [data]).filter(
        (raw): raw is RawMessage =>
            isRecord(raw) &&
            typeof raw.id === 'string' &&
            raw.channel_id === channel,
    )
    for (const raw of messages) rememberUser(raw.author)
    chatOpened(channel)

    if (kind !== 'load') {
        // The gateway tells about a sent message as well, and plugins hear of it from there. The store has it now.
        for (const message of messages)
            dispatch({ type: SentMessage, channelId: channel, message })
        return
    }

    const isBefore = page?.before != null
    const isAfter = page?.after != null
    const isAround = page?.around != null
    const limit = page?.limit ?? DefaultLimit
    const isFull = messages.length >= limit
    dispatch({
        type: 'LOAD_MESSAGES_SUCCESS',
        channelId: channel,
        messages,
        isBefore,
        isAfter,
        // A page that isn't full is the last one on its side
        hasMoreBefore: isAfter ? false : isAround || isFull,
        hasMoreAfter: isBefore ? false : isAround || (isAfter && isFull),
        limit,
        isStale: false,
        ...(isAround && { jump: { messageId: page?.around } }),
    })
}

/** The voice channel that this device is in, or null. */
let voiceChannel: string | null = null

/** This device joined a voice channel, or left voice with null. The app works it out, see `OwnVoice.kt`. */
function voice(channel: unknown) {
    const before = voiceChannel
    voiceChannel = typeof channel === 'string' ? channel : null
    if (voiceChannel === before) return

    dispatch({
        type: 'VOICE_CHANNEL_SELECT',
        channelId: voiceChannel,
        guildId: (voiceChannel && channels.get(voiceChannel)?.guild_id) || null,
        currentVoiceChannelId: before,
    })
}

/** Duskcord's own action for the store: the message that the user sent, as Discord answered. */
export const SentMessage = 'DUSKCORD_PHOENIX_MESSAGE_SENT'

// The app calls these, see `PhoenixMessages.kt`
registerCallable('DuskcordPhoenixDiscord', () => ({
    outgoing(...args: Parameters<typeof outgoing>) {
        // The app tells the same when it can, see `ChannelHints.kt`. What it is worth says `screens/channel.ts`.
        hintChannel('send', args[2])
        outgoing(...args)
    },
    event,
    ready,
    loaded,
    channel: hintChannel,
    voice,
    presences: presencesChanged,
}))
