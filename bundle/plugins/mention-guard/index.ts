import { Stores } from '@duskcord/discord/flux'
import { withProps } from '@duskcord/modules/finders/filters'
import { lazyModule } from '@duskcord/utils/modules/lazy'
import { describeMentions } from './mentions'
import Settings from './Settings'
import { askToSend } from './Warning'
import type { Options } from './mentions'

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
        getChannel(
            id: string,
        ): { type: number; guild_id?: string | null } | undefined
    }
    GuildMemberCountStore?: {
        getMemberCount(guildId: string): number | null | undefined
    }
}

const DirectMessageType = 1

const Defaults: Options = { everyone: true, here: true, roles: true }

export default plugin<{ jsonStorage: Options }>({
    jsonStorage: { load: true, default: Defaults },
    start({ cleanup, jsonStorage }) {
        cleanup(
            lazyModule(
                withProps<MessageActionCreators>('sendMessage', 'editMessage'),
            ).instead('sendMessage', function (args, original) {
                const send = () => Reflect.apply(original, this, args)

                const [channelId, { content: text = '' }] = args
                const mentions = describeMentions(text, {
                    ...Defaults,
                    ...jsonStorage.cache,
                })
                if (!mentions) return send()

                const { ChannelStore, GuildMemberCountStore } =
                    Stores as UsedStores

                // These words do nothing in a chat of two people
                const channel = ChannelStore?.getChannel(channelId)
                if (channel?.type === DirectMessageType) return send()

                const members =
                    channel?.guild_id &&
                    GuildMemberCountStore?.getMemberCount(channel.guild_id)

                return askToSend(
                    { mentions, members: members || undefined, text },
                    send,
                )
            }),
        )
    },
    SettingsComponent: Settings,
})
