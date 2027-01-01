import { onFluxEventDispatched, Stores } from '@duskcord/discord/flux'
import Settings from './Settings'
import { addMessage, EmptyStats } from './stats'
import type { Stats } from './stats'

interface MessageEvent {
    /** Set before Discord's servers have the message. */
    optimistic?: boolean
    message: { id: string; author?: { id: string } }
}

interface UsedStores {
    UserStore?: { getCurrentUser(): { id: string } | undefined }
}

/** Enough to notice the same message twice. */
const MaxSeenIds = 50

export default plugin<{ jsonStorage: Stats }>({
    jsonStorage: { load: true, default: EmptyStats },
    start({ cleanup, jsonStorage }) {
        const seenIds: string[] = []

        async function count() {
            // Without the numbers from before, it would start over
            const before = jsonStorage.cache ?? (await jsonStorage.get())
            const stats = addMessage({ ...EmptyStats, ...before }, new Date())
            // Replaces all of it, as a merge would keep old days
            await jsonStorage.set(stats, true)
        }

        cleanup(
            onFluxEventDispatched<MessageEvent>('MESSAGE_CREATE', event => {
                const { UserStore } = Stores as UsedStores
                const { optimistic, message } = event
                const isOwn =
                    message.author?.id === UserStore?.getCurrentUser()?.id

                if (isOwn && !optimistic && !seenIds.includes(message.id)) {
                    seenIds.push(message.id)
                    if (seenIds.length > MaxSeenIds) seenIds.shift()
                    count()
                }

                return event
            }),
        )
    },
    SettingsComponent: Settings,
})
