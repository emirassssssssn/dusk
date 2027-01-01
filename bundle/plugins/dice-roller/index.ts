import { withProps } from '@duskcord/modules/finders/filters'
import { lazyModule } from '@duskcord/utils/modules/lazy'
import { replaceRolls } from './roll'
import Settings from './Settings'

interface MessageActionCreators {
    sendMessage(
        channelId: string,
        message: { content?: string },
        ...rest: unknown[]
    ): Promise<unknown>
    editMessage(): Promise<unknown>
}

export default plugin({
    start({ cleanup }) {
        // Edits stay as they are, so nobody rolls again in a sent message
        cleanup(
            lazyModule(
                withProps<MessageActionCreators>('sendMessage', 'editMessage'),
            ).before('sendMessage', ([channelId, message, ...rest]) => [
                channelId,
                {
                    ...message,
                    content: message.content && replaceRolls(message.content),
                },
                ...rest,
            ]),
        )
    },
    SettingsComponent: Settings,
})
