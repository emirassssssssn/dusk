import { withProps } from '@duskcord/modules/finders/filters'
import { lazyModule } from '@duskcord/utils/modules/lazy'
import { replaceCalculations } from './calculate'
import Settings from './Settings'

export interface Storage {
    keepQuestion: boolean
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
    jsonStorage: { load: true, default: { keepQuestion: false } },
    start({ cleanup, jsonStorage }) {
        const change = (message: Message) => ({
            ...message,
            content:
                message.content &&
                replaceCalculations(
                    message.content,
                    jsonStorage.cache?.keepQuestion,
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
