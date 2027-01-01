import { withProps } from '@duskcord/modules/finders/filters'
import { lazyModule } from '@duskcord/utils/modules/lazy'
import Settings from './Settings'
import { replaceTimes } from './timestamps'

export interface Storage {
    addRelative: boolean
}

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

export default plugin<{ jsonStorage: Storage }>({
    jsonStorage: { load: true, default: { addRelative: false } },
    start({ cleanup, jsonStorage }) {
        const change = (message: Message) => ({
            ...message,
            content:
                message.content &&
                replaceTimes(
                    message.content,
                    new Date(),
                    jsonStorage.cache?.addRelative,
                ),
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
