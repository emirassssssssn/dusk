import { channelOf, currentUserId, users } from '../discord/gateway'
import { findMessage, MessageRecord, toUser } from '../discord/history'
import { describe } from '../env/console'
import { hostLog, LogLevel } from '../host'
import { esModule } from '../metro/table'
import { channelOfList, UnknownChannel } from './bar-chat'
import { busy, choose, lookFirst, passOn, tapped } from './menu-rows'
import { patchable } from './spot'
import { listen, screensOn } from './views'
import type { ViewEvent } from './views'

/**
 * The double tap on a message, for plugins.
 *
 * In the other client Discord runs `handleAddDefaultDoubleTapReaction` for each one, which adds the reaction that the
 * user chose. A plugin puts an action of its own in its place. Phoenix handles the double tap in its core. So while a
 * plugin has a patch on that function, the app tells double taps on messages to the scripts and not to the core.
 * Duskcord runs the function here, with the patches. Behind them, the core gets the double tap as it was.
 */

/** What plugins get for a user that nothing told. */
const UnknownUser = '0'

/** The types of the messages that people write: a message and a reply. */
const Written: readonly number[] = [0, 19]
/** The flag of a voice message. */
const Voice = 1 << 13
/** The type of a reference to a message that is forwarded. */
const Forwarded = 1

type React = (message: MessageRecord, channel: unknown) => unknown

/** Discord's own function, behind every patch. */
const reactOriginal: React = message => {
    passOn(message.id)
}

let react = reactOriginal
let stopListening: (() => void) | undefined

/** The double tap only comes to the scripts while a plugin looks at it. */
function settle() {
    if (!screensOn()) return

    if (react !== reactOriginal)
        stopListening ??= listen([{ kind: 'rowDoubleTap' }], doubleTapped)
    else {
        stopListening?.()
        stopListening = undefined
    }
}

/** Discord's module for the reaction to a double tap. */
export const DoubleTapModule = Object.defineProperties(
    {},
    {
        handleAddDefaultDoubleTapReaction: patchable(
            () => react,
            next => {
                react = typeof next === 'function' ? next : reactOriginal
                settle()
            },
        ),
    },
) as { handleAddDefaultDoubleTapReaction: React }

/** `modules/replies/native/replyToMessage.tsx` */
export const ReplyModule = esModule({
    default({ message }: { message: { id: string } }) {
        choose(message.id, 'reply')
    },
})

/** `modules/messages/canEditMessage.tsx` */
export const CanEditModule = esModule({
    default: (message: MessageRecord, userId: string): boolean =>
        message.author?.id === userId &&
        Written.includes(message.type) &&
        message.state === 'SENT' &&
        (message.flags & Voice) === 0 &&
        message.poll == null &&
        message.messageReference?.type !== Forwarded,
})

function run(message: MessageRecord) {
    try {
        DoubleTapModule.handleAddDefaultDoubleTapReaction(
            message,
            channelOf(message.channel_id),
        )
    } catch (error) {
        hostLog(
            LogLevel.Error,
            `A plugin failed after a double tap on a message: ${describe(error)}`,
        )
    }
}

/**
 * A message that nothing told of, in a list of Phoenix. Only the user can edit what they wrote, so Phoenix's menu tells
 * their own.
 */
function unknownMessage(id: string, list: number, isOwn: boolean) {
    const me = currentUserId()
    return new MessageRecord({
        id,
        channel_id: channelOfList(list) ?? UnknownChannel,
        author: (isOwn && me && users.get(me)) || toUser({ id: UnknownUser }),
    })
}

function doubleTapped(event: ViewEvent) {
    const { message: id } = event.data
    if (typeof id !== 'string' || busy()) return

    tapped(event.id, id)
    const message = findMessage(id)
    if (message) return run(message)

    // Phoenix drew it from its own cache. What a plugin does can depend on who wrote it.
    const go = (isOwn: boolean) => run(unknownMessage(id, event.id, isOwn))
    if (!lookFirst(id, go)) go(false)
}

/** From here on plugins can use double taps. Does nothing if scripts can't change Phoenix's screens. */
export function startTaps() {
    settle()
}
