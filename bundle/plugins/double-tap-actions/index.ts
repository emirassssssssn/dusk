import { ToastActionCreators } from '@duskcord/discord/actions'
import { Stores } from '@duskcord/discord/flux'
import { getModuleWithImportedPath } from '@duskcord/discord/utils/modules/finders'
import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { getModules } from '@duskcord/modules/finders'
import { withProps } from '@duskcord/modules/finders/filters'
import { instead } from '@duskcord/patcher'
import { beforeJSX } from '@duskcord/react/jsx-runtime'
import { ActionNames, chooseAction, Defaults } from './actions'
import Settings from './Settings'
import type { FC } from 'react'
import type { Storage } from './actions'

/** What the plugin uses of a message of Discord. */
interface Message {
    id: string
    content?: string
    author?: { id: string }
}

interface Channel {
    id: string
}

/** The commands of the text box. */
interface TextBox {
    openSystemKeyboard?(): void
    dismissKeyboard?(): void
}

type TextBoxRef = { current: TextBox | null }

interface DoubleTapModule {
    /** Discord calls this for every double tap on a message. */
    handleAddDefaultDoubleTapReaction(
        message: Message,
        channel: Channel,
    ): unknown
}

interface InputsModule {
    getBestActiveInputForChannelId(
        channelId: string,
    ): TextBox | null | undefined
}

interface ReplyModule {
    default(options: {
        message: Message
        channel: Channel
        chatInputRef: TextBoxRef
        actionSource: string
    }): unknown
}

interface EditModule {
    handleEdit(
        message: Message,
        channel: Channel,
        chatInputRef: TextBoxRef,
        source: string,
    ): unknown
}

interface CanEditModule {
    default(message: Message, userId: string): boolean
}

interface UsedStores {
    UserStore?: { getCurrentUser(): { id: string } | undefined }
}

/** What Android sends for a swipe on a message. */
type SwipeHandler = (event: { nativeEvent: { messageId: string } }) => unknown

interface ChatProps {
    onDoubleTapMessage?: (...args: unknown[]) => unknown
    onInitiateReply?: SwipeHandler
    onInitiateEdit?: SwipeHandler
}

/**
 * The swipe actions of a chat. They load the parts of Discord that they need,
 * and have the text box of the chat.
 */
interface Swipes {
    reply?: SwipeHandler
    edit?: SwipeHandler
}

const Paths = {
    chat: 'modules/chat/native/Chat.android.tsx',
    reply: 'modules/replies/native/replyToMessage.tsx',
    edit: 'modules/messages/native/long_press/LongPressMessageActionSheetUtils.tsx',
    canEdit: 'modules/messages/canEditMessage.tsx',
}

/** Discord's name for actions from the menu of a message, which only open things. */
const Source = 'action_sheet'

const ToastKey = 'DOUBLE_TAP_ACTIONS'

/** Discord opens the keyboard without checking that there is a text box. */
const NoTextBox: TextBox = {
    openSystemKeyboard() {},
    dismissKeyboard() {},
}

function toast(text: string) {
    try {
        ToastActionCreators.open(ToastKey, { text })
    } catch {}
}

export default plugin<{ jsonStorage: Storage }>({
    jsonStorage: { load: true, default: Defaults },
    start({ cleanup, jsonStorage, logger }) {
        /** Parts of Discord. Missing until Discord loaded them. */
        const parts: {
            inputs?: InputsModule
            reply?: ReplyModule
            edit?: EditModule
            canEdit?: CanEditModule
        } = {}

        /** The swipe actions of the chat that is being double tapped. */
        let tapped: Swipes | undefined
        /** The double tap of each chat, with the plugin around it. */
        const wrapped = new WeakMap<
            (...args: unknown[]) => unknown,
            { onDoubleTap: (...args: unknown[]) => unknown; swipes: Swipes }
        >()

        const toEvent = (message: Message) => ({
            nativeEvent: { messageId: message.id },
        })

        /** The text box of the chat, so the keyboard can open. */
        const getTextBox = (channel: Channel): TextBoxRef => {
            try {
                const box = parts.inputs?.getBestActiveInputForChannelId(
                    channel.id,
                )
                return { current: box ?? NoTextBox }
            } catch {
                return { current: NoTextBox }
            }
        }

        function reply(message: Message, channel: Channel) {
            // Like swiping the message, which always works in the chat
            if (tapped?.reply) {
                tapped.reply(toEvent(message))
                return true
            }
            if (!parts.reply) return false
            parts.reply.default({
                message,
                channel,
                chatInputRef: getTextBox(channel),
                actionSource: Source,
            })
            return true
        }

        function edit(message: Message, channel: Channel, userId: string) {
            if (tapped?.edit) {
                tapped.edit(toEvent(message))
                // The swipe loads this, and does nothing for messages that can't change
                if (parts.canEdit && !parts.canEdit.default(message, userId))
                    toast("This message can't be edited")
                return true
            }
            if (!parts.edit || !parts.canEdit) return false
            // Polls, voice messages and messages that failed can't change
            if (!parts.canEdit.default(message, userId)) {
                toast("This message can't be edited")
                return true
            }
            parts.edit.handleEdit(message, channel, getTextBox(channel), Source)
            return true
        }

        function copy({ content }: Message) {
            if (!content) {
                toast('This message has no text')
                return
            }
            Clipboard.setString(content)
            toast('Copied the text')
        }

        cleanup(
            // Remembers the chat during its double tap, for its swipe actions
            getModuleWithImportedPath<{ default: FC<ChatProps> }>(
                Paths.chat,
                ({ default: Chat }) => {
                    cleanup(
                        beforeJSX(Chat, args => {
                            const [type, props, key] = args
                            const tap = props?.onDoubleTapMessage
                            if (typeof tap !== 'function') return args

                            let entry = wrapped.get(tap)
                            if (!entry) {
                                const swipes: Swipes = {}
                                entry = {
                                    swipes,
                                    onDoubleTap(...tapArgs) {
                                        tapped = swipes
                                        try {
                                            return tap(...tapArgs)
                                        } finally {
                                            tapped = undefined
                                        }
                                    },
                                }
                                wrapped.set(tap, entry)
                            }
                            entry.swipes.reply = props.onInitiateReply
                            entry.swipes.edit = props.onInitiateEdit
                            return [
                                type,
                                {
                                    ...props,
                                    onDoubleTapMessage: entry.onDoubleTap,
                                },
                                key,
                            ]
                        }),
                    )
                },
            ),
            getModuleWithImportedPath<ReplyModule>(Paths.reply, exports => {
                parts.reply = exports
            }),
            getModuleWithImportedPath<EditModule>(Paths.edit, exports => {
                parts.edit = exports
            }),
            getModuleWithImportedPath<CanEditModule>(Paths.canEdit, exports => {
                parts.canEdit = exports
            }),
            getModules(
                withProps<InputsModule>('getBestActiveInputForChannelId'),
                exports => {
                    parts.inputs = exports
                },
                { max: 1 },
            ),
            getModules(
                withProps<DoubleTapModule>('handleAddDefaultDoubleTapReaction'),
                exports => {
                    cleanup(
                        instead(
                            exports,
                            'handleAddDefaultDoubleTapReaction',
                            (args, react) => {
                                const [message, channel] = args
                                const { UserStore } = Stores as UsedStores
                                const userId = UserStore?.getCurrentUser()?.id
                                const isOwn =
                                    !!userId && message?.author?.id === userId
                                const action = chooseAction(
                                    jsonStorage.cache,
                                    isOwn,
                                )

                                if (action === 'react') return react(...args)
                                if (action === 'nothing') return

                                try {
                                    if (action === 'copy') return copy(message)
                                    if (
                                        action === 'reply' &&
                                        reply(message, channel)
                                    )
                                        return
                                    if (
                                        action === 'edit' &&
                                        edit(message, channel, userId!)
                                    )
                                        return
                                } catch (error) {
                                    logger.error(`Could not ${action}`, error)
                                }

                                // A reaction instead would be seen by everyone
                                toast(
                                    `Could not ${ActionNames[action].label.toLowerCase()} here. The menu of the message still can.`,
                                )
                            },
                        ),
                    )
                },
                { max: 1 },
            ),
        )
    },
    SettingsComponent: Settings,
})
