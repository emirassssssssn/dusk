// The data of a card as Discord's chat reads it. Nothing here draws, so it runs in tests as it is.

/**
 * What Discord's `getEmbedThemeColors` gives for a theme. The chat reads colors as whole numbers.
 * Checked in Discord 352.6 and 360.9.
 */
export interface EmbedPalette {
    /** Colors that every card has. The chat refuses a card without the background, the border and the header. */
    baseColors: {
        backgroundColor: number
        borderColor: number
        headerColor: number
        [key: string]: unknown
    }
    colors: Record<string, unknown>
}

/** What the button of a card does. */
export type CardAction = 'install' | 'update' | 'open'

export interface CardInfo {
    name: string
    version: string
    /** Empty for a plugin or theme that names no author. */
    author: string
}

export interface CardTexts {
    header: string
    /** @param author Empty for a plugin or theme that names no author. */
    subtitle(version: string, author: string): string
    install: string
    update: string
    open: string
}

/** A card of Discord's chat. Only the keys that this code sets. */
export interface NativeCard {
    backgroundColor: number
    borderColor: number
    headerColor: number
    headerText: string
    type: number
    [key: string]: unknown
}

/**
 * Discord's kind for the card of a server invite. The chat draws that card for every card without a kind
 * of its own, which is how Discord draws its card of a server template too.
 */
export const GuildInviteType = 0

const isColor = (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value)

/**
 * Returns {@link value} as a palette if it has the colors that the chat can't do without.
 * A card that lacks one of them would make the chat fail, so no card is better then.
 */
export function readPalette(value: unknown): EmbedPalette | undefined {
    const { baseColors, colors } = (value ?? {}) as Partial<EmbedPalette>
    if (typeof baseColors !== 'object' || baseColors === null) return
    if (typeof colors !== 'object' || colors === null) return

    const { backgroundColor, borderColor, headerColor } = baseColors
    if (
        isColor(backgroundColor) &&
        isColor(borderColor) &&
        isColor(headerColor)
    )
        return { baseColors, colors }
}

/** Returns up to two letters that stand for {@link name}, like Discord does for a server without an icon. */
export function initialsOf(name: string) {
    const words = name
        .split(/[\s._-]+/)
        .map(word => Array.from(word.replace(/[^\p{L}\p{N}]/gu, ''))[0])
        .filter((letter): letter is string => Boolean(letter))

    const [first, second] = words
    if (!first) return '?'

    return (second ? first + second : first).toUpperCase()
}

/**
 * Builds the card of a plugin or a theme, with the same keys as Discord's card of a server template.
 * Colors that the palette lacks are left out, and the chat uses its own.
 */
export function buildCard(
    info: CardInfo,
    action: CardAction,
    palette: EmbedPalette,
    texts: CardTexts,
): NativeCard {
    const { baseColors, colors } = palette

    const card: NativeCard = {
        ...baseColors,
        headerText: texts.header,
        titleText: info.name,
        subtitle: texts.subtitle(info.version, info.author),
        thumbnailText: initialsOf(info.name),
        acceptLabelText: texts[action],
        embedCanBeTapped: true,
        canBeAccepted: true,
        type: GuildInviteType,
    }

    const optional = {
        headerColor: colors.headerColor,
        titleColor: colors.titleColor,
        subtitleColor: colors.subtitleColor,
        thumbnailBackgroundColor: colors.thumbnailBackgroundColor,
        acceptLabelColor: colors.acceptLabelGreenColor,
        acceptLabelBackgroundColor: colors.acceptLabelGreenBackgroundColor,
    }

    for (const [key, color] of Object.entries(optional))
        if (isColor(color)) card[key] = color

    return card
}

/** Compares two plugin versions by their numbers. A version without numbers counts as older. */
export function isNewerVersion(candidate: string, installed: string) {
    const numbers = (version: string) =>
        version
            .split('-')[0]!
            .split('.')
            .map(part => (/^\d+$/.test(part) ? Number(part) : Number.NaN))

    const a = numbers(candidate)
    const b = numbers(installed)
    if (a.some(Number.isNaN) || b.some(Number.isNaN)) return false

    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const diff = (a[i] ?? 0) - (b[i] ?? 0)
        if (diff) return diff > 0
    }

    return false
}

/**
 * Returns what the button does for a plugin that is installed in {@link installed}, or not at all.
 *
 * @param offered The version that the link is to.
 * @param hasUpdate Whether the plugin manager lists an update for the plugin. Without one its updates page
 * would have nothing to show, so the button opens the plugin.
 */
export function actionFor(
    offered: string,
    installed: string | undefined,
    hasUpdate: boolean,
): CardAction {
    if (installed === undefined) return 'install'
    return hasUpdate && isNewerVersion(offered, installed) ? 'update' : 'open'
}
