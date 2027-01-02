import { describe } from '../env/console'
import { hostLog, hostNow, LogLevel } from '../host'
import { callApp } from '../native/app'
import { hintChannel, shownChat } from '../screens/channel'
import { FluxDispatcher } from './flux'
import { channels } from './gateway'
import { isOlder } from './history'
import { closeAllPages } from './navigation'
import { closeOverlaysOfUser } from './overlays'

/**
 * Going to a chat or to a message, which plugins ask of Discord's functions `jumpToMessage`, `transitionToGuild` and
 * `transitionTo`.
 *
 * Phoenix opens a chat in its core, where no script reaches. So the app hands Phoenix one of Discord's links, as if the
 * user tapped it, see `ChatLink.kt`. Phoenix opens the chat and loads its messages. Duskcord sends no request.
 */

/** Messages that come later than this after a jump are not for it. */
export const LoadMs = 10_000

const Id = /^\d{1,20}$/
/** What plugins get for a chat whose channel nothing told, see `screens/channel.ts`. */
const UnknownChannel = '0'

/** A jump to a message while Phoenix loads the messages around it. */
interface Jump {
    guild: string | null
    channel: string
    message: string
    at: number
    /** Whether the user was in this chat already. */
    wasThere: boolean
}

let waiting: Jump | undefined

/** A server, a channel and a message, each null if the link has none. Without a server the chat is a direct one. */
type Place = [
    guild: string | null,
    channel: string | null,
    message: string | null,
]

function follow(...place: Place) {
    if (!callApp<boolean>('discord.open', ...place))
        throw new Error("Phoenix can't open a chat now")

    // As for a row that the user presses: the chat that comes next is this one. Phoenix can build the open one anew.
    const [, channel] = place
    if (channel) hintChannel('press', channel)
}

function open(...place: Place) {
    // They would stay above the chat
    closeOverlaysOfUser()
    closeAllPages()

    const [guild, channel, message] = place
    const wasThere = shownChat() === channel
    waiting =
        channel && message
            ? { guild, channel, message, at: hostNow(), wasThere }
            : undefined
    follow(...place)
}

/** The message after one that isn't there, else the last one before it. */
function nearest(ids: readonly string[], to: string): string | undefined {
    let after: string | undefined
    let before: string | undefined
    for (const id of ids)
        if (isOlder(to, id)) {
            if (!after || isOlder(id, after)) after = id
        } else if (!before || isOlder(before, id)) before = id

    return after ?? before
}

/**
 * Phoenix loaded the messages around the one that a plugin jumped to. If it isn't among them, as when somebody deleted
 * it, the jump goes to the one next to it. That one exists, so there is no third try.
 */
FluxDispatcher.subscribe(
    'LOAD_MESSAGES_SUCCESS',
    ({ channelId, messages, jump }) => {
        const asked = waiting
        if (
            !asked ||
            channelId !== asked.channel ||
            jump?.messageId !== asked.message
        )
            return
        waiting = undefined
        if (hostNow() - asked.at > LoadMs) return

        const ids: string[] = messages.map(({ id }: { id: string }) => id)
        const isThere = ids.includes(asked.message)
        hostLog(
            LogLevel.Info,
            `Phoenix loaded ${ids.length} messages for the jump of a plugin, ${isThere ? 'with' : 'without'} the one that it asked for`,
        )
        if (isThere) return

        // The user can have left the chat in the meantime. Without a chat bar, this can also be one to read only.
        const chat = shownChat()
        const isGone =
            chat === undefined
                ? asked.wasThere
                : chat !== null && chat !== asked.channel
        const next = nearest(ids, asked.message)
        if (!next || isGone) return

        try {
            follow(asked.guild, asked.channel, next)
        } catch (error) {
            hostLog(LogLevel.Warn, describe(error))
        }
    },
)

const isId = (value: unknown): value is string =>
    typeof value === 'string' && Id.test(value)

/** A part of Discord's module for messages, which the one in `messages.ts` belongs to as well. */
export const JumpActions = {
    /**
     * Goes to a message, and opens its chat if another one is open. A message that isn't there leads to the one after
     * it. Fails for a channel that Duskcord doesn't know.
     */
    async jumpToMessage({
        channelId,
        messageId,
    }: {
        channelId: string
        messageId: string
    }): Promise<void> {
        const channel = channels.get(channelId)
        if (!channel || channelId === UnknownChannel)
            throw new Error("Duskcord doesn't know this channel")
        if (!isId(messageId)) throw new Error('A jump needs a message')

        open(channel.guild_id, channelId, messageId)
    },

    /** Plugins find the module by this name too. Only Phoenix loads messages. */
    async fetchMessages(): Promise<void> {
        throw new Error("Duskcord can't load messages by itself in Phoenix")
    },
}

/** Discord's address of a chat or a message: the server or `@me`, the channel and the message. */
const ChatPath =
    /^\/channels\/(@me|\d{1,20})(?:\/(\d{1,20})(?:\/(\d{1,20}))?)?\/?(?:[?#]|$)/

/** Discord's functions for the screens of the app by their address. Only the addresses of chats lead somewhere. */
export const RouterUtils = {
    transitionTo(path: string) {
        const place = ChatPath.exec(String(path))
        if (!place) {
            hostLog(
                LogLevel.Warn,
                "A plugin asked for a screen of Discord that Duskcord can't open in Phoenix",
            )
            return
        }

        const [, guild, channel, message] = place
        RouterUtils.transitionToGuild(guild!, channel, message)
    },

    transitionToGuild(
        guildId: string | null,
        channelId?: string | null,
        messageId?: string | null,
    ) {
        try {
            open(
                guildId === '@me' ? null : guildId,
                channelId ?? null,
                messageId ?? null,
            )
        } catch (error) {
            // Discord's own function tells its caller nothing either
            hostLog(LogLevel.Warn, describe(error))
        }
    },
}
