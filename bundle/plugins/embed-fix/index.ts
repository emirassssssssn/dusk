import { withProps } from '@duskcord/modules/finders/filters'
import { lazyModule } from '@duskcord/utils/modules/lazy'
import { Defaults, fixLinks } from './links'
import Settings from './Settings'
import type { Options } from './links'

interface Message {
    content?: string
}

interface MessageActionCreators {
    sendMessage(
        channelId: string,
        message: Message,
        ...rest: unknown[]
    ): Promise<unknown>
    editMessage(
        channelId: string,
        messageId: string,
        message: Message,
        ...rest: unknown[]
    ): Promise<unknown>
}

export default plugin<{ jsonStorage: Options }>({
    jsonStorage: { load: true, default: Defaults },
    start({ cleanup, jsonStorage }) {
        const change = (message: Message) => ({
            ...message,
            content:
                message.content &&
                fixLinks(message.content, {
                    ...Defaults,
                    ...jsonStorage.cache,
                }),
        })

        const Messages = lazyModule(
            withProps<MessageActionCreators>('sendMessage', 'editMessage'),
        )

        cleanup(
            Messages.before('sendMessage', ([channelId, message, ...rest]) => [
                channelId,
                change(message),
                ...rest,
            ]),
            Messages.before(
                'editMessage',
                ([channelId, messageId, message, ...rest]) => [
                    channelId,
                    messageId,
                    change(message),
                    ...rest,
                ],
            ),
        )
    },
    SettingsComponent: Settings,
})
