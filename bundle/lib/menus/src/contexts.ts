// What a menu is about, read from the props that Discord hands to the menu's component.
import type {
    ChannelMenuContext,
    GuildMenuContext,
    MessageMenuContext,
    UserMenuContext,
} from './menu'

export type Props = Record<string, any> | null | undefined

const idOf = (record: unknown): string | undefined => {
    const id = (record as { id?: unknown } | null | undefined)?.id
    return typeof id === 'string' && id ? id : undefined
}

/** Server of a channel. Nothing for a direct message, whose server Discord gives as `null`. */
const guildIdOf = (channel: unknown): string | undefined => {
    const id = (channel as { guild_id?: unknown } | null | undefined)?.guild_id
    return typeof id === 'string' && id ? id : undefined
}

export function messageContextOf(props: Props): MessageMenuContext | undefined {
    const message = props?.message
    const channel = props?.channel
    const messageId = idOf(message)
    const channelId = idOf(channel) ?? message?.channel_id
    if (!messageId || typeof channelId !== 'string') return

    return {
        message,
        messageId,
        channel,
        channelId,
        guildId: guildIdOf(channel),
        authorId: idOf(message.author),
        content: typeof message.content === 'string' ? message.content : '',
    }
}

export function channelContextOf(props: Props): ChannelMenuContext | undefined {
    const channel = props?.channel
    const channelId = idOf(channel)
    if (!channelId) return

    return { channel, channelId, guildId: guildIdOf(channel) }
}

export function guildContextOf(props: Props): GuildMenuContext | undefined {
    const guild = props?.guild
    const guildId = idOf(guild)
    if (guildId) return { guild, guildId }
}

export function userContextOf(props: Props): UserMenuContext | undefined {
    const user = props?.user
    const userId = idOf(user)
    if (!userId) return

    const channel = props?.channel ?? undefined
    // Older versions of Discord hand the server over by itself, newer ones with the profile
    const guildId = props?.guild_id ?? props?.displayProfile?.guildId

    return {
        user,
        userId,
        channel,
        channelId: idOf(channel),
        guildId:
            typeof guildId === 'string' && guildId
                ? guildId
                : guildIdOf(channel),
    }
}
