import { withProps } from '@duskcord/modules/finders/filters'
import { lazyModule } from '@duskcord/utils/modules/lazy'
import { findLeaks } from './find'
import Settings from './Settings'
import { askToSend } from './Warning'
import type { Kind } from './find'

export type Storage = Record<Kind, boolean>

interface MessageActionCreators {
    sendMessage(
        channelId: string,
        message: { content?: string },
        ...rest: unknown[]
    ): Promise<unknown>
    editMessage(): Promise<unknown>
}

const Defaults: Storage = {
    card: true,
    iban: true,
    id: true,
    email: true,
    phone: true,
    ip: true,
    key: true,
}

export default plugin<{ jsonStorage: Storage }>({
    jsonStorage: { load: true, default: Defaults },
    start({ cleanup, jsonStorage }) {
        cleanup(
            lazyModule(
                withProps<MessageActionCreators>('sendMessage', 'editMessage'),
            ).instead('sendMessage', function (args, original) {
                const send = () => Reflect.apply(original, this, args)

                const text = args[1].content ?? ''
                const kinds = { ...Defaults, ...jsonStorage.cache }
                const leaks = findLeaks(text, kinds)

                return leaks.length ? askToSend(leaks, text, send) : send()
            }),
        )
    },
    SettingsComponent: Settings,
})
