import { ToastActionCreators } from '@duskcord/discord/actions'
import { onFluxEventDispatched, Stores } from '@duskcord/discord/flux'
import { Matches } from './matches'
import Settings from './Settings'
import { findWord, readWords } from './words'

export interface Storage {
    /** Text of the input, with a word on each line. */
    words: string
    withBots: boolean
}

interface MessageEvent {
    guildId?: string | null
    channelId: string
    optimistic?: boolean
    message: {
        id: string
        content?: string
        author?: {
            id: string
            username: string
            global_name?: string | null
            bot?: boolean
        }
    }
}

interface UsedStores {
    ChannelStore?: { getChannel(id: string): { name?: string } | undefined }
    GuildStore?: { getGuild(id: string): { name: string } | undefined }
    RelationshipStore?: { isBlockedOrIgnored(userId: string): boolean }
    SelectedChannelStore?: { getChannelId(): string | null | undefined }
    UserStore?: { getCurrentUser(): { id: string } | undefined }
}

const ToastKey = 'KEYWORD_ALERTS'
const ToastInterval = 3000
const MaxTextLength = 80

const Defaults: Storage = { words: '', withBots: false }

export default plugin<{ jsonStorage: Storage }>({
    jsonStorage: { load: true, default: Defaults },
    start({ cleanup, jsonStorage }) {
        const stores = Stores as UsedStores
        let lastToast = 0

        function check({ message, channelId, guildId }: MessageEvent) {
            const { id, content, author } = message
            const { words, withBots } = { ...Defaults, ...jsonStorage.cache }
            if (!content || !author || (author.bot && !withBots)) return

            const word = findWord(content, readWords(words))
            if (
                !word ||
                author.id === stores.UserStore?.getCurrentUser()?.id ||
                stores.RelationshipStore?.isBlockedOrIgnored(author.id) ||
                Matches.get().some(match => match.messageId === id)
            )
                return

            const channel = stores.ChannelStore?.getChannel(channelId)?.name
            const guild = guildId && stores.GuildStore?.getGuild(guildId)?.name
            const match = {
                messageId: id,
                channelId,
                guildId,
                word,
                author: author.global_name || author.username,
                place: guild
                    ? `#${channel} in ${guild}`
                    : channel || 'Direct message',
                text: shorten(content),
            }
            Matches.add(match)

            const isOpen =
                stores.SelectedChannelStore?.getChannelId() === channelId
            if (isOpen || Date.now() - lastToast < ToastInterval) return

            lastToast = Date.now()
            ToastActionCreators.open(ToastKey, {
                text: `“${word}” in ${match.place}\n${match.author}: ${match.text}`,
            })
        }

        cleanup(
            onFluxEventDispatched<MessageEvent>('MESSAGE_CREATE', event => {
                // After Discord handled the message
                if (!event.optimistic) setTimeout(() => check(event))
                return event
            }),
            Matches.clear,
        )
    },
    SettingsComponent: Settings,
})

function shorten(text: string) {
    const line = text.replace(/\s+/g, ' ').trim()
    return line.length > MaxTextLength
        ? `${line.slice(0, MaxTextLength)}…`
        : line
}
