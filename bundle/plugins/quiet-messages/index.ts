import { Stores } from '@duskcord/discord/flux'
import { withProps } from '@duskcord/modules/finders/filters'
import { lazyModule } from '@duskcord/utils/modules/lazy'
import { isBetween } from './hours'
import Settings from './Settings'

export interface Storage {
    from: string
    to: string
    isOnlyPrivate: boolean
}

interface MessageActionCreators {
    sendMessage(
        channelId: string,
        message: { content?: string },
        ...rest: unknown[]
    ): Promise<unknown>
    editMessage(): Promise<unknown>
}

interface UsedStores {
    ChannelStore?: {
        getChannel(id: string): { isPrivate(): boolean } | undefined
    }
}

/** Runs after other plugins, as some only look at the start of a message. */
const HookOrder = { priority: 1000 }

/** Discord removes this from the message, and sends it without a notification. */
const SilentPrefix = '@silent '

const Defaults: Storage = { from: '23:00', to: '08:00', isOnlyPrivate: false }

export default plugin<{ jsonStorage: Storage }>({
    jsonStorage: { load: true, default: Defaults },
    start({ cleanup, jsonStorage }) {
        function isQuiet(channelId: string) {
            const { from, to, isOnlyPrivate } = {
                ...Defaults,
                ...jsonStorage.cache,
            }
            if (!isBetween(new Date(), from, to)) return false

            const { ChannelStore } = Stores as UsedStores
            return (
                !isOnlyPrivate ||
                Boolean(ChannelStore?.getChannel(channelId)?.isPrivate())
            )
        }

        cleanup(
            lazyModule(
                withProps<MessageActionCreators>('sendMessage', 'editMessage'),
            ).before(
                'sendMessage',
                ([channelId, message, ...rest]) => {
                    const { content } = message
                    // Pictures without text have nothing to put the word in
                    if (!content?.trim() || content.startsWith('@silent'))
                        return [channelId, message, ...rest]

                    return isQuiet(channelId)
                        ? [
                              channelId,
                              { ...message, content: SilentPrefix + content },
                              ...rest,
                          ]
                        : [channelId, message, ...rest]
                },
                HookOrder,
            ),
        )
    },
    SettingsComponent: Settings,
})
