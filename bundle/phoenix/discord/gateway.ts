import { registerCallable } from '../env/bridge'
import { describe } from '../env/console'
import { hostLog, LogLevel } from '../host'
import { FluxDispatcher } from './flux'
import { outgoing } from './messages'
import type { Payload } from './flux'

/**
 * What Discord's gateway tells Phoenix, as the actions that Discord's React Native client dispatches for it.
 *
 * Duskcord's Kotlin side stands where Phoenix's Java side hands the gateway's messages to the core. It passes on
 * the ones about messages, channels and servers as they are, and of the first message of a connection only the
 * user's name and the names of servers and channels, see `GatewayFeed.kt`. Plugins listen to the actions and ask
 * the stores, as in the other client.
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
    unavailable?: boolean
}

interface RawUser {
    id: string
    username?: string
    global_name?: string | null
    discriminator?: string
    avatar?: string | null
    bot?: boolean
}

/** A user as Discord's own record names the fields. */
export interface User {
    id: string
    username: string
    globalName: string | null
    discriminator: string
    avatar: string | null
    bot: boolean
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

    const user = raw as RawUser
    if (users.size >= MaxUsers && !users.has(user.id))
        for (const id of users.keys())
            if (id !== currentUser) {
                users.delete(id)
                break
            }

    users.set(user.id, {
        id: user.id,
        username: user.username ?? '',
        globalName: user.global_name ?? null,
        discriminator: user.discriminator ?? '0',
        avatar: user.avatar ?? null,
        bot: user.bot === true,
    })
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
    if (Array.isArray(raw.channels))
        for (const channel of raw.channels) rememberChannel(channel, id)
}

function forgetGuild(id: unknown) {
    if (typeof id !== 'string') return

    guilds.delete(id)
    memberCounts.delete(id)
    version++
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
    user: RawUser | null,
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

/** One message of the gateway, as the text that Discord sent. */
function event(kind: string, text: string) {
    let data: unknown
    try {
        data = (JSON.parse(text) as { d?: unknown }).d
    } catch {
        // Without the reason, which could quote the message
        hostLog(LogLevel.Warn, `A ${kind} of Discord's gateway is no JSON`)
        return
    }
    if (!isRecord(data)) return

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
        case 'CHANNEL_DELETE': {
            const channel = channels.get(data.id) ?? rememberChannel(data)
            channels.delete(data.id)
            version++
            return channel && dispatch({ type: kind, channel })
        }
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

// The app calls these, see `PhoenixMessages.kt`
registerCallable('DuskcordPhoenixDiscord', () => ({ outgoing, event, ready }))
