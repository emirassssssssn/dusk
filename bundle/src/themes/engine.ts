import { getThemeColors, resolveColor as resolve } from './palette'
import { getPhoenixSelection, getTableSelection, getThemeLook } from './phoenix'
import { DiscordThemes } from './types'
import type { ColorReference, ColorTables, ThemeColors } from './palette'
import type { PhoenixSelection } from './phoenix'
import type { DiscordTheme, HexColor, Theme } from './types'

/**
 * Puts the colors of a theme into Discord's own color tables.
 *
 * Discord looks colors up there by itself, so its contrast, saturation and
 * see-through handling all keep working, and no code of Discord is replaced.
 */

/** The colors that differ from Discord's, for the parts of the app that aren't JavaScript. */
export interface NativeColors {
    semantic: Partial<Record<DiscordTheme, Record<string, HexColor>>>
    raw: Record<string, HexColor>
}

/** Semantic colors can only point to a raw color, so each changed one gets its own. */
const RawPrefix = 'DUSKCORD_'

export interface ThemeEngine {
    /**
     * Shows a theme, or Discord's own colors with `null`.
     *
     * @param shownOn The theme of Discord that shows, where Duskcord can't make Discord show the one the theme starts
     * from, as in Discord's Phoenix client. Its colors become the ones of the theme's look.
     */
    apply(theme: Theme | null, shownOn?: DiscordTheme): void
    /** Everything that a theme changes. */
    getNativeColors(theme: Theme): NativeColors
    /** Colors of a theme that doesn't have to be shown. */
    preview(theme: Theme, names: readonly string[]): (HexColor | undefined)[]
    /**
     * What each color of Discord looks like, for Discord's Phoenix client. That is what the theme makes of it, or
     * Discord's own color with `null`.
     *
     * @param shown The theme of Discord that Discord's code shows. With it, colors count that something else put into
     * Discord's tables, such as a plugin with themes of its own. Without it, only the theme counts.
     */
    getPhoenixColors(
        theme: Theme | null,
        shown?: DiscordTheme,
    ): PhoenixSelection
}

export function createThemeEngine(tables: ColorTables): ThemeEngine {
    // Discord's own colors. Copied, as the tables are what changes.
    const originalRaw = { ...tables.raw }
    const original: ColorTables = {
        raw: originalRaw,
        semantic: Object.fromEntries(
            Object.entries(tables.semantic).map(([name, color]) => [
                name,
                { ...color },
            ]),
        ),
    }

    /** What the shown theme put into the tables. */
    const changedRaw = new Map<string, HexColor>()
    const changedSemantic = new Map<
        string,
        { base: DiscordTheme; reference: ColorReference }
    >()

    function restore() {
        for (const name of changedRaw.keys())
            if (Object.hasOwn(originalRaw, name))
                tables.raw[name] = originalRaw[name]!
            else delete tables.raw[name]

        for (const [name, { base }] of changedSemantic)
            tables.semantic[name]![base] = original.semantic[name]![base]

        changedRaw.clear()
        changedSemantic.clear()
    }

    const getThemedTables = ({ raw }: ThemeColors): ColorTables => ({
        raw: { ...originalRaw, ...raw },
        semantic: original.semantic,
    })

    function setRaw(name: string, hex: HexColor) {
        changedRaw.set(name, hex)
        tables.raw[name] = hex
    }

    function setSemantic(name: string, base: DiscordTheme, hex: HexColor) {
        const raw = RawPrefix + name
        setRaw(raw, hex)

        const reference = { raw, opacity: getOpacity(hex) }
        changedSemantic.set(name, { base, reference })
        tables.semantic[name]![base] = reference
    }

    /**
     * Whether something else than {@link apply} changed a color of Discord. New names in the tables don't count by
     * themselves, as nothing of Discord shows them.
     */
    function isChangedByOthers(): boolean {
        for (const [name, own] of Object.entries(originalRaw))
            if (tables.raw[name] !== (changedRaw.get(name) ?? own)) return true

        for (const [name, color] of Object.entries(original.semantic)) {
            const change = changedSemantic.get(name)
            for (const base of Object.values(DiscordThemes)) {
                const own: ColorReference | undefined =
                    change?.base === base ? change.reference : color[base]
                const now: ColorReference | undefined =
                    tables.semantic[name]?.[base]
                if (now?.raw !== own?.raw || now?.opacity !== own?.opacity)
                    return true
            }
        }

        return false
    }

    function apply(theme: Theme | null, shownOn?: DiscordTheme) {
        // Before anything changes, so a theme that fails leaves the last one
        const colors = theme && getThemeColors(theme, original)
        const base = theme && DiscordThemes[theme.base]
        const look =
            theme && shownOn && shownOn !== base
                ? getThemeLook(theme, original)
                : undefined

        restore()
        if (!theme || !colors || !base) return

        for (const [name, hex] of Object.entries(colors.raw)) setRaw(name, hex)

        // Another theme of Discord shows than the one the theme starts from. Each of its colors takes the look
        // that the theme gives that color in its own.
        if (look && shownOn) {
            for (const name of Object.keys(original.semantic)) {
                if (!original.semantic[name]![shownOn]) continue
                const hex = look(name)
                if (hex) setSemantic(name, shownOn, hex)
            }
            return
        }

        for (const [name, hex] of Object.entries(colors.semantic))
            setSemantic(name, base, hex)
    }

    return {
        apply,

        getNativeColors(theme) {
            const raw: Record<string, HexColor> = {}
            const changed = getThemeColors(theme, original)
            for (const [name, hex] of Object.entries(changed.raw))
                if (hex !== originalRaw[name]) raw[name] = hex

            const colors: NativeColors = { semantic: {}, raw }
            const themed = getThemedTables(changed)

            for (const base of Object.values(DiscordThemes)) {
                const semantic: Record<string, HexColor> = {}
                for (const name of Object.keys(original.semantic)) {
                    const own = resolve(original, name, base)
                    const color =
                        (base === DiscordThemes[theme.base] &&
                            changed.semantic[name]) ||
                        resolve(themed, name, base)

                    if (color !== undefined && color !== own)
                        semantic[name] = color
                }
                if (Object.keys(semantic).length)
                    colors.semantic[base] = semantic
            }

            return colors
        },

        preview(theme, names) {
            const changed = getThemeColors(theme, original)
            const themed = getThemedTables(changed)

            return names.map(
                name =>
                    changed.semantic[name] ??
                    resolve(themed, name, DiscordThemes[theme.base]),
            )
        },

        getPhoenixColors: (theme, shown) =>
            shown && isChangedByOthers()
                ? getTableSelection(original, tables, shown)
                : getPhoenixSelection(theme, original),
    }
}

const getOpacity = (hex: HexColor) =>
    hex.length > 7 ? Number.parseInt(hex.slice(7, 9), 16) / 255 : 1
