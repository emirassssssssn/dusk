/**
 * The colors of Discord with plain names, by what they are for.
 *
 * Discord has hundreds of colors. These are the ones that change the most of what somebody sees,
 * and the page "Colors" still has all of them. A version of Discord that doesn't have one leaves it out.
 */

export interface ColorEntry {
    label: string
    /** The name that Discord's code uses. */
    name: string
}

export interface ColorGroup {
    title: string
    about: string
    colors: readonly ColorEntry[]
}

const entries = (...pairs: [label: string, name: string][]): ColorEntry[] =>
    pairs.map(([label, name]) => ({ label, name }))

export const ColorGroups: readonly ColorGroup[] = [
    {
        title: 'Backgrounds',
        about: 'What lies behind everything else.',
        colors: entries(
            ['Main background', 'BACKGROUND_BASE_LOWER'],
            ['Server bar', 'BACKGROUND_BASE_LOWEST'],
            ['Raised areas', 'BACKGROUND_BASE_LOW'],
            ['Cards', 'CARD_BACKGROUND_DEFAULT'],
            ['Menus', 'BACKGROUND_SURFACE_HIGH'],
            ['Highest layer', 'BACKGROUND_SURFACE_HIGHEST'],
            ['Sheets from below', 'MOBILE_ACTIONSHEET_BACKGROUND'],
            ['Windows', 'MODAL_BACKGROUND'],
            ['Tab bar', 'TAB_BAR_BACKGROUND'],
            ['Rows of settings', 'TABLEROW_BACKGROUND_DEFAULT'],
            ['Toasts', 'MOBILE_TOAST_BACKGROUND_DEFAULT'],
            ['Shade behind windows', 'BACKGROUND_SCRIM'],
        ),
    },
    {
        title: 'Text',
        about: 'Letters of every kind.',
        colors: entries(
            ['Normal text', 'TEXT_DEFAULT'],
            ['Headings', 'TEXT_STRONG'],
            ['Quiet text', 'TEXT_SUBTLE'],
            ['Faint text', 'TEXT_MUTED'],
            ['Accent text', 'TEXT_BRAND'],
            ['Links', 'TEXT_LINK'],
            ['Code', 'TEXT_CODE'],
            ['Channel names', 'REDESIGN_CHANNEL_NAME_TEXT'],
            ['Tabs', 'TAB_LABEL_TEXT_DEFAULT'],
            ['Chosen tab', 'TAB_LABEL_TEXT_FOCUSED'],
        ),
    },
    {
        title: 'Buttons',
        about: 'Buttons, switches, and other things to tap.',
        colors: entries(
            ['Main buttons', 'CONTROL_PRIMARY_BACKGROUND_DEFAULT'],
            ['Pressed', 'CONTROL_PRIMARY_BACKGROUND_ACTIVE'],
            ['Text on them', 'CONTROL_PRIMARY_TEXT_DEFAULT'],
            ['Other buttons', 'CONTROL_SECONDARY_BACKGROUND_DEFAULT'],
            ['Text on others', 'CONTROL_SECONDARY_TEXT_DEFAULT'],
            ['Red buttons', 'CONTROL_CRITICAL_PRIMARY_BACKGROUND_DEFAULT'],
            ['Green buttons', 'CONTROL_CONNECTED_BACKGROUND_DEFAULT'],
            ['Switch, on', 'SWITCH_BACKGROUND_SELECTED_DEFAULT'],
            ['Switch, off', 'SWITCH_BACKGROUND_DEFAULT'],
            ['Checked box', 'CHECKBOX_BACKGROUND_SELECTED_DEFAULT'],
            ['Progress bars', 'PROGRESSBAR_INDICATOR_BACKGROUND'],
            ['Send button', 'CHAT_INPUT_SEND_BUTTON_ACTIVE_BACKGROUND'],
        ),
    },
    {
        title: 'Messages',
        about: 'A chat, and what is around its messages.',
        colors: entries(
            ['Chat background', 'CHANNEL_BACKGROUND_DEFAULT'],
            ['Message field', 'MOBILE_CHATINPUT_BACKGROUND_DEFAULT'],
            ['Mention, text', 'MENTION_FOREGROUND'],
            ['Mention, behind', 'MENTION_BACKGROUND'],
            ['Messages for you', 'MESSAGE_MENTIONED_BACKGROUND_DEFAULT'],
            ['Marked messages', 'MESSAGE_HIGHLIGHT_BACKGROUND_DEFAULT'],
            ['Embeds', 'MOBILE_EMBED_BACKGROUND_DEFAULT'],
            ['Code blocks', 'BACKGROUND_CODE'],
            ['Spoilers', 'SPOILER_HIDDEN_BACKGROUND'],
            ['Reactions', 'REACTION_BACKGROUND_DEFAULT'],
            ['Your reactions', 'REACTION_BACKGROUND_REACTED_DEFAULT'],
            ['New messages', 'MOBILE_CHAT_NEW_MESSAGE_TEXT'],
        ),
    },
    {
        title: 'Status',
        about: 'Who is there, and what went well or wrong.',
        colors: entries(
            ['Online', 'ICON_STATUS_ONLINE'],
            ['Idle', 'ICON_STATUS_IDLE'],
            ['Do not disturb', 'ICON_STATUS_DND'],
            ['Offline', 'ICON_STATUS_OFFLINE'],
            ['Unread badge', 'BADGE_NOTIFICATION_BACKGROUND'],
            ['Good news', 'TEXT_FEEDBACK_POSITIVE'],
            ['Warnings', 'TEXT_FEEDBACK_WARNING'],
            ['Mistakes', 'TEXT_FEEDBACK_CRITICAL'],
            ['In a call', 'ICON_VOICE_CONNECTED'],
            ['Speaking', 'ICON_VOICE_SPEAKING'],
            ['Muted', 'ICON_VOICE_MUTED'],
        ),
    },
    {
        title: 'Lines',
        about: 'Borders and lines between parts.',
        colors: entries(
            ['Soft lines', 'BORDER_SUBTLE'],
            ['Normal lines', 'BORDER_NORMAL'],
            ['Strong lines', 'BORDER_STRONG'],
            ['Around cards', 'CARD_BORDER_DEFAULT'],
            ['Around fields', 'INPUT_BORDER_DEFAULT'],
            ['Field in use', 'INPUT_BORDER_ACTIVE'],
        ),
    },
    {
        title: 'Icon colors',
        about: 'The small pictures on buttons and in lists.',
        colors: entries(
            ['Buttons', 'INTERACTIVE_ICON_DEFAULT'],
            ['In use', 'INTERACTIVE_ICON_ACTIVE'],
            ['Normal icons', 'ICON_DEFAULT'],
            ['Strong icons', 'ICON_STRONG'],
            ['Quiet icons', 'ICON_SUBTLE'],
            ['Faint icons', 'ICON_MUTED'],
            ['Top bar', 'MOBILE_HEADER_ICON_DEFAULT'],
            ['Rows of settings', 'TABLEROW_ICON_COLOR_DEFAULT'],
            ['Channels', 'CHANNEL_ICON'],
            ['Server bar', 'MOBILE_GUILDBAR_ICON_DEFAULT'],
        ),
    },
    {
        title: 'Fields',
        about: 'Where you type.',
        colors: entries(
            ['Text fields', 'INPUT_BACKGROUND_DEFAULT'],
            ['Typed text', 'INPUT_TEXT_DEFAULT'],
            ['Hint in a field', 'INPUT_PLACEHOLDER_TEXT_DEFAULT'],
            ['Chosen row', 'MOBILE_CHANNEL_ITEM_BACKGROUND_SELECTED'],
            ['Pressed row', 'TABLEROW_BACKGROUND_PRESSED'],
            ['Hover and press', 'INTERACTIVE_BACKGROUND_ACTIVE'],
        ),
    },
]

export const ColorGroupNames: readonly string[] = ColorGroups.map(
    ({ title }) => title,
)
