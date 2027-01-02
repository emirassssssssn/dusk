import { Tokens } from '@duskcord/discord/common/tokens'
import {
    useContext,
    useImperativeHandle,
    useLayoutEffect,
    useState,
} from 'react'
import { View } from 'react-native'
import { getAddedButtons } from './added'
import { parts } from './discord'
import type { ActionsProps, SideHandle } from './discord'

/** What Discord 352 has between two buttons. */
const DefaultGap = 10

/**
 * The buttons that the user added to the bar, for Discord's Phoenix client.
 *
 * Phoenix draws the bar, its buttons and the text box itself. So these stand together in one place of it: the ones
 * from the left of the text box first, then the ones from the right.
 */
export function PhoenixButtons({ actions }: { actions: ActionsProps }) {
    const settings = useContext(parts.Settings)
    const [isTyping, setTyping] = useState(false)

    useImperativeHandle(
        actions.ref,
        (): SideHandle => ({
            onDismissActions: () => setTyping(true),
            onShowActions: () => setTyping(false),
        }),
        [],
    )

    // Discord loads its button when it draws the first one
    const [, setLoaded] = useState(parts.Button !== undefined)
    useLayoutEffect(() => parts.whenButtonLoads(() => setLoaded(true)), [])

    const layout = settings?.layout
    if (!layout || !parts.Button || (isTyping && settings.hidesAdded))
        return null

    const order = [...layout.left, ...layout.right]
    const buttons = getAddedButtons(settings, {
        actions,
        textBox: actions.chatInputRef,
    }).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    if (!buttons.length) return null

    const gap =
        settings.sizes.buttonGap ??
        Tokens.default.modules?.mobile?.CHAT_INPUT_ACTION_BUTTON_GAP ??
        DefaultGap

    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap }}>
            {buttons.map(({ id, element }) => (
                <View key={id}>{element}</View>
            ))}
        </View>
    )
}
