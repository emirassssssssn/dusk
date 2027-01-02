import { define } from '../metro/table'
import { Parts } from '../screens/composer'
import {
    ContentModule,
    HighlightModule,
    RowManagerModule,
} from '../screens/marks'
import { MenuUtilsModule, TextsModule } from '../screens/menu'
import { MessageMenuModule } from '../screens/message-menu'
import { CanEditModule, DoubleTapModule, ReplyModule } from '../screens/taps'
import { ImportTrackerId } from './core'

/**
 * The parts of Discord's own screens that plugins change, as modules at the paths of Discord's source files.
 *
 * A plugin waits for such a module by its path, and puts a hook on its component or a patch on its function.
 * Phoenix draws these screens without React, so the modules here hold stand-ins, see `screens/composer.tsx`,
 * `screens/marks.tsx`, `screens/message-menu.tsx`, `screens/menu.ts` and `screens/taps.ts`.
 */

/** Runs after the app started, as Discord loads the modules of a screen when the screen first shows. */
function part(path: string, exports: object) {
    define(path, () => exports, {
        late: true,
        deps: () => [ImportTrackerId],
        path,
    })
}

const ChatInput = 'modules/chat_input/native'

part(`${ChatInput}/ChatInput.tsx`, Parts.ChatInput)
part(`${ChatInput}/ChatInputContextBar.tsx`, Parts.ContextBar)
part(`${ChatInput}/action_buttons/ChatInputActions.tsx`, Parts.Actions)
part(
    `${ChatInput}/action_buttons/ChatInputActionButtonGiftOrThread.tsx`,
    Parts.GiftOrThread,
)
part(`${ChatInput}/action_buttons/ChatInputActionButtonApps.tsx`, Parts.Apps)
part(`${ChatInput}/action_buttons/ChatInputActionButton.tsx`, Parts.Button)
part(`${ChatInput}/accessories/ChatInputCharCounter.tsx`, Parts.CharCounter)
part('modules/messages/useMessageMaxLength.tsx', Parts.MaxLength)

const LongPress = 'modules/messages/native/long_press'

part(`${LongPress}/LongPressMessageActionSheet.tsx`, MessageMenuModule)
part(`${LongPress}/LongPressMessageActionSheetUtils.tsx`, MenuUtilsModule)

part('modules/replies/native/replyToMessage.tsx', ReplyModule)
part('modules/messages/canEditMessage.tsx', CanEditModule)

part('modules/messages/native/renderer/createMessageContent.tsx', ContentModule)
part('modules/messages/native/hooks/useRowManager.tsx', RowManagerModule)

// Found by the names of their exports
define('messageHighlight', () => HighlightModule, {
    late: true,
    deps: () => [ImportTrackerId],
})
define('doubleTap', () => DoubleTapModule, {
    late: true,
    deps: () => [ImportTrackerId],
})
define('intl', () => TextsModule, { deps: () => [ImportTrackerId] })
