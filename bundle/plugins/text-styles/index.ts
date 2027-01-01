import { withProps } from '@duskcord/modules/finders/filters'
import { lazyModule } from '@duskcord/utils/modules/lazy'
import Settings from './Settings'
import { styleText } from './styles'

export interface Storage {
    prefix: string
}

const DefaultPrefix = '.'

/** Runs after plugins that replace words, as they can't read changed letters. */
const HookOrder = { priority: 500 }

interface MessageActionCreators {
    sendMessage(
        channelId: string,
        message: { content?: string },
        ...rest: unknown[]
    ): Promise<unknown>
    editMessage(): Promise<unknown>
}

export default plugin<{ jsonStorage: Storage }>({
    jsonStorage: { load: true, default: { prefix: DefaultPrefix } },
    start({ cleanup, jsonStorage }) {
        cleanup(
            lazyModule(
                withProps<MessageActionCreators>('sendMessage', 'editMessage'),
            ).before(
                'sendMessage',
                ([channelId, message, ...rest]) => {
                    const prefix = jsonStorage.cache?.prefix ?? DefaultPrefix
                    const content =
                        message.content && styleText(message.content, prefix)

                    return [channelId, { ...message, content }, ...rest]
                },
                HookOrder,
            ),
        )
    },
    SettingsComponent: Settings,
})
