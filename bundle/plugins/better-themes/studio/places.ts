import { matches } from '../language/match'

/**
 * The places of the app, and the things that are everywhere in it.
 *
 * Each has the colors that Discord made for it, and the files of Discord that draw it. A name with a `*` stands for
 * every color that starts like it, so a new version of Discord with more of them shows them too. The files are in
 * Discord 352 and 360 under the same names.
 */

/** One color with its plain name, or a `*` name for a family of colors. */
export type ColorRef = string | readonly [label: string, name: string]

export interface PlaceGroup {
    title: string
    about?: string
    colors: readonly ColorRef[]
}

export interface Place {
    title: string
    about: string
    icon: string
    groups: readonly PlaceGroup[]
    /** The files of Discord that belong to it, where `*` stands for any text. */
    files: readonly string[]
}

export interface PlaceColor {
    label: string
    name: string
}

/** Words of Discord's names for colors, as somebody would say them. Nothing leaves a word out. */
const Words: Readonly<Record<string, string>> = {
    BG: 'background',
    DEFAULT: '',
    ACTIVE: 'pressed',
    HOVER: 'touched',
    SELECTED: 'chosen',
    FOCUSED: 'chosen',
    REACTED: 'own',
    TINT: '',
    COLOR: '',
    DND: 'do not disturb',
    BLUR: 'blur',
    FALLBACK: '',
}

/** `Thumb background chosen` for `SWITCH_THUMB_BACKGROUND_SELECTED_DEFAULT` in the family `SWITCH_`. */
export function describeColor(name: string, family = ''): string {
    const words = name
        .slice(name.startsWith(family) ? family.length : 0)
        .split('_')
        .map(word => Words[word] ?? word.toLowerCase())
        .filter(Boolean)
    // A family has one color without any more words, which is the usual one
    const text = words.join(' ') || 'normal'
    return text[0]!.toUpperCase() + text.slice(1)
}

/**
 * The colors of a group that this Discord has.
 *
 * @param known The names of all colors of Discord.
 */
export function getGroupColors(
    { colors }: PlaceGroup,
    known: readonly string[],
): PlaceColor[] {
    /** The label of each color, and whether somebody wrote it for this color. */
    const found = new Map<string, [label: string, isOwn: boolean]>()
    for (const color of colors) {
        const [label, name] =
            typeof color === 'string' ? [undefined, color] : color
        if (!name.endsWith('*')) {
            if (known.includes(name) && !found.has(name))
                found.set(name, [label ?? describeColor(name), !!label])
            continue
        }
        const family = name.slice(0, -1)
        for (const other of known)
            if (other.startsWith(family) && !found.has(other))
                found.set(other, [describeColor(other, family), false])
    }

    // Two families can end the same way, such as the text and the icon of a status. Their whole names differ
    const labels = [...found.values()].map(([label]) => label)
    const twice = new Set(
        labels.filter((label, i) => labels.indexOf(label) !== i),
    )
    for (const [name, [label, isOwn]] of found)
        if (!isOwn && twice.has(label))
            found.set(name, [describeColor(name), false])

    // Names that only differ in a word that nobody says get a number
    const seen = new Map<string, number>()
    return [...found].map(([name, [label]]) => {
        const number = (seen.get(label) ?? 0) + 1
        seen.set(label, number)
        return { label: number > 1 ? `${label} ${number}` : label, name }
    })
}

/** The colors of each place for one list of names, as the Studio asks for them after every change of a theme. */
const placeColors = new WeakMap<
    readonly string[],
    Map<Place, readonly PlaceColor[]>
>()

/** All colors of a place, without the ones that are in it twice. */
export function getPlaceColors(
    place: Place,
    known: readonly string[],
): readonly PlaceColor[] {
    let places = placeColors.get(known)
    if (!places) placeColors.set(known, (places = new Map()))
    let colors = places.get(place)
    if (!colors) {
        colors = [
            ...new Map(
                place.groups
                    .flatMap(group => getGroupColors(group, known))
                    .map(color => [color.name, color]),
            ).values(),
        ]
        places.set(place, colors)
    }
    return colors
}

export const isFileOfPlace = ({ files }: Place, path: string) =>
    files.some(pattern => matches(pattern, path))

const place = (
    title: string,
    icon: string,
    about: string,
    files: string[],
    ...groups: PlaceGroup[]
): Place => ({ title, about, icon, groups, files })

const group = (title: string, ...colors: ColorRef[]): PlaceGroup => ({
    title,
    colors,
})

/** Where somebody is in the app. */
export const AppPlaces: readonly Place[] = [
    place(
        'Server list',
        'ServerIcon',
        'The bar with your servers and folders.',
        ['modules/guilds_bar/*', 'modules/home_drawer/*'],
        group(
            'Colors',
            ['Bar', 'BACKGROUND_BASE_LOWEST'],
            [
                'Servers without a picture',
                'MOBILE_GUILDBAR_ICON_BACKGROUND_DEFAULT',
            ],
            ['Their letters', 'MOBILE_GUILDBAR_ICON_DEFAULT'],
            ['Folders', 'GUILD_FOLDER_BACKGROUND'],
            ['Number badges', 'BADGE_NOTIFICATION_BACKGROUND'],
            ['Numbers in them', 'BADGE_NOTIFICATION_TEXT'],
        ),
    ),
    place(
        'Channel list',
        'ChannelListIcon',
        'The channels of a server, with its name above them.',
        [
            'modules/channel_list_v2/*',
            'modules/guild_sidebar/*',
            'modules/main_tabs_v2/native/shared_components/guild_channels/*',
            'modules/main_tabs_v2/native/tabs/guilds/*',
            'modules/favorites/*',
        ],
        group(
            'Colors',
            ['Background', 'BACKGROUND_BASE_LOWER'],
            ['Channel names', 'REDESIGN_CHANNEL_NAME_TEXT'],
            ['Muted channels', 'REDESIGN_CHANNEL_NAME_MUTED_TEXT'],
            ['Read channels', 'CHANNELS_DEFAULT'],
            ['Channel icons', 'CHANNEL_ICON'],
            ['Chosen channel', 'MOBILE_CHANNEL_ITEM_BACKGROUND_SELECTED'],
            ['Text of "new messages"', 'MOBILE_UNREADBAR_TEXT_DEFAULT'],
            ['Lines to threads', 'THREAD_CHANNEL_SPINE'],
            ['Lines to replies', 'SPINE_DEFAULT'],
        ),
        group('People in voice channels', 'VOICE_CHANNEL_USER_LIMIT_*'),
    ),
    place(
        'Direct messages',
        'FriendsIcon',
        'The list of your chats with people and groups.',
        [
            'modules/main_tabs_v2/native/tabs/messages/*',
            'modules/main_tabs_v2/native/message_requests/*',
            'modules/main_tabs_v2/native/friends/*',
            'modules/message_request/*',
            'modules/group_dm/*',
            'modules/conversations/*',
        ],
        group(
            'Colors',
            ['Background', 'BACKGROUND_BASE_LOWER'],
            ['Names', 'MESSAGES_ITEM_CHANNEL_TEXT_DEFAULT'],
            ['Quiet text', 'TEXT_MUTED'],
            ['Status bubble', 'CUSTOM_STATUS_BUBBLE_BG'],
            ['Search bar', 'MOBILE_SEARCHBAR_GRADIENT_BACKGROUND'],
        ),
    ),
    place(
        'Bottom bar',
        'MobilePhoneIcon',
        'The tabs at the bottom of the app, and the bar of the phone below them.',
        [
            'components_native/common/TabBar.tsx',
            'modules/main_tabs_v2/native/MainTabs.tsx',
            'modules/main_tabs_v2/native/MainNavigator.tsx',
            'modules/main_tabs_v2/native/tabs/you/YouScreenNavIcon.tsx',
        ],
        group(
            'Colors',
            ['Bar', 'TAB_BAR_BACKGROUND'],
            ['Labels', 'TAB_LABEL_TEXT_DEFAULT'],
            ['Chosen label', 'TAB_LABEL_TEXT_FOCUSED'],
            ['Icons', 'INTERACTIVE_ICON_DEFAULT'],
            ['Chosen icon', 'INTERACTIVE_ICON_ACTIVE'],
        ),
        group('Floating bar', 'MOBILE_FLOATINGBAR_*'),
        group("The phone's own bar", 'ANDROID_NAVIGATION_*'),
    ),
    place(
        'Top bars',
        'ScreenIcon',
        'The bar at the top of a page, with its title and buttons.',
        [
            'modules/main_tabs_v2/native/channel/header/*',
            'modules/main_tabs_v2/native/shared_components/navigator/*',
            'modules/main_tabs_v2/native/shared_components/SearchBarNav.tsx',
            'modules/main_tabs_v2/native/panels/*',
            'design/components/Navigator/*',
        ],
        group(
            'Colors',
            ['Titles', 'MOBILE_TEXT_HEADING_PRIMARY'],
            ['Icons', 'MOBILE_HEADER_ICON_DEFAULT'],
            ['Back arrow', 'NAVIGATOR_HEADER_TINT'],
            ['Line below it', 'MOBILE_HEADER_BORDER'],
            ['Line below a chat', 'STANDALONE_CHANNEL_HEADER_BORDER'],
        ),
    ),
    place(
        'Chats',
        'ChatIcon',
        'Messages, and everything inside of them.',
        [
            'modules/chat/*',
            'modules/messages/*',
            'components_native/chat/*',
            'modules/main_tabs_v2/native/channel/*',
            'modules/reactions/*',
            'modules/polls/*',
            'modules/threads/*',
            'modules/markup/*',
            'modules/forwarding/*',
            'modules/custom_typing_indicator/*',
            'modules/double_tap_to_react/*',
        ],
        group(
            'Messages',
            ['Background', 'CHANNEL_BACKGROUND_DEFAULT'],
            [
                'Background of a chat on its own',
                'STANDALONE_CHANNEL_CONTENT_BACKGROUND',
            ],
            ['Text', 'TEXT_DEFAULT'],
            ['Links', 'TEXT_LINK'],
            ['Lines', 'CHAT_BORDER'],
            ['Banner at the top', 'CHAT_BANNER_BG'],
            [
                'Somebody is typing',
                'MOBILE_TYPING_INDICATOR_BACKGROUND_DEFAULT',
            ],
            ['Searched words', 'KEYWORD_HIGHLIGHT_BACKGROUND'],
        ),
        group(
            'Mentions and marked messages',
            ['Mention', 'MENTION_BACKGROUND'],
            ['Text of a mention', 'MENTION_FOREGROUND'],
            'MESSAGE_*',
            'MOBILE_CHAT_NEW_MESSAGE_*',
        ),
        group(
            'Code and spoilers',
            ['Code', 'TEXT_CODE'],
            ['Behind code', 'BACKGROUND_CODE'],
            'SPOILER_*',
        ),
        group(
            'Embeds and threads',
            'EMBED_*',
            ['Embeds on a phone', 'MOBILE_EMBED_BACKGROUND_DEFAULT'],
            ['Thread previews', 'MOBILE_THREAD_EMBED_BACKGROUND'],
            ['Quiet text of app messages', 'APP_MESSAGE_EMBED_SECONDARY_TEXT'],
        ),
        group('Reactions', 'REACTION_*'),
        group('Polls', 'POLLS_*'),
    ),
    place(
        'Message box',
        'PencilIcon',
        'Where you write, with its buttons.',
        [
            'modules/chat_input/*',
            'modules/channel_text_area/*',
            'modules/application_commands/*',
            'modules/autocompleter/*',
            'modules/voice_messages/*',
            'modules/scheduled_messages/*',
        ],
        group(
            'Box',
            'CHAT_INPUT_*',
            'MOBILE_CHATINPUT_*',
            ['Box in the new design', 'REDESIGN_CHAT_INPUT_BACKGROUND'],
            ['Box in the old design', 'CHANNELTEXTAREA_BACKGROUND'],
            ['Box when sharing', 'SHARE_CHAT_INPUT_BACKGROUND'],
        ),
        group('Commands', 'MOBILE_COMMAND_*'),
        group('Buttons that float above it', 'MOBILE_FLOATING_ACCESSORY_*'),
        group('Voice messages', 'MOBILE_VOICE_MESSAGE_*'),
    ),
    place(
        'Emoji, GIFs, stickers',
        'EmojiIcon',
        'The panel that opens in place of the keyboard.',
        [
            'modules/emoji_picker/*',
            'modules/gif_picker/*',
            'modules/stickers/*',
            'modules/expression_picker/*',
            'modules/media_keyboard/*',
            'modules/keyboard/*',
            'modules/soundboard/*',
        ],
        group(
            'Colors',
            ['Panel', 'MOBILE_EXPRESSION_PICKER_BACKGROUND_DEFAULT'],
            ['Keyboard panel', 'MOBILE_KEYBOARD_PANEL_BACKGROUND'],
            ['Gap above the keyboard', 'MOBILE_KEYBOARD_GAP_BACKGROUND'],
            ['Emoji buttons', 'MOBILE_EMOJI_BUTTON_BACKGROUND'],
        ),
    ),
    place(
        'Members and details',
        'GroupIcon',
        'The list of members, and the page about a channel.',
        [
            'modules/main_tabs_v2/native/sidebar/*',
            'modules/main_tabs_v2/native/shared_components/user_list/*',
            'components_native/MemberRolesList.tsx',
            'components_native/common/RolePill.tsx',
            'components_native/common/UserSummaryItem.tsx',
        ],
        group(
            'Colors',
            ['Background', 'BACKGROUND_BASE_LOW'],
            ['Names', 'TEXT_DEFAULT'],
            ['Quiet text', 'TEXT_MUTED'],
        ),
        group('Who is online', 'TEXT_STATUS_*', 'ICON_STATUS_*'),
    ),
    place(
        'Profiles',
        'UserCircleIcon',
        'The page of a person, and the one of a server.',
        [
            'modules/user_profile/*',
            'modules/guild_profile/*',
            'modules/badges/*',
            'modules/custom_status/*',
            'modules/activities/*',
            'modules/game_profile/*',
            'modules/profile_customization/*',
            'modules/display_name_styles/*',
        ],
        group(
            'Colors',
            'USER_PROFILE_*',
            ['Status bubble', 'CUSTOM_STATUS_BUBBLE_BG'],
            ['Banner of a server', 'GUILD_PROFILE_BANNER_BACKGROUND_DEFAULT'],
            ['Bar of an activity', 'ACTIVITY_TIMEBAR_PROGRESS_BACKGROUND'],
            ['Badge on an activity', 'REDESIGN_ACTIVITY_CARD_BADGE_ICON'],
        ),
        group('Profiles with their own colors', 'PROFILE_GRADIENT_*'),
        group('Reviews of games', 'STEAM_REVIEW_*'),
    ),
    place(
        'Settings',
        'SettingsIcon',
        'Your settings, and those of servers and channels.',
        [
            'modules/user_settings/*',
            'modules/settings/*',
            'modules/main_tabs_v2/native/tabs/settings/*',
            'modules/guild_settings/*',
            'components_native/channel_settings/*',
            'modules/notification_settings/*',
            'modules/connections/*',
        ],
        group(
            'Colors',
            ['Background', 'BACKGROUND_BASE_LOW'],
            ['Rows', 'TABLEROW_BACKGROUND_DEFAULT'],
            ['Pressed row', 'TABLEROW_BACKGROUND_PRESSED'],
            ['Icons of rows', 'TABLEROW_ICON_COLOR_DEFAULT'],
            ['Titles of groups', 'TEXT_SUBTLE'],
        ),
    ),
    place(
        'You and notifications',
        'BellIcon',
        'Your own page, and the list of what you missed.',
        [
            'modules/main_tabs_v2/native/tabs/you/*',
            'modules/notification_center/*',
            'modules/notifications/*',
            'modules/icymi/*',
            'modules/multi_account/*',
        ],
        group(
            'Colors',
            ['Background', 'BACKGROUND_BASE_LOWER'],
            ['Cards', 'CARD_BACKGROUND_DEFAULT'],
            ['Number badges', 'BADGE_NOTIFICATION_BACKGROUND'],
        ),
    ),
    place(
        'Search',
        'MagnifyingGlassIcon',
        'The search of a server or a chat, and its results.',
        ['modules/search/*', 'modules/main_tabs_v2/native/sidebar/details/*'],
        group(
            'Colors',
            ['Search bar', 'MOBILE_SEARCHBAR_GRADIENT_BACKGROUND'],
            ['Field', 'INPUT_BACKGROUND_DEFAULT'],
            ['Found words', 'KEYWORD_HIGHLIGHT_BACKGROUND'],
        ),
    ),
    place(
        'Voice and video',
        'VoiceNormalIcon',
        'Calls, voice channels, and stages.',
        [
            'modules/voice_panel/*',
            'modules/video_calls/*',
            'modules/voice_calls/*',
            'modules/stage_channels/*',
            'modules/rtc/*',
            'components_native/calls/*',
            'modules/go_live/*',
            'modules/voice_channel_effects/*',
        ],
        group(
            'Colors',
            'MOBILE_VOICE_PANEL_*',
            'VOICE_VIDEO_*',
            ['Somebody speaks', 'STATUS_SPEAKING'],
            ['Muted, behind', 'BACKGROUND_VOICE_MUTED'],
            ['Muted, border', 'BORDER_VOICE_MUTED'],
            ['Pill of a stage', 'STAGE_CARD_PILL_BG'],
        ),
        group('Icons and text', 'ICON_VOICE_*', 'TEXT_VOICE_*'),
    ),
    place(
        'Sheets and menus',
        'MenuIcon',
        'What comes up from the bottom, and the menus of a long press.',
        [
            'design/components/Sheet/*',
            'design/components/ContextMenu/*',
            'modules/action_sheet/*',
            'modules/guild_action_sheet/*',
            'components_native/DatePickerActionSheet.tsx',
        ],
        group(
            'Colors',
            'MOBILE_ACTIONSHEET_*',
            ['Menus', 'BACKGROUND_SURFACE_HIGHEST'],
            ['Shade behind a menu', 'CONTEXT_MENU_BACKDROP_BACKGROUND'],
            [
                'Pill of server notifications',
                'GUILD_NOTIFICATIONS_BOTTOM_SHEET_PILL_BACKGROUND',
            ],
        ),
    ),
    place(
        'Windows and alerts',
        'WindowLaunchIcon',
        'Pages that open over the app, and questions in the middle of the screen.',
        [
            'design/components/Modal/*',
            'modules/main_tabs_v2/native/modal/*',
            'components_native/common/Alerts.tsx',
        ],
        group(
            'Colors',
            'MODAL_*',
            ['Alerts', 'MOBILE_ALERT_BACKGROUND_DEFAULT'],
            ['Pages over the app', 'BACKGROUND_BASE_LOW'],
            'BACKGROUND_SCRIM*',
            ['Shade that hides everything', 'MOBILE_BACKGROUND_SCRIM_OPAQUE'],
        ),
    ),
    place(
        'Notices',
        'CircleInformationIcon',
        'Toasts, notifications inside the app, and hints.',
        [
            'modules/in_app_notifications/*',
            'modules/main_tabs_v2/native/ConnectionBanner.tsx',
            'design/components/Tooltip/*',
        ],
        group(
            'Colors',
            ['Toasts', 'MOBILE_TOAST_BACKGROUND_DEFAULT'],
            'TOAST_*',
            ['Good news', 'NOTICE_BACKGROUND_POSITIVE'],
            'MOBILE_COACHMARK_*',
        ),
        group('Borders of notes', 'INLINENOTICE_*'),
    ),
    place(
        'Pictures and videos',
        'ImageIcon',
        'A picture or a video on the whole screen.',
        [
            'modules/media_viewer/*',
            'modules/media/*',
            'modules/media_playback/*',
        ],
        group(
            'Colors',
            ['Behind a picture', 'BACKGROUND_SCRIM_LIGHTBOX'],
            ['Shade behind it', 'OVERLAY_BACKDROP_LIGHTBOX'],
            'ICON_OVERLAY_*',
            'TEXT_OVERLAY_*',
        ),
    ),
    place(
        'Forums and events',
        'ForumIcon',
        'Forum channels, events, and the pages of a community.',
        [
            'modules/forums/*',
            'modules/guild_scheduled_events/*',
            'modules/guild_onboarding/*',
            'modules/guild_onboarding_home/*',
            'modules/guild_home/*',
            'modules/directory_channels/*',
            'modules/hub/*',
        ],
        group(
            'Colors',
            ['Background', 'BACKGROUND_BASE_LOWER'],
            ['Cards', 'CARD_BACKGROUND_DEFAULT'],
            ['Border of cards', 'CARD_BORDER_DEFAULT'],
        ),
    ),
    place(
        'Apps and shop',
        'AppsIcon',
        'Apps, Nitro, quests, and the shop.',
        [
            'modules/app_launcher/*',
            'modules/premium/*',
            'modules/quests/*',
            'modules/collectibles/*',
            'modules/checkout/*',
            'modules/virtual_currency/*',
            'modules/conjure/*',
            'modules/launchpad/*',
            'modules/orbs_arcade/*',
            'modules/slayer_storefront/*',
            'modules/wishlists/*',
            'modules/guild_role_subscriptions/*',
            'modules/guild_boosting/*',
        ],
        group(
            'Colors',
            'BACKGROUND_APP_LAUNCHER_*',
            ['Text of Nitro', 'PREMIUM_NITRO_PINK_TEXT'],
            'REDESIGN_BUTTON_PREMIUM_*',
            'BACKGROUND_TILE_GRADIENT_*',
            'CONTENT_INVENTORY_*',
        ),
        group(
            'Badges of Nitro and of rare things',
            'BADGE_PREMIUM_*',
            'BADGE_COMMON_*',
            'BADGE_RARE_*',
            'BADGE_EPIC_*',
            'BADGE_MYTHIC_*',
        ),
        group('Colorful gradients', 'EXPRESSIVE_GRADIENT_*'),
        group('Offers', 'HEXAGON_CAMPAIGN_*'),
    ),
    place(
        'Servers',
        'HomeIcon',
        'The pages of a server: invites, roles, members, and making a new one.',
        [
            'modules/guild_*',
            'modules/guild/*',
            'modules/create_guild/*',
            'modules/instant_invite/*',
            'modules/accept_invite/*',
            'modules/roles/*',
            'modules/channel_permissions/*',
            'components_native/CreateChannelModal.tsx',
        ],
        group(
            'Colors',
            ['Background', 'BACKGROUND_BASE_LOW'],
            ['Rows', 'TABLEROW_BACKGROUND_DEFAULT'],
            ['Folders', 'GUILD_FOLDER_BACKGROUND'],
            ['Banner', 'GUILD_PROFILE_BANNER_BACKGROUND_DEFAULT'],
        ),
    ),
    place(
        'Safety and family',
        'ShieldIcon',
        'Reports, the family center, checks of your age, and warnings.',
        [
            'modules/parent_tools/*',
            'modules/safety_*',
            'modules/in_app_reports/*',
            'modules/self_mod/*',
            'modules/verification/*',
            'modules/age_*',
            'modules/checkpoint/*',
            'modules/oauth2/*',
        ],
        group(
            'Colors',
            ['Background', 'BACKGROUND_BASE_LOW'],
            ['Cards', 'CARD_BACKGROUND_DEFAULT'],
            ['Warnings, behind', 'BACKGROUND_FEEDBACK_WARNING'],
            ['Warnings, text', 'TEXT_FEEDBACK_WARNING'],
            ['Hidden until you look', 'THEME_LOCKED_BLUR_FALLBACK'],
        ),
    ),
    place(
        'Signing in',
        'KeyIcon',
        'The pages before you are in: sign in, sign up, and the first steps.',
        [
            'modules/auth/*',
            'modules/nuf/*',
            'modules/mfa/*',
            'modules/age_gate/*',
            'modules/captcha/*',
            'modules/webauthn/*',
        ],
        group(
            'Colors',
            ['Background', 'BACKGROUND_BASE_LOW'],
            ['Fields', 'INPUT_BACKGROUND_DEFAULT'],
            ['Main button', 'CONTROL_PRIMARY_BACKGROUND_DEFAULT'],
        ),
    ),
]

/** What is the same wherever it is. */
export const Controls: readonly Place[] = [
    place(
        'Buttons',
        'CircleCheckIcon',
        'Every kind of button.',
        [
            'design/components/Button/*',
            'design/components/ButtonGroup/*',
            'design/void/ShinyButton/*',
        ],
        group('Main button', 'CONTROL_PRIMARY_*', 'CONTROL_BRAND_FOREGROUND*'),
        group('Second button', 'CONTROL_SECONDARY_*'),
        group('Quiet button', 'REDESIGN_BUTTON_TERTIARY_*'),
        group('Button for something dangerous', 'CONTROL_CRITICAL_PRIMARY_*'),
        group(
            'Second button for something dangerous',
            'CONTROL_CRITICAL_SECONDARY_*',
        ),
        group('Colorful button', 'CONTROL_EXPRESSIVE_*'),
        group('Button over a picture', 'CONTROL_OVERLAY_PRIMARY_*'),
        group('Second button over a picture', 'CONTROL_OVERLAY_SECONDARY_*'),
        group('Button with only an icon', 'CONTROL_ICON_ONLY_*'),
        group('Buttons next to each other', 'CONTROL_CONNECTED_*'),
        group(
            'Others',
            'BUTTON_*',
            'MOBILE_LEGACY_BUTTON_*',
            ['Wave of a tap', 'MOBILE_ANDROID_BUTTON_BACKGROUND_RIPPLE'],
            [
                'Pressed picture button',
                'REDESIGN_IMAGE_BUTTON_PRESSED_BACKGROUND',
            ],
        ),
    ),
    place(
        'Buttons that stay on',
        'CheckmarkLargeIcon',
        'Buttons that are on or off, such as the microphone in a call.',
        ['design/components/Button/*', 'modules/voice_panel/*'],
        group(
            'Background and border',
            'TOGGLEBUTTON_BACKGROUND_*',
            'TOGGLEBUTTON_BORDER_*',
        ),
        group('Icon', 'TOGGLEBUTTON_ICON_*'),
        group('For something dangerous', 'TOGGLEBUTTON_CRITICAL_*'),
    ),
    place(
        'Switches and checkmarks',
        'SettingsIcon',
        'What turns a setting on and off.',
        [
            'design/components/Forms/*',
            'design/components/Checkbox/*',
            'design/void/Form/native/FormSwitch*',
            'design/void/Form/native/FormCheckbox*',
            'design/void/Form/native/FormRadio*',
            'design/void/RadioGroup/*',
        ],
        group('Switch', 'SWITCH_*'),
        group('Checkmark', 'CHECKBOX_*'),
        group(
            'Choice of one',
            ['Border', 'RADIO_BORDER_DEFAULT'],
            ['Chosen', 'REDESIGN_INPUT_CONTROL_SELECTED'],
            ['Pressed', 'REDESIGN_INPUT_CONTROL_ACTIVE_BG'],
        ),
    ),
    place(
        'Fields',
        'TextIcon',
        'Where you type something in.',
        [
            'design/components/TextInput/*',
            'design/components/Input/*',
            'design/void/TextInput/*',
            'design/void/Form/native/FormInput*',
            'design/void/Form/native/FreeForm*',
        ],
        group('Colors', 'INPUT_*', ['Border while typing', 'BORDER_FOCUS']),
    ),
    place(
        'Cards',
        'GridSquareIcon',
        'Boxes that hold something together.',
        ['design/components/Card/*', 'design/void/CardSection/*'],
        group('Colors', 'CARD_*', ['Raised areas', 'BG_SURFACE_RAISED']),
    ),
    place(
        'Rows',
        'ListViewIcon',
        'The rows of settings and lists.',
        [
            'design/components/TableRow/*',
            'design/components/RowGroup/*',
            'design/void/Form/native/FormRow*',
            'design/void/Form/native/FormSection*',
            'design/void/Form/native/FormDivider*',
        ],
        group('Colors', 'TABLEROW_*'),
        group(
            'What you can tap',
            'INTERACTIVE_BACKGROUND_*',
            'INTERACTIVE_ACCENT_*',
        ),
    ),
    place(
        'Tabs, sliders, bars',
        'ArrowsUpDownIcon',
        'Tabs at the top of a page, sliders, and bars that fill up.',
        [
            'design/components/Tabs/*',
            'design/components/SegmentedControl/*',
            'design/components/Slider/*',
            'components_native/common/VolumeSlider.tsx',
        ],
        group('Tabs', 'MOBILE_SEGMENTED_CONTROL_*'),
        group(
            'Sliders and bars',
            ['Track of a slider', 'SLIDER_TRACK_BACKGROUND'],
            'PROGRESSBAR_*',
            ['Pill that fills up', 'GRADIENT_PROGRESS_PILL_BACKGROUND'],
        ),
        group('Calendar', 'DATEPICKER_*'),
    ),
    place(
        'Badges',
        'TagIcon',
        'Small labels with a number or a word.',
        [
            'design/components/Badge/*',
            'design/void/Badge/*',
            'design/void/Badges/*',
            'design/void/*Tag/*',
        ],
        group('Number of new things', 'BADGE_NOTIFICATION_*'),
        group('Main badge', 'BADGE_PRIMARY_*'),
        group('Second badge', 'BADGE_SECONDARY_*'),
        group('Important', 'BADGE_CRITICAL_*'),
        group('Good', 'BADGE_SUCCESS_*'),
        group('Careful', 'BADGE_WARNING_*'),
        group('On a color', 'BADGE_INVERTED_*'),
        group('Colorful', 'BADGE_EXPRESSIVE_*'),
    ),
    place(
        'People and status',
        'UserIcon',
        'Pictures of people, and the dot that says whether they are online.',
        [
            'design/void/Avatar/*',
            'design/void/Status/*',
            'modules/avatar/*',
            'design/components/Pile/*',
        ],
        group('Status', 'STATUS_*'),
        group('Status as an icon', 'ICON_STATUS_*'),
        group('Status as text', 'TEXT_STATUS_*'),
    ),
    place(
        'Good, careful, bad',
        'WarningIcon',
        'The colors that say how something went.',
        ['design/void/EmptyState/*', 'design/void/RefreshEmptyState/*'],
        group('Behind', 'BACKGROUND_FEEDBACK_*'),
        group('Text', 'TEXT_FEEDBACK_*'),
        group('Icons', 'ICON_FEEDBACK_*'),
        group('Borders', 'BORDER_FEEDBACK_*'),
    ),
    place(
        'Text, icons, lines',
        'LettersIcon',
        'What everything else is made of.',
        [
            'design/void/LegacyText/*',
            'design/void/Form/native/FormText*',
            'design/void/Form/native/FormIcon*',
        ],
        group(
            'Text',
            ['Normal', 'TEXT_DEFAULT'],
            ['Strong', 'TEXT_STRONG'],
            ['Quiet', 'TEXT_SUBTLE'],
            ['Faint', 'TEXT_MUTED'],
            ['Accent', 'TEXT_BRAND'],
            ['Links', 'TEXT_LINK'],
            'INTERACTIVE_TEXT_*',
        ),
        group(
            'Icons',
            ['Normal', 'ICON_DEFAULT'],
            ['Strong', 'ICON_STRONG'],
            ['Quiet', 'ICON_SUBTLE'],
            ['Faint', 'ICON_MUTED'],
            ['Accent', 'ICON_BRAND'],
            'INTERACTIVE_ICON_*',
            ['Faint, to tap', 'INTERACTIVE_MUTED'],
            ['See-through', 'ICON_TRANSPARENT'],
        ),
        group(
            'Lines',
            ['Faint', 'BORDER_MUTED'],
            ['Quiet', 'BORDER_SUBTLE'],
            ['Normal', 'BORDER_NORMAL'],
            ['Strong', 'BORDER_STRONG'],
            ['Around the app', 'APP_FRAME_BORDER'],
        ),
        group(
            'Surfaces',
            'BACKGROUND_BASE_*',
            'BACKGROUND_SURFACE_*',
            'BACKGROUND_MOD_*',
            ['Accent', 'BACKGROUND_BRAND'],
            ['Second accent', 'BACKGROUND_ACCENT'],
            ['Second background', 'BACKGROUND_SECONDARY_ALT'],
            ['Panels', 'PANEL_BG'],
            ['Black', 'BLACK'],
            ['White', 'WHITE'],
        ),
        group(
            'See-through layers',
            'BLUR_FALLBACK*',
            'LEGACY_BLUR_*',
            'LEGACY_ANDROID_BLUR_*',
        ),
    ),
]

export const findPlace = (title: string): Place | undefined =>
    [...AppPlaces, ...Controls].find(other => other.title === title)
