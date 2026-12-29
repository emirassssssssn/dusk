/** Discord's own names for its themes, which its color tables use. */
export type DiscordTheme = 'light' | 'dark' | 'darker' | 'midnight'

/** The names Discord shows to people. `dark` is not the internal `dark` (Ash). */
export type ThemeBase = 'light' | 'ash' | 'dark' | 'onyx'

/** `#rrggbb` or `#rrggbbaa`, in lower case. */
export type HexColor = string

/**
 * A color of a theme: a {@link HexColor}, or in format 2 `var(--name)` for the value of a color setting.
 * The engine only gets themes whose settings were put in, see `resolveTheme`.
 */
export type ThemeColor = string

export interface ThemePalette {
    /** Color behind most screens. All grays follow it. */
    background?: ThemeColor
    /** Color of normal text. Follows the background if not set. */
    text?: ThemeColor
    /** Replaces Discord's blurple. */
    accent?: ThemeColor
}

/** Format 1 has colors only. Format 2 adds settings, styles and tags. */
export type ThemeFormat = 1 | 2

/** A theme is only data, so adding one from somebody else can't run code. */
export interface Theme {
    format: ThemeFormat
    id: string
    name: string
    description?: string
    author?: string
    version: string
    /** The theme of Discord it starts from. */
    base: ThemeBase
    palette?: ThemePalette
    /** Semantic colors, such as `TEXT_LINK`. */
    colors?: Record<string, ThemeColor>
    /** Raw colors, such as `NEUTRAL_86`. */
    raw?: Record<string, ThemeColor>
    /** Words to find the theme by in a store, such as `dark`. Format 2. */
    tags?: string[]
    /** What the user can change. The colors and the styles use them with `var(--id)`. Format 2. */
    settings?: ThemeSetting[]
    /** Rules like the ones of the Styles page, which may use the settings. Format 2. */
    styles?: string
}

interface SettingBase {
    /** Lowercase letters, numbers and dashes. Used as `--id`. */
    id: string
    label: string
    description?: string
}

export interface ColorSetting extends SettingBase {
    type: 'color'
    /** `#rrggbb`, never see-through, so it fits every color of a theme. */
    default: HexColor
}

/** Units of a number setting. Without one, a number is pixels in the styles. */
export type NumberUnit = 'px' | '%' | 'deg'

export interface NumberSetting extends SettingBase {
    type: 'number'
    default: number
    min: number
    max: number
    step?: number
    unit?: NumberUnit
}

export interface ToggleSetting extends SettingBase {
    type: 'toggle'
    default: boolean
}

export interface SelectOption {
    /** Lowercase letters, numbers and dashes, so it can stand in a style as it is. */
    value: string
    label: string
}

export interface SelectSetting extends SettingBase {
    type: 'select'
    default: string
    options: SelectOption[]
}

export type ThemeSetting =
    | ColorSetting
    | NumberSetting
    | ToggleSetting
    | SelectSetting

export type ThemeSettingValue = string | number | boolean

/** Values of a theme's settings, by their IDs. */
export type ThemeSettingValues = Record<string, ThemeSettingValue>

export const DiscordThemes: Record<ThemeBase, DiscordTheme> = {
    light: 'light',
    ash: 'dark',
    dark: 'darker',
    onyx: 'midnight',
}
