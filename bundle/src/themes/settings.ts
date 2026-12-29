/**
 * The settings of a theme: values the user can change, which its colors and styles use with `var(--id)`.
 *
 * Nothing here draws or saves, so it runs in tests as it is.
 */

import { DefaultStep, isHexColor, settingOfColor } from './parse'
import type { SheetContext, SheetVariable } from '../styles/sheet/parse'
import type {
    NumberSetting,
    Theme,
    ThemeColor,
    ThemeSetting,
    ThemeSettingValue,
    ThemeSettingValues,
} from './types'

const OpaqueColorPattern = /^#[0-9a-f]{6}$/i

/**
 * Values of every setting of a theme: those of {@link values} that the settings can hold, and the defaults for
 * the rest. Values of settings that the theme lacks are left out.
 */
export function valuesOf(
    theme: Theme,
    values?: Readonly<Record<string, unknown>>,
): ThemeSettingValues {
    const result: ThemeSettingValues = {}
    for (const setting of theme.settings ?? [])
        result[setting.id] = coerceSettingValue(setting, values?.[setting.id])
    return result
}

/** A value that {@link setting} can hold, or its default. */
export function coerceSettingValue(
    setting: ThemeSetting,
    value: unknown,
): ThemeSettingValue {
    switch (setting.type) {
        case 'color':
            return typeof value === 'string' && OpaqueColorPattern.test(value)
                ? value.toLowerCase()
                : setting.default
        case 'number':
            return typeof value === 'number' && Number.isFinite(value)
                ? snapNumber(setting, value)
                : setting.default
        case 'toggle':
            return typeof value === 'boolean' ? value : setting.default
        case 'select':
            return typeof value === 'string' &&
                setting.options.some(option => option.value === value)
                ? value
                : setting.default
    }
}

/**
 * Keeps a number inside the range of its setting, and on its steps. The default and the end of the range count
 * too, also when they are between two steps.
 */
export function snapNumber(setting: NumberSetting, value: number): number {
    const { min, max, step = DefaultStep } = setting
    if (value === setting.default) return value
    const inside = Math.min(max, Math.max(min, value))
    // The ends are always there, also when the steps from the start don't reach the end, as a slider ends on them
    if (inside === min || inside === max) return inside
    const snapped = Math.min(
        max,
        min + Math.round((inside - min) / step) * step,
    )

    // Without the tails of binary fractions, such as 0.30000000000000004
    return Number.parseFloat(snapped.toPrecision(12))
}

/** The values that differ from the defaults, which is what is saved. */
export function changedValuesOf(
    theme: Theme,
    values: Readonly<Record<string, unknown>>,
): ThemeSettingValues {
    const changed: ThemeSettingValues = {}
    const all = valuesOf(theme, values)
    for (const setting of theme.settings ?? [])
        if (all[setting.id] !== setting.default)
            changed[setting.id] = all[setting.id]!

    return changed
}

/** Whether two sets of values of one theme are the same, the defaults filled in. */
export function isSameValues(
    theme: Theme,
    a: Readonly<Record<string, unknown>> | undefined,
    b: Readonly<Record<string, unknown>> | undefined,
): boolean {
    const first = valuesOf(theme, a)
    const second = valuesOf(theme, b)
    return (theme.settings ?? []).every(
        setting => first[setting.id] === second[setting.id],
    )
}

/**
 * The theme with the values of its settings in the place of each `var(--id)` of its colors, as the engine shows it.
 * A theme without settings stays the same object.
 */
export function resolveTheme(
    theme: Theme,
    given?: Readonly<Record<string, unknown>>,
): Theme {
    if (!theme.settings?.length) return theme

    const values = valuesOf(theme, given)
    const resolve = (color: ThemeColor): ThemeColor => {
        const id = settingOfColor(color)
        if (id === undefined) return color

        const value = values[id]
        return typeof value === 'string' && isHexColor(value) ? value : color
    }
    // A function and no arrow, as the build reads `<C>` of an arrow as JSX
    function resolveAll<C extends object>(colors: C): C {
        return Object.fromEntries(
            Object.entries(
                colors as Record<string, ThemeColor | undefined>,
            ).map(([name, color]) => [
                name,
                color === undefined ? color : resolve(color),
            ]),
        ) as C
    }

    const resolved: Theme = { ...theme }
    if (theme.palette) resolved.palette = resolveAll(theme.palette)
    if (theme.colors) resolved.colors = resolveAll(theme.colors)
    if (theme.raw) resolved.raw = resolveAll(theme.raw)
    return resolved
}

/** What the theme's own styles get for `var(--id)` and `@if --id`. */
export function sheetContextOf(
    theme: Theme,
    given?: Readonly<Record<string, unknown>>,
): SheetContext {
    const values = valuesOf(theme, given)
    const variables = new Map<string, SheetVariable>()

    for (const setting of theme.settings ?? [])
        variables.set(setting.id, variableOf(setting, values[setting.id]!))

    return { variables }
}

function variableOf(
    setting: ThemeSetting,
    value: ThemeSettingValue,
): SheetVariable {
    switch (setting.type) {
        case 'toggle': {
            const text = value ? 'on' : 'off'
            return { text, match: text, on: value === true }
        }
        case 'number': {
            const text = `${String(value)}${setting.unit ?? ''}`
            return { text, match: text }
        }
        case 'color':
        case 'select':
            return { text: String(value), match: String(value) }
    }
}
