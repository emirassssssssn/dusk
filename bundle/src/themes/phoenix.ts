import { getThemeColors, resolveColor } from './palette'
import { DiscordThemes } from './types'
import type { ColorTables } from './palette'
import type { DiscordTheme, HexColor, Theme } from './types'

/**
 * The colors of a theme for Discord's Phoenix client.
 *
 * Phoenix draws its screens without JavaScript, with colors that are part of its own code. The app can still
 * replace a color on its way to the screen, by its value. So this tells for each color of Discord what the theme
 * makes of it.
 *
 * In the other client a theme makes Discord show the theme of Discord that it starts from. Phoenix can't be made
 * to, so each color of whichever theme of Discord shows there becomes what the theme makes of that color in its
 * own. The look is the one of the theme, on all four.
 *
 * @see {@link file://../../../docs/phoenix.md}
 */

/** What a color is for. Colors that look the same can differ by it in a theme. */
export type ColorUse = 'text' | 'icon' | 'border' | 'background'

const Uses: readonly ColorUse[] = ['text', 'icon', 'border', 'background']

/** Colors are `aarrggbb`, and those of `rgb` are `rrggbb`. */
export interface PhoenixBaseColors {
    /** Every color that Discord has in this theme. */
    stock: string[]
    /** What the theme makes of a color, by the use of the color. Only the ones that `any` doesn't tell. */
    text: Record<string, string>
    icon: Record<string, string>
    border: Record<string, string>
    background: Record<string, string>
    /** What the theme makes of a color, whatever it is used for. */
    any: Record<string, string>
    /** The same for a color that Discord made more see-through than any of its own. */
    rgb: Record<string, string>
}

export interface PhoenixSelection {
    format: 1
    theme: string | null
    bases: Partial<Record<DiscordTheme, PhoenixBaseColors>>
}

const Bases: readonly DiscordTheme[] = ['light', 'dark', 'darker', 'midnight']

/** Words in the name of a color that tell what it is for. The last one in a name counts. */
const UseWords: readonly [string, ColorUse][] = [
    ['TEXT', 'text'],
    ['FOREGROUND', 'text'],
    ['PLACEHOLDER', 'text'],
    ['ICON', 'icon'],
    ['TINT', 'icon'],
    ['BORDER', 'border'],
    ['DIVIDER', 'border'],
    ['SEPARATOR', 'border'],
    ['OUTLINE', 'border'],
    ['STROKE', 'border'],
    ['BACKGROUND', 'background'],
    ['SURFACE', 'background'],
    ['SCRIM', 'background'],
    ['_BG', 'background'],
    ['BG_', 'background'],
]

export function getColorUse(name: string): ColorUse | undefined {
    let use: ColorUse | undefined
    let last = -1
    for (const [word, value] of UseWords) {
        const at = name.lastIndexOf(word)
        if (at > last) {
            last = at
            use = value
        }
    }
    return use
}

/** `#rrggbb` or `#rrggbbaa` as `aarrggbb`. Nothing for a value that is no such color. */
function toArgb(hex: HexColor | undefined): string | undefined {
    if (!hex || !/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) return
    return (
        (hex.length > 7 ? hex.slice(7, 9) : 'ff') + hex.slice(1, 7)
    ).toLowerCase()
}

/** What the colors that share a value become. */
class Votes {
    private readonly changed = new Map<string, number>()

    add(from: string, to: string) {
        if (from !== to) this.changed.set(to, (this.changed.get(to) ?? 0) + 1)
    }

    /**
     * A color that the theme changes wins over the ones it leaves alone, so a theme that changes one color shows.
     * Among changed ones the most common wins, and the first of equals.
     */
    decide(from: string): string {
        let winner = from
        let most = 0
        for (const [to, count] of this.changed)
            if (count > most) {
                winner = to
                most = count
            }
        return winner
    }
}

const votesFor = (votes: Map<string, Votes>, color: string) => {
    let own = votes.get(color)
    if (!own) votes.set(color, (own = new Votes()))
    return own
}

/** @param look What the theme makes of a color, by its name. Without a theme that is the color itself. */
function getBaseColors(
    base: DiscordTheme,
    original: ColorTables,
    look: ((name: string) => HexColor | undefined) | undefined,
): PhoenixBaseColors {
    const all = new Map<string, Votes>()
    const byUse = new Map<ColorUse, Map<string, Votes>>(
        Uses.map(use => [use, new Map()]),
    )

    for (const name of Object.keys(original.semantic)) {
        const from = toArgb(resolveColor(original, name, base))
        const to = look ? toArgb(look(name)) : from
        // Nothing shows of a color that is fully see-through, so it stays what it is
        if (!from || !to || from.startsWith('00')) continue

        votesFor(all, from).add(from, to)
        const use = getColorUse(name)
        if (use) votesFor(byUse.get(use)!, from).add(from, to)
    }

    const colors: PhoenixBaseColors = {
        stock: [...all.keys()].sort(),
        text: {},
        icon: {},
        border: {},
        background: {},
        any: {},
        rgb: {},
    }

    const decided = new Map<string, string>()
    for (const [from, votes] of all) {
        const to = votes.decide(from)
        decided.set(from, to)
        if (to !== from) colors.any[from] = to
    }
    for (const use of Uses)
        for (const [from, votes] of byUse.get(use)!) {
            const to = votes.decide(from)
            if (to !== decided.get(from)) colors[use][from] = to
        }

    // By red, green and blue. A color that shows in full tells best what the theme makes of them.
    const rgb = new Map<string, Votes>()
    const solid = new Map<string, string>()
    for (const [from, to] of decided) {
        const key = from.slice(2)
        votesFor(rgb, key).add(key, to.slice(2))
        if (from.startsWith('ff')) solid.set(key, to.slice(2))
    }
    for (const [from, votes] of rgb) {
        const to = solid.get(from) ?? votes.decide(from)
        if (to !== from) colors.rgb[from] = to
    }

    return colors
}

/**
 * What a theme makes of each color, in the theme of Discord that it starts from. That is its look in the other
 * client, where Discord shows that theme.
 */
export function getThemeLook(
    theme: Theme,
    tables: ColorTables,
): (name: string) => HexColor | undefined {
    const changed = getThemeColors(theme, tables)
    const themed: ColorTables = {
        raw: { ...tables.raw, ...changed.raw },
        semantic: tables.semantic,
    }
    const own = DiscordThemes[theme.base]

    return name => changed.semantic[name] ?? resolveColor(themed, name, own)
}

/** The colors for Phoenix, with a theme or with `null` for Discord's own ones. `tables` has Discord's own colors. */
export const getPhoenixSelection = (
    theme: Theme | null,
    tables: ColorTables,
): PhoenixSelection =>
    select(
        theme?.id ?? null,
        tables,
        theme ? getThemeLook(theme, tables) : undefined,
    )

/** What {@link PhoenixSelection.theme} says for colors that a plugin made. */
export const PluginTheme = 'plugin'

/**
 * The colors for Phoenix as Discord's tables have them now. For when something else than a theme of Duskcord changed
 * them, such as a plugin with themes of its own.
 *
 * @param original Discord's own colors.
 * @param shown The theme of Discord that Discord's code shows. A plugin can choose it, and Phoenix can show another.
 */
export const getTableSelection = (
    original: ColorTables,
    now: ColorTables,
    shown: DiscordTheme,
): PhoenixSelection =>
    select(PluginTheme, original, name => resolveColor(now, name, shown))

function select(
    id: string | null,
    tables: ColorTables,
    look: ((name: string) => HexColor | undefined) | undefined,
): PhoenixSelection {
    const selection: PhoenixSelection = { format: 1, theme: id, bases: {} }

    for (const base of Bases) {
        const colors = getBaseColors(base, tables, look)
        // A Discord without this theme has no colors for it
        if (colors.stock.length) selection.bases[base] = colors
    }

    return selection
}
