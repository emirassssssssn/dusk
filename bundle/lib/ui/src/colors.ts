import { Tokens } from '@duskcord/discord/common/tokens'
import { Stores } from '@duskcord/discord/flux'

/**
 * Resolves colors of the current theme by hand, for parts drawn next to the root of the app, outside of
 * everything Discord sets up for its own screens. A color that can't be found keeps its fallback.
 *
 * @param tokens Names of Discord's semantic colors, such as `TEXT_DEFAULT`.
 */
export function resolveThemeColors<K extends string>(
    tokens: Readonly<Record<K, string>>,
    fallback: Readonly<Record<K, string>>,
): Record<K, string> {
    const colors: Record<K, string> = { ...fallback }

    try {
        const theme = (Stores as { ThemeStore?: { theme: string } }).ThemeStore
            ?.theme
        const { colors: all, internal } = Tokens.default

        for (const name of Object.keys(tokens) as K[])
            try {
                const color = internal.resolveSemanticColor(
                    theme,
                    all[tokens[name]],
                )
                if (typeof color === 'string') colors[name] = color
            } catch {}
    } catch {}

    return colors
}
