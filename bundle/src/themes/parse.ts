import { MaxSheetLength } from '../styles/sheet/parse'
import { t } from './messages'
import { DiscordThemes } from './types'
import type {
    ThemeFormat as Format,
    HexColor,
    NumberUnit,
    SelectOption,
    Theme,
    ThemeBase,
    ThemeColor,
    ThemePalette,
    ThemeSetting,
} from './types'

/** The newest format. Format 1 has colors only, format 2 adds settings, styles and tags. */
export const ThemeFormat = 2

/**
 * Characters of a theme as JSON, as **Copy** writes it. More than any real theme needs, and the same for every way in,
 * so a theme can always be copied and added again. Keeps pasted text from freezing the app.
 */
export const MaxThemeLength = 150_000

/** Settings of one theme, up to this many. */
export const MaxSettings = 24
/** Options of a list setting, up to this many. */
export const MaxOptions = 12
/** Tags of one theme, up to this many. */
export const MaxTags = 8
/** Numbers of styles go up to this, so a setting can't go past it either. */
const MaxNumber = 1_000_000
/** Distance between two values of a number setting that names none. */
export const DefaultStep = 1

const IdPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/
const VersionPattern = /^\d{1,4}(\.\d{1,4}){0,2}$/
const ColorNamePattern = /^[A-Z][A-Z0-9_]{0,79}$/
const HexPattern = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const SettingIdPattern = /^[a-z][a-z0-9-]{0,31}$/
const OptionValuePattern = /^[a-z0-9][a-z0-9-]{0,31}$/
const TagPattern = /^[a-z0-9][a-z0-9-]{0,23}$/
/** A color setting in the place of a color, such as `var(--accent)`. */
const ColorReferencePattern = /^var\(\s*--([a-z][a-z0-9-]{0,31})\s*\)$/

const PaletteKeys = ['background', 'text', 'accent'] as const
const NumberUnits: readonly NumberUnit[] = ['px', '%', 'deg']
/** Keys that only format 2 has. */
const Format2Keys = ['settings', 'styles', 'tags'] as const

/** Why something is not a theme. The message is for the person who added it. */
export class ThemeError extends Error {
    override name = 'ThemeError'
}

/** Reads a theme from its JSON text. */
export function parseThemeText(text: string): Theme {
    // People often share code in a code block
    const json = text
        .trim()
        .replace(/^```[a-z]*\s*/i, '')
        .replace(/```$/, '')
        .trim()

    if (!json) throw new ThemeError(t.noTheme)
    if (json.length > MaxThemeLength) throw new ThemeError(t.tooLong)

    let value: unknown
    try {
        value = JSON.parse(json)
    } catch {
        throw new ThemeError(t.notJson)
    }

    return parseTheme(value)
}

/** Checks a theme, and returns a copy with only what Duskcord knows. */
export function parseTheme(value: unknown): Theme {
    if (!isRecord(value)) throw new ThemeError(t.notObject)

    const { format } = value
    if (format !== 1 && format !== 2)
        throw new ThemeError(
            typeof format === 'number' && format > ThemeFormat
                ? t.needsNewer
                : t.format(ThemeFormat),
        )

    const id = readText(value, 'id', 40)
    if (!IdPattern.test(id)) throw new ThemeError(t.id)

    const version = value.version === undefined ? '1.0.0' : value.version
    if (typeof version !== 'string' || !VersionPattern.test(version))
        throw new ThemeError(t.version)

    const { base } = value
    if (typeof base !== 'string' || !Object.hasOwn(DiscordThemes, base))
        throw new ThemeError(t.base(Object.keys(DiscordThemes).join(', ')))

    const theme: Theme = {
        format: format as Format,
        id,
        name: readText(value, 'name', 40),
        version,
        base: base as ThemeBase,
    }

    if (value.description !== undefined)
        theme.description = readText(value, 'description', 200)
    if (value.author !== undefined) theme.author = readText(value, 'author', 40)

    if (format === 1)
        for (const key of Format2Keys)
            if (value[key] !== undefined)
                throw new ThemeError(t.needsFormat2(key))

    const settings = readSettings(value.settings)
    const tags = readTags(value.tags)
    const styles = readStyles(value.styles)

    const palette = readPalette(value.palette, settings)
    const colors = readColors(value.colors, 'colors', settings)
    const raw = readColors(value.raw, 'raw', settings)

    if (palette) theme.palette = palette
    if (colors) theme.colors = colors
    if (raw) theme.raw = raw
    if (tags) theme.tags = tags
    if (settings) theme.settings = settings
    if (styles) theme.styles = styles

    if (!palette && !colors && !raw && !styles)
        throw new ThemeError(format === 1 ? t.noColors : t.noColorsOrStyles)

    // One limit for every way in, so what Copy writes can always be added again
    if (JSON.stringify(theme, null, 2).length > MaxThemeLength)
        throw new ThemeError(t.tooBig(MaxThemeLength))

    return theme
}

function readText(
    value: Record<string, unknown>,
    key: string,
    maxLength: number,
    where = key,
): string {
    const text = value[key]
    if (typeof text !== 'string' || !text.trim())
        throw new ThemeError(t.text(where))

    // One line, so a name can't push the rest of the page away
    const line = text.trim().replace(/\s+/g, ' ')
    if (line.length > maxLength)
        throw new ThemeError(t.maxLength(where, maxLength))

    return line
}

function readSettings(value: unknown): ThemeSetting[] | undefined {
    if (value === undefined) return
    if (!Array.isArray(value)) throw new ThemeError(t.list('settings'))
    if (value.length > MaxSettings)
        throw new ThemeError(t.tooMany('settings', MaxSettings))

    const settings: ThemeSetting[] = []
    for (const [index, item] of value.entries()) {
        const where = `settings[${index}]`
        if (!isRecord(item)) throw new ThemeError(t.object(where))

        const { id } = item
        if (typeof id !== 'string' || !SettingIdPattern.test(id))
            throw new ThemeError(t.settingId(where))
        if (settings.some(other => other.id === id))
            throw new ThemeError(t.sameSetting(id))

        settings.push(readSetting(item, id, where))
    }

    return settings.length ? settings : undefined
}

function readSetting(
    item: Record<string, unknown>,
    id: string,
    where: string,
): ThemeSetting {
    const label = readText(item, 'label', 40, `${where}.label`)
    const description =
        item.description === undefined
            ? undefined
            : readText(item, 'description', 120, `${where}.description`)
    const common = description ? { id, label, description } : { id, label }

    switch (item.type) {
        case 'color': {
            const color = readColor(item.default, `${where}.default`)
            if (color.length > 7) throw new ThemeError(t.settingColor(where))
            return { ...common, type: 'color', default: color }
        }

        case 'number': {
            const { min, max, step, unit } = item
            const numbers = [min, max, item.default, step ?? 1]
            if (
                !numbers.every(isBoundedNumber) ||
                (min as number) >= (max as number) ||
                (item.default as number) < (min as number) ||
                (item.default as number) > (max as number) ||
                (step !== undefined && (step as number) <= 0)
            )
                throw new ThemeError(t.settingNumber(where, MaxNumber))
            // The slider goes from "min" in steps, so it only reaches values a whole number of steps away
            const size = (step as number | undefined) ?? DefaultStep
            if (
                !isOnStep(max as number, min as number, size) ||
                !isOnStep(item.default as number, min as number, size)
            )
                throw new ThemeError(t.settingSteps(where))
            if (unit !== undefined && !NumberUnits.includes(unit as never))
                throw new ThemeError(
                    t.settingUnit(where, NumberUnits.join(', ')),
                )

            return {
                ...common,
                type: 'number',
                default: item.default as number,
                min: min as number,
                max: max as number,
                ...(step !== undefined && { step: step as number }),
                ...(unit !== undefined && { unit: unit as NumberUnit }),
            }
        }

        case 'toggle':
            if (typeof item.default !== 'boolean')
                throw new ThemeError(t.settingToggle(where))
            return { ...common, type: 'toggle', default: item.default }

        case 'select': {
            const options = readOptions(item.options, where)
            if (!options.some(option => option.value === item.default))
                throw new ThemeError(t.settingDefault(where))
            return {
                ...common,
                type: 'select',
                default: item.default as string,
                options,
            }
        }

        default:
            throw new ThemeError(t.settingType(where))
    }
}

function readOptions(value: unknown, where: string): SelectOption[] {
    if (!Array.isArray(value) || value.length < 2 || value.length > MaxOptions)
        throw new ThemeError(t.settingOptions(where, MaxOptions))

    const options: SelectOption[] = []
    for (const [index, option] of value.entries()) {
        const at = `${where}.options[${index}]`
        if (!isRecord(option)) throw new ThemeError(t.object(at))

        const { value: optionValue } = option
        if (
            typeof optionValue !== 'string' ||
            !OptionValuePattern.test(optionValue)
        )
            throw new ThemeError(t.optionValue(at))
        if (options.some(other => other.value === optionValue))
            throw new ThemeError(t.sameOption(where, optionValue))

        options.push({
            value: optionValue,
            label: readText(option, 'label', 40, `${at}.label`),
        })
    }

    return options
}

function readTags(value: unknown): string[] | undefined {
    if (value === undefined) return
    if (!Array.isArray(value) || value.length > MaxTags)
        throw new ThemeError(t.tags(MaxTags))

    const tags: string[] = []
    for (const tag of value) {
        if (typeof tag !== 'string' || !TagPattern.test(tag))
            throw new ThemeError(t.tags(MaxTags))
        if (!tags.includes(tag)) tags.push(tag)
    }

    return tags.length ? tags : undefined
}

function readStyles(value: unknown): string | undefined {
    if (value === undefined) return
    if (typeof value !== 'string') throw new ThemeError(t.text('styles'))
    if (value.length > MaxSheetLength)
        throw new ThemeError(t.maxLength('styles', MaxSheetLength))

    return value.trim() ? value : undefined
}

function readPalette(
    value: unknown,
    settings: readonly ThemeSetting[] | undefined,
): ThemePalette | undefined {
    if (value === undefined) return
    if (!isRecord(value)) throw new ThemeError(t.paletteObject)

    const palette: ThemePalette = {}
    for (const key of PaletteKeys) {
        if (value[key] === undefined) continue

        const color = readThemeColor(value[key], `palette.${key}`, settings)
        if (isHexColor(color) && color.length > 7)
            throw new ThemeError(t.seeThrough(key))

        palette[key] = color
    }

    return Object.keys(palette).length ? palette : undefined
}

function readColors(
    value: unknown,
    key: string,
    settings: readonly ThemeSetting[] | undefined,
): Record<string, ThemeColor> | undefined {
    if (value === undefined) return
    if (!isRecord(value)) throw new ThemeError(t.object(key))

    const colors: Record<string, ThemeColor> = {}
    for (const name of Object.keys(value)) {
        if (!ColorNamePattern.test(name))
            throw new ThemeError(t.colorName(name.slice(0, 80), key))

        colors[name] = readThemeColor(value[name], `${key}.${name}`, settings)
    }

    return Object.keys(colors).length ? colors : undefined
}

/** A color, or `var(--id)` for a color setting of the theme. */
function readThemeColor(
    value: unknown,
    where: string,
    settings: readonly ThemeSetting[] | undefined,
): ThemeColor {
    const reference =
        typeof value === 'string' ? ColorReferencePattern.exec(value) : null
    if (!reference) return readColor(value, where)

    const id = reference[1]!
    const setting = settings?.find(other => other.id === id)
    if (setting?.type !== 'color')
        throw new ThemeError(t.noColorSetting(where, id))

    return colorReference(id)
}

function readColor(value: unknown, where: string): HexColor {
    if (typeof value !== 'string' || !HexPattern.test(value))
        throw new ThemeError(t.color(where))

    return normalizeHex(value)
}

const isBoundedNumber = (value: unknown): value is number =>
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Math.abs(value) <= MaxNumber

/** Whether a value is a whole number of steps from `min`, give or take what fractions leave. */
function isOnStep(value: number, min: number, step: number) {
    const steps = (value - min) / step
    return Math.abs(steps - Math.round(steps)) <= 1e-9 * Math.max(1, steps)
}

const themeTexts = new WeakMap<Theme, string>()

function textOf(theme: Theme) {
    let text = themeTexts.get(theme)
    if (text === undefined) {
        text = JSON.stringify(theme)
        themeTexts.set(theme, text)
    }
    return text
}

/** Whether two themes are the same, such as one that the user added and one of a repository. */
export function isSameTheme(a: Theme | null, b: Theme | null) {
    if (a === b) return true
    if (!a || !b) return false
    return textOf(a) === textOf(b)
}

/** Whether a color of a theme is a color, and not a setting. */
export const isHexColor = (color: string): color is HexColor =>
    HexPattern.test(color)

/** The setting that a color of a theme stands for, such as `accent` for `var(--accent)`. */
export function settingOfColor(color: ThemeColor): string | undefined {
    return ColorReferencePattern.exec(color)?.[1]
}

/** How a theme writes the value of a color setting in the place of a color. */
export const colorReference = (id: string) => `var(--${id})`

/** Makes `#rrggbb`, or `#rrggbbaa` if the color is see-through. */
export function normalizeHex(hex: string): HexColor {
    let digits = hex.slice(1).toLowerCase()
    if (digits.length < 6) digits = digits.replace(/./g, '$&$&')
    if (digits.length === 8 && digits.endsWith('ff'))
        digits = digits.slice(0, 6)

    return `#${digits}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}
