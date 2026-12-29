import { Dispatcher } from '@duskcord/discord/common/flux'
import { onFluxEventDispatched, Stores } from '@duskcord/discord/flux'
import { getModuleWithImportedPath } from '@duskcord/discord/utils/modules/finders'
import { getModules } from '@duskcord/modules/finders'
import { withProps } from '@duskcord/modules/finders/filters'
import { instead } from '@duskcord/patcher'
import { AppState } from 'react-native'
import { Defaults, versionsOf } from './log'
import { addToMenu } from './menu'
import { describePlace, Highlights, shouldSave, toEntry } from './messages'
import SettingsPage from './SettingsPage'
import { LoggerMenu } from './sheets'
import { createLogStore, running } from './store'
import type { ReactNode } from 'react'
import type { Storage } from './log'
import type { Channel, MessageRecord } from './messages'

/** Set on events that this plugin sends, so it lets them through. */
const Mark = 'duskcordMessageLogger'

interface Marked {
    type: string
    [Mark]?: true
}

interface DeleteEvent extends Marked {
    id: string
    channelId: string
    guildId?: string
}

interface BulkDeleteEvent extends Marked {
    ids?: string[]
    channelId: string
    guildId?: string
}

interface UpdateEvent {
    type: string
    guildId?: string
    message?: {
        id: string
        channel_id: string
        guild_id?: string
        content?: string
        edited_timestamp?: string | null
    }
}

interface UsedStores {
    MessageStore?: {
        getMessage(channelId: string, id: string): MessageRecord | undefined
    }
    ChannelStore?: { getChannel(id: string): Channel | undefined }
    GuildStore?: { getGuild(id: string): { name?: string } | undefined }
    UserStore?: { getCurrentUser(): { id: string } | undefined }
}

interface HighlightModule {
    createBackgroundHighlight(options: { message?: { id?: string } }): unknown
    createSwipeActions: unknown
}

interface MessageOptions {
    message?: { id?: string }
}

/** Draws messages of a chat again. Discord only does it for messages that changed. */
type UpdateRows = (options: {
    updateMessageIds: Set<string>
    isAnimated: boolean
}) => void

interface RowManagerModule {
    default(options: { channelId?: string }): { updateRows?: UpdateRows }
}

const Paths = {
    content: 'modules/messages/native/renderer/createMessageContent.tsx',
    menu: 'modules/messages/native/long_press/LongPressMessageActionSheet.tsx',
    rows: 'modules/messages/native/hooks/useRowManager.tsx',
}

/** Discord puts it in brackets after the text, like "(edited)". */
const DeletedLabel = 'deleted'

/** How many open chats the plugin can draw again. */
const MaxChats = 8

/** Where a deleted message that stays in the chat is. */
interface Kept {
    channelId: string
    guildId?: string
}

export default plugin<{ jsonStorage: Storage }>({
    jsonStorage: { load: true, default: Defaults },
    start({ cleanup, jsonStorage, logger }) {
        const store = createLogStore(jsonStorage)
        running.store = store

        /** Deleted messages that stay in the chat, by their ID. */
        const kept = new Map<string, Kept>()
        /** Discord can send the same deletion twice. */
        const saved = new Set<string>()

        // Discord loads stores late, so they are read each time
        const stores = () => Stores as UsedStores

        function findPlace(channelId: string, eventGuildId?: string | null) {
            const { ChannelStore, GuildStore } = stores()
            const channel = ChannelStore?.getChannel(channelId)
            const guildId = eventGuildId || channel?.guild_id || undefined
            const guildName = guildId
                ? (GuildStore?.getGuild(guildId)?.name ?? 'Server')
                : undefined
            return { guildId, place: describePlace(channel, guildName) }
        }

        /** What to do with one deleted message. */
        function onDeleted(
            id: string,
            channelId: string,
            eventGuildId?: string,
        ): 'pass' | 'keep' | 'block' {
            // Already in the chat as deleted
            if (kept.has(id)) return 'block'

            const options = store.options()
            if (!options.keepInChat && !options.saveDeleted) return 'pass'

            const message = stores().MessageStore?.getMessage(channelId, id)
            // Discord never loaded it, so there's nothing to keep
            if (!message) return 'pass'

            const { guildId, place } = findPlace(channelId, eventGuildId)
            const userId = stores().UserStore?.getCurrentUser()?.id
            if (!shouldSave(message, guildId, options, userId)) return 'pass'

            if (options.saveDeleted && !saved.has(id)) {
                saved.add(id)
                store.add(
                    toEntry('deleted', message, {
                        channelId,
                        guildId,
                        place,
                        now: Date.now(),
                    }),
                )
            }

            if (!options.keepInChat) return 'pass'
            kept.set(id, { channelId, guildId })
            return 'keep'
        }

        /** The open chats, by channel. */
        const chats = new Map<string, UpdateRows>()
        /** Messages to draw again, by channel. */
        const changed = new Map<string, Set<string>>()
        let isPlanned = false

        /** Draws the messages again, as Discord doesn't know that they changed. */
        function redraw(ids: Iterable<string>) {
            for (const id of ids) {
                const where = kept.get(id)
                if (!where) continue
                const inChat = changed.get(where.channelId) ?? new Set()
                changed.set(where.channelId, inChat.add(id))
            }
            if (isPlanned || !changed.size) return
            isPlanned = true
            // Discord is still handling the event that deleted them
            setTimeout(() => {
                isPlanned = false
                for (const [channelId, updateMessageIds] of changed)
                    attempt(
                        () =>
                            chats.get(channelId)?.({
                                updateMessageIds,
                                isAnimated: false,
                            }),
                        undefined,
                    )
                changed.clear()
            }, 0)
        }

        function removeFromChat(id: string) {
            const where = kept.get(id)
            if (!where) return
            kept.delete(id)
            Dispatcher.dispatch({
                type: 'MESSAGE_DELETE',
                id,
                channelId: where.channelId,
                guildId: where.guildId,
                [Mark]: true,
            } as never)
        }

        function attempt<T>(action: () => T, fallback: T): T {
            try {
                return action()
            } catch (error) {
                logger.error('Message Logger', error)
                return fallback
            }
        }

        cleanup(
            onFluxEventDispatched<DeleteEvent>('MESSAGE_DELETE', event => {
                if (event[Mark]) return event
                const { id, channelId, guildId } = event
                const result = attempt(
                    () => onDeleted(id, channelId, guildId),
                    'pass',
                )
                if (result === 'keep') redraw([id])
                // Discord never deletes it, so the message stays where it was
                return result === 'pass' ? event : undefined
            }),

            onFluxEventDispatched<BulkDeleteEvent>(
                'MESSAGE_DELETE_BULK',
                event => {
                    if (event[Mark] || !Array.isArray(event.ids)) return event
                    const { channelId, guildId } = event
                    const rest: string[] = []
                    const marked: string[] = []
                    for (const id of event.ids) {
                        const result = attempt(
                            () => onDeleted(id, channelId, guildId),
                            'pass',
                        )
                        if (result === 'pass') rest.push(id)
                        else if (result === 'keep') marked.push(id)
                    }

                    redraw(marked)
                    if (!rest.length) return
                    return { ...event, ids: rest }
                },
            ),

            onFluxEventDispatched<UpdateEvent>('MESSAGE_UPDATE', event => {
                attempt(() => {
                    const next = event.message
                    // Discord also sends updates for embeds, without new text
                    if (
                        !next ||
                        typeof next.content !== 'string' ||
                        !next.edited_timestamp
                    )
                        return

                    const options = store.options()
                    if (!options.saveEdits) return

                    const old = stores().MessageStore?.getMessage(
                        next.channel_id,
                        next.id,
                    )
                    if (!old || (old.content ?? '') === next.content) return

                    const { guildId, place } = findPlace(
                        next.channel_id,
                        next.guild_id ?? event.guildId,
                    )
                    const userId = stores().UserStore?.getCurrentUser()?.id
                    if (!shouldSave(old, guildId, options, userId)) return

                    store.add(
                        toEntry('edited', old, {
                            channelId: next.channel_id,
                            guildId,
                            place,
                            now: Date.now(),
                            after: next.content,
                        }),
                    )
                }, undefined)
                return event
            }),

            // The red background of a deleted message
            getModules(
                withProps<HighlightModule>(
                    'createBackgroundHighlight',
                    'createSwipeActions',
                ),
                exports => {
                    cleanup(
                        instead(
                            exports,
                            'createBackgroundHighlight',
                            (args, original) => {
                                const id = args[0]?.message?.id
                                if (id && kept.has(id)) {
                                    const { look } = store.options()
                                    if (look !== 'none')
                                        return { ...Highlights[look] }
                                }
                                return original(...args)
                            },
                        ),
                    )
                },
                { max: 1 },
            ),

            // "(deleted)" where Discord writes "(edited)"
            getModuleWithImportedPath<{
                default(options: MessageOptions): unknown
            }>(Paths.content, exports => {
                cleanup(
                    instead(exports, 'default', (args, original) => {
                        const content = original(...args) as {
                            edited?: string
                        } | null
                        const id = args[0]?.message?.id
                        if (id && kept.has(id) && content)
                            content.edited = DeletedLabel
                        return content
                    }),
                )
            }),

            // Each open chat, so its messages can be drawn again
            getModuleWithImportedPath<RowManagerModule>(Paths.rows, exports => {
                cleanup(
                    instead(exports, 'default', (args, useRowManager) => {
                        const manager = useRowManager(...args)
                        const channelId = args[0]?.channelId
                        const update = manager?.updateRows
                        if (channelId && typeof update === 'function') {
                            chats.delete(channelId)
                            chats.set(channelId, update)
                            if (chats.size > MaxChats)
                                chats.delete(chats.keys().next().value!)
                        }
                        return manager
                    }),
                )
            }),

            getModuleWithImportedPath<{
                default(props: MessageOptions, ...rest: unknown[]): ReactNode
            }>(Paths.menu, exports => {
                cleanup(
                    instead(exports, 'default', (args, original) => {
                        const menu = original(...args)
                        const id = args[0]?.message?.id
                        if (!id) return menu

                        const isKept = kept.has(id)
                        const versions = attempt(
                            () => versionsOf(store.entries(), id),
                            [],
                        )
                        if (!isKept && versions.length < 2) return menu

                        return addToMenu(
                            menu,
                            <LoggerMenu
                                isKept={isKept}
                                key="MESSAGE_LOGGER"
                                onRemove={() => removeFromChat(id)}
                                versions={versions}
                            />,
                        )
                    }),
                )
            }),
        )

        // The chat follows the options at once
        let shown = store.options()
        cleanup(
            jsonStorage.subscribe(() => {
                const options = store.options()
                const before = shown
                shown = options
                if (!options.keepInChat && before.keepInChat)
                    for (const id of [...kept.keys()])
                        attempt(() => removeFromChat(id), undefined)
                else if (options.look !== before.look) redraw(kept.keys())
            }),
        )

        // Saves what is waiting before Android can close the app
        const subscription = AppState.addEventListener('change', state => {
            if (state !== 'active') void store.flush()
        })

        cleanup(() => {
            subscription.remove()
            void store.flush()
            if (running.store === store) running.store = undefined
            // Without the plugin, deleted messages go away like they do in Discord
            for (const id of [...kept.keys()])
                attempt(() => removeFromChat(id), undefined)
        })
    },
    SettingsComponent: SettingsPage,
})
