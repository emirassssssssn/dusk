// The colors of a card while Discord's own color function is not loaded yet.
// Same rules as Discord's `getEmbedThemeColors`, read from Discord 352.6 and 360.9.
// Nothing here draws, so it runs in tests as it is.

import type { EmbedPalette } from './card'

/** Where the colors come from. Discord's tokens in the app, plain tables in tests. */
export interface ColorSource {
    /** Returns the color of a theme token as text, or nothing where Discord lacks it. */
    token(name: string): string | undefined
    /** Returns one of Discord's fixed colors as text, or nothing where Discord lacks it. */
    raw(name: string): string | undefined
    /** Returns a color text as the whole number that the chat reads, or nothing if it is no color. */
    toNumber(color: string): number | undefined
}

/** Radius of the picture of a card, as Discord sets it for every card. */
export const ThumbnailCornerRadius = 15

/**
 * Returns {@link color} with {@link opacity}, like Discord's `hexWithOpacity`.
 * Only for the `#rgb` and `#rrggbb` forms, which Discord's fixed colors have.
 */
export function withOpacity(color: string, opacity: number) {
    let hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)?.[1]
    if (!hex) return

    if (hex.length === 3) hex = Array.from(hex, digit => digit + digit).join('')

    const alpha = Math.round(Math.min(Math.max(opacity, 0), 1) * 255)
    return `#${hex}${alpha.toString(16).padStart(2, '0')}`
}

/**
 * Builds the colors of a card for a dark or a light theme.
 * A color that Discord lacks becomes a fixed one close to Discord's own themes.
 *
 * @returns Nothing if the colors that the chat can't do without can't be made.
 */
export function makePalette(
    isDark: boolean,
    source: ColorSource,
): EmbedPalette | undefined {
    const toNumber = (color: string | undefined) =>
        color === undefined ? undefined : source.toNumber(color)

    /** The first of {@link colors} that is a color, else the fixed color of the theme. */
    const pick = (
        colors: (string | undefined)[],
        dark: string,
        light: string,
    ) => {
        for (const color of colors) {
            const value = toNumber(color)
            if (value !== undefined) return value
        }

        return toNumber(isDark ? dark : light)
    }

    const tokens = (...names: string[]) => names.map(name => source.token(name))

    const raw = (name: string, opacity?: number) => {
        const color = source.raw(name)
        return color === undefined || opacity === undefined
            ? color
            : withOpacity(color, opacity)
    }

    const backgroundColor = pick(
        tokens('MOBILE_EMBED_BACKGROUND_DEFAULT'),
        '#2b2d31',
        '#f2f3f5',
    )
    const borderColor = pick(
        [isDark ? raw('WHITE', 0.06) : raw('PRIMARY_860', 0.08)],
        '#ffffff0f',
        '#06060714',
    )
    const subtle = pick(
        tokens('TEXT_SUBTLE', 'TEXT_MUTED'),
        '#b5bac1',
        '#4e5058',
    )

    if (
        backgroundColor === undefined ||
        borderColor === undefined ||
        subtle === undefined
    )
        return

    return {
        baseColors: {
            backgroundColor,
            borderColor,
            headerColor: subtle,
            thumbnailCornerRadius: ThumbnailCornerRadius,
        },
        colors: {
            headerColor: subtle,
            subtitleColor: subtle,
            titleColor: pick(
                tokens('MOBILE_TEXT_HEADING_PRIMARY', 'TEXT_DEFAULT'),
                '#f2f3f5',
                '#060607',
            ),
            acceptLabelGreenBackgroundColor: pick(
                tokens('CONTROL_CONNECTED_BACKGROUND_DEFAULT'),
                '#248046',
                '#248046',
            ),
            acceptLabelGreenColor: pick([raw('WHITE')], '#ffffff', '#ffffff'),
            thumbnailBackgroundColor: pick(
                [isDark ? raw('PRIMARY_600') : raw('PRIMARY_200', 0.3)],
                '#4e5058',
                '#e3e5e84d',
            ),
        },
    }
}
