import { cssColor, parseColor } from '../native/color'
import { isLightTheme } from '../native/theme'
import type { ThemedColor } from '../native/color'

/**
 * Discord's design tokens: colors by what they are for, such as the color of plain text.
 *
 * In the other client Duskcord and its plugins take them from Discord's code. Phoenix keeps its colors in its Rust
 * core, so the ones that Duskcord's pages and plugins use are written down here, for the dark and the light theme.
 * They are the colors that Phoenix's own settings screen shows.
 *
 * A name that is not listed gets the color of plain text, or of a faint surface for a background, so a plugin that
 * asks for a rare token still shows something readable.
 */

type Pair = readonly [dark: number, light: number]

const Text: Pair = [0xfffbfbfb, 0xff1e1f22]
const TextMuted: Pair = [0xffabacb2, 0xff5e6168]
const TextSubtle: Pair = [0xff96979e, 0xff5e6168]
const Surface: Pair = [0xff242429, 0xffffffff]
const Faint: Pair = [0x1497979f, 0x0f000000]
const Border: Pair = [0x1f97979f, 0x1f000000]
const Strong: Pair = [0x3397979f, 0x33000000]
const Brand: Pair = [0xff5865f2, 0xff5865f2]
const White: Pair = [0xffffffff, 0xffffffff]
const Critical: Pair = [0xfff87e7a, 0xffd02438]
const Warning: Pair = [0xfff0b232, 0xff9a5b00]
const Positive: Pair = [0xff4cc46d, 0xff1a7f40]
const BrandText: Pair = [0xff949cf7, 0xff4752c4]
const Code: Pair = [0xff141518, 0xffebebed]

const Semantic: Record<string, Pair> = {
    TEXT_DEFAULT: Text,
    TEXT_NORMAL: Text,
    TEXT_STRONG: Text,
    TEXT_PRIMARY: Text,
    HEADER_PRIMARY: Text,
    MOBILE_TEXT_HEADING_PRIMARY: Text,
    INTERACTIVE_ACTIVE: Text,
    INTERACTIVE_TEXT_ACTIVE: Text,
    TEXT_MUTED: TextMuted,
    TEXT_SECONDARY: TextMuted,
    HEADER_SECONDARY: TextMuted,
    HEADER_MUTED: TextMuted,
    INTERACTIVE_NORMAL: TextMuted,
    INTERACTIVE_TEXT_DEFAULT: TextMuted,
    INTERACTIVE_ICON_DEFAULT: TextMuted,
    ICON_DEFAULT: TextMuted,
    ICON_SUBTLE: TextSubtle,
    ICON_STRONG: Text,
    CHANNEL_ICON: TextMuted,
    CHAT_INPUT_ICON_DEFAULT_TINT: TextMuted,
    CHAT_INPUT_ACTION_BUTTON_ICON_DEFAULT_TINT: TextMuted,
    TEXT_SUBTLE: TextSubtle,
    TEXT_LOW_CONTRAST: TextSubtle,
    INTERACTIVE_MUTED: TextSubtle,
    TEXT_BRAND: BrandText,
    TEXT_LINK: BrandText,
    MENTION_FOREGROUND: BrandText,
    TEXT_FEEDBACK_CRITICAL: Critical,
    TEXT_DANGER: Critical,
    STATUS_DANGER: Critical,
    STATUS_DANGER_TEXT: Critical,
    TEXT_FEEDBACK_WARNING: Warning,
    TEXT_WARNING: Warning,
    STATUS_WARNING: Warning,
    STATUS_WARNING_TEXT: Warning,
    TEXT_FEEDBACK_POSITIVE: Positive,
    TEXT_POSITIVE: Positive,
    STATUS_POSITIVE: Positive,
    STATUS_POSITIVE_TEXT: Positive,
    TEXT_CODE: Text,

    BACKGROUND_BASE_LOW: Surface,
    BACKGROUND_BASE_LOWER: Surface,
    BACKGROUND_BASE_LOWEST: Code,
    BACKGROUND_PRIMARY: Surface,
    BACKGROUND_SECONDARY: Surface,
    BACKGROUND_SECONDARY_ALT: Surface,
    BACKGROUND_TERTIARY: Code,
    BACKGROUND_FLOATING: Surface,
    BACKGROUND_SURFACE_HIGH: [0xff2c2d32, 0xfff7f7f8],
    BACKGROUND_SURFACE_HIGHER: [0xff323339, 0xfff2f2f4],
    BACKGROUND_SURFACE_HIGHEST: [0xff38393f, 0xffebebed],
    BACKGROUND_CODE: Code,
    CHANNEL_BACKGROUND_DEFAULT: Surface,
    BACKGROUND_MOD_SUBTLE: Faint,
    BACKGROUND_MOD_NORMAL: Border,
    BACKGROUND_MOD_STRONG: Strong,
    BACKGROUND_MODIFIER_HOVER: Faint,
    BACKGROUND_MODIFIER_ACTIVE: Border,
    BACKGROUND_MODIFIER_SELECTED: Border,
    BACKGROUND_MODIFIER_ACCENT: Border,
    CARD_BACKGROUND_DEFAULT: Faint,
    CARD_PRIMARY_BG: Faint,
    CARD_SECONDARY_BG: Faint,
    MOBILE_CHATINPUT_BACKGROUND_DEFAULT: Faint,
    SPOILER_REVEALED_BACKGROUND: Border,
    MENTION_BACKGROUND: [0x3d5865f2, 0x265865f2],
    BACKGROUND_FEEDBACK_CRITICAL: [0x26f87e7a, 0x1ad02438],
    BACKGROUND_FEEDBACK_WARNING: [0x26f0b232, 0x1a9a5b00],
    BACKGROUND_FEEDBACK_POSITIVE: [0x264cc46d, 0x1a1a7f40],
    STATUS_WARNING_BACKGROUND: [0x26f0b232, 0x1a9a5b00],

    BORDER_SUBTLE: Border,
    BORDER_FAINT: Border,
    BORDER_NORMAL: Strong,
    BORDER_STRONG: Strong,
    BORDER_MUTED: Border,
    MOBILE_CHATINPUT_BORDER_DEFAULT: Border,
    DIVIDER_SUBTLE: Border,
    DIVIDER_STRONG: Strong,

    CONTROL_PRIMARY_BACKGROUND_DEFAULT: Brand,
    CONTROL_PRIMARY_BACKGROUND_ACTIVE: [0xff3a48a3, 0xff3a48a3],
    CONTROL_PRIMARY_TEXT_DEFAULT: White,
    CONTROL_SECONDARY_BACKGROUND_DEFAULT: Strong,
    CONTROL_SECONDARY_BACKGROUND_ACTIVE: Border,
    CONTROL_SECONDARY_BORDER_DEFAULT: Border,
    CONTROL_SECONDARY_TEXT_DEFAULT: Text,
    CONTROL_CRITICAL_PRIMARY_BACKGROUND_DEFAULT: [0xffda373c, 0xffda373c],
    CONTROL_CRITICAL_PRIMARY_BACKGROUND_ACTIVE: [0xffa12d2f, 0xffa12d2f],
    CONTROL_CRITICAL_PRIMARY_TEXT_DEFAULT: White,
    BUTTON_DANGER_BACKGROUND: [0xffda373c, 0xffda373c],
    BRAND_500: Brand,
    BG_BRAND: Brand,
    CHAT_INPUT_SEND_BUTTON_ACTIVE_BACKGROUND: Brand,
    CHAT_INPUT_SEND_BUTTON_ICON_ACTIVE_TINT: White,
    WHITE: White,
    BLACK: [0xff000000, 0xff000000],
}

/** A few of Discord's fixed colors, the ones plugins ask for by name. */
const Raw: Record<string, string> = {
    WHITE: '#ffffff',
    BLACK: '#000000',
    WHITE_500: '#ffffff',
    BLACK_500: '#000000',
    BRAND_260: '#c9cdfb',
    BRAND_360: '#949cf7',
    BRAND_500: '#5865f2',
    BRAND_560: '#4752c4',
    BRAND_600: '#3c45a5',
    RED_360: '#f87e7a',
    RED_400: '#f23f43',
    RED_430: '#da373c',
    RED_500: '#d22d39',
    GREEN_330: '#4cc46d',
    GREEN_360: '#23a55a',
    GREEN_430: '#1a7f40',
    YELLOW_300: '#f0b232',
    YELLOW_360: '#bb8300',
    ORANGE_345: '#e67e22',
    PRIMARY_100: '#f9f9f9',
    PRIMARY_200: '#e3e5e8',
    PRIMARY_300: '#b5bac1',
    PRIMARY_330: '#abacb2',
    PRIMARY_400: '#80848e',
    PRIMARY_500: '#4e5058',
    PRIMARY_600: '#313338',
    PRIMARY_630: '#2b2d31',
    PRIMARY_660: '#242429',
    PRIMARY_700: '#1e1f22',
    PRIMARY_800: '#141518',
    NEUTRAL_86: '#141518',
    PLUM_23: '#242429',
}

const themed = new Map<string, ThemedColor>()

function fallback(name: string): Pair {
    if (/BACKGROUND|_BG$|^BG_|SURFACE|CARD/.test(name)) return Faint
    if (/BORDER|DIVIDER|SEPARATOR/.test(name)) return Border
    return Text
}

/** The color for a purpose, which follows the theme. */
export function semanticColor(name: string): ThemedColor {
    let color = themed.get(name)
    if (!color) {
        const [dark, light] = Semantic[name] ?? fallback(name)
        color = Object.freeze({
            semantic: name,
            resolve: () => (isLightTheme() ? light : dark),
            toString: () => cssColor(isLightTheme() ? light : dark),
        })
        themed.set(name, color)
    }
    return color
}

/** `text-muted` and `TEXT_MUTED` name the same color. */
export function semanticColorByAnyName(name: string): ThemedColor {
    return semanticColor(name.toUpperCase().replace(/-/g, '_'))
}

const anyName = <T>(read: (name: string) => T) =>
    new Proxy({} as Record<string, T>, {
        get: (_target, name) =>
            typeof name === 'string' ? read(name) : undefined,
        has: (_target, name) => typeof name === 'string',
    })

const colors = anyName(semanticColor)

const rawColors = anyName(name => Raw[name] ?? '#808080')

/** What Discord tells a size token when it asks for its value. */
export interface SizeContext {
    enabledExperiments: string[]
    density: string
}

/** A size that Discord's styles resolve when they are made, like a color. A plugin can replace `resolve`. */
export interface SizeToken {
    resolve(context: SizeContext): number | string
}

export function isSizeToken(value: unknown): value is SizeToken {
    return (
        typeof value === 'object' &&
        value !== null &&
        typeof (value as SizeToken).resolve === 'function' &&
        !('semantic' in value)
    )
}

export const DefaultSizeContext: SizeContext = {
    enabledExperiments: [],
    density: 'compact',
}

/**
 * Sizes of Discord's own parts, such as the chat bar. Plugins read them to draw a preview or a button of the same
 * size. Discord has many more. The ones here are those that Duskcord's plugins ask for.
 */
const KnownSizes: Record<string, number | string> = {
    CHAT_INPUT_ACTION_BUTTON_GAP: 10,
    CHAT_INPUT_ACTION_BUTTON_SIZE: 32,
    CHAT_INPUT_ACTION_ICON_PIXEL_SIZE: 20,
    CHAT_INPUT_CONTAINER_HORIZONTAL_PADDING: 16,
    CHAT_INPUT_FLOATING_ACCESSORY_BORDER_WIDTH: 1,
    CHAT_INPUT_FLOATING_BORDER_RADIUS: 16,
    CHAT_INPUT_FLOATING_CONTENT_GAP: 8,
    CHAT_INPUT_FLOATING_CONTENT_PADDING_HORIZONTAL: 12,
    CHAT_INPUT_FLOATING_CONTENT_PADDING_VERTICAL: 10,
    CHAT_INPUT_FLOATING_INLINE_FULL_GRADIENT_HEIGHT: 20,
    CHAT_INPUT_FLOATING_SCRIM_GRADIENT_HEIGHT: 56,
    CHAT_INPUT_FLOATING_SCRIM_GRADIENT_HEIGHT_AT_BOTTOM: 36,
    CHAT_INPUT_HEIGHT: 40,
    CHAT_INPUT_ICON_SIZE: 'small20',
    CHAT_INPUT_SEND_BUTTON_HEIGHT: 36,
    CHAT_INPUT_SEND_BUTTON_WIDTH: 40,
    NAVBAR_HEIGHT: 56,
}

const MobileSizes: Record<string, SizeToken> = {}
for (const [name, value] of Object.entries(KnownSizes))
    MobileSizes[name] = { resolve: () => value }

/** What Discord's tokens module exports, as far as Duskcord and plugins read it. */
export const Tokens = {
    colors,
    unsafe_rawColors: rawColors,
    RawColor: rawColors,
    SemanticColor: colors,
    radii: {
        none: 0,
        xs: 4,
        sm: 8,
        md: 12,
        lg: 16,
        xl: 24,
        xxl: 32,
        round: 9999,
    },
    spacing: {
        PX_4: 4,
        PX_8: 8,
        PX_12: 12,
        PX_16: 16,
        PX_24: 24,
        PX_32: 32,
        PX_40: 40,
        PX_48: 48,
        PX_56: 56,
        PX_64: 64,
    },
    shadows: anyName(() => ({})),
    modules: { mobile: MobileSizes },
    themes: {
        DARK: 'dark',
        LIGHT: 'light',
        DARKER: 'darker',
        MIDNIGHT: 'midnight',
    },
    internal: {
        resolveSemanticColor: (_theme: string, color: unknown) => {
            const parsed = parseColor(color)
            return parsed === undefined ? undefined : cssColor(parsed)
        },
        isSemanticColor: (color: unknown) =>
            typeof color === 'object' && color !== null && 'semantic' in color,
    },
}
