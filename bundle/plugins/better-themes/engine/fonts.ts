/** Discord has one font for each weight, such as `ggsans-Semibold, NotoSans-Semibold`. */
const FontPattern = /^(ggsans|ggmono|NotoSans|SourceCodePro|ABCGinto\w*)-(\w+)/

const Weights: Readonly<Record<string, string>> = {
    Normal: '400',
    Medium: '500',
    Semibold: '600',
    Bold: '700',
    ExtraBold: '800',
    Black: '900',
}

export interface FontFamilies {
    family?: string
    codeFamily?: string
}

export interface FontStyle {
    fontFamily: string
    fontWeight?: string
    fontStyle?: 'italic' | 'normal'
}

/** The fonts of Discord that exist for a weight. The ones for code are only normal or bold. */
const TextVariants: readonly [weight: number, name: string][] = [
    [400, 'Normal'],
    [500, 'Medium'],
    [600, 'Semibold'],
    [700, 'Bold'],
    [800, 'ExtraBold'],
]
const CodeVariants: readonly [weight: number, name: string][] = [
    [400, 'Normal'],
    [700, 'Bold'],
]

const findVariant = (
    variants: readonly [weight: number, name: string][],
    weight: number,
) =>
    variants.reduce((best, next) =>
        Math.abs(next[0] - weight) < Math.abs(best[0] - weight) ? next : best,
    )[1]

/**
 * Makes a text bolder, thinner, or italic.
 *
 * Discord's fonts are a file for each weight. The fonts of the phone take a weight as a number.
 *
 * @param weight From `100` to `900`. Nothing keeps the one that the text has.
 * @returns Nothing for a font that has no other weights, such as the one of big headings.
 */
export function restyleFont(
    font: unknown,
    weight: string | undefined,
    isItalic: boolean | undefined,
): Partial<FontStyle> | undefined {
    if (typeof font !== 'string') return
    const [, name, variant] = FontPattern.exec(font) ?? []
    if (!name || !variant) {
        const style: Partial<FontStyle> = {}
        if (weight !== undefined) style.fontWeight = weight
        if (isItalic !== undefined)
            style.fontStyle = isItalic ? 'italic' : 'normal'
        return style
    }
    if (name.startsWith('ABCGinto')) return

    const isCode = name === 'ggmono' || name === 'SourceCodePro'
    const wasItalic = variant.endsWith('Italic')
    const next =
        (weight === undefined
            ? variant.replace(/Italic$/, '')
            : findVariant(
                  isCode ? CodeVariants : TextVariants,
                  Number(weight),
              )) +
        // The fonts for code have no italic letters
        ((isItalic ?? wasItalic) && !isCode ? 'Italic' : '')
    if (next === variant) return

    // Each font of the list has the same weights, such as "ggsans-Bold, NotoSans-Bold"
    return {
        fontFamily: font
            .split(',')
            .map(part => part.replace(/-\w+\s*$/, `-${next}`))
            .join(','),
    }
}

const Steps = TextVariants.map(([, name]) => name)

/**
 * Makes a text some steps bolder, or thinner for steps below 0.
 *
 * @param style What the text has now, which can be a font of Discord, or one of the phone with a weight.
 * @returns Nothing if it stays as it is.
 */
export function shiftWeight(
    style: { fontFamily?: unknown; fontWeight?: unknown },
    steps: number,
): Partial<FontStyle> | undefined {
    const { fontFamily, fontWeight } = style
    if (!steps || typeof fontFamily !== 'string') return
    const [, name, variant] = FontPattern.exec(fontFamily) ?? []
    if (!name || !variant) {
        // A font of the phone, which takes any weight
        const weight = Number(fontWeight === 'bold' ? 700 : (fontWeight ?? 400))
        if (!Number.isFinite(weight)) return
        const next = Math.min(900, Math.max(100, weight + steps * 100))
        return next === weight ? undefined : { fontWeight: `${next}` }
    }

    const at = Steps.indexOf(variant.replace(/Italic$/, ''))
    if (at < 0) return
    const next = Math.min(Steps.length - 1, Math.max(0, at + steps))
    const [weight] = TextVariants[next]!
    return restyleFont(fontFamily, `${weight}`, undefined)
}

/** The style for another font that is as bold as the one of Discord. */
export function replaceFont(
    font: unknown,
    { family, codeFamily }: FontFamilies,
): FontStyle | undefined {
    if (typeof font !== 'string') return
    const [, name, variant] = FontPattern.exec(font) ?? []
    if (!name || !variant) return

    const isCode = name === 'ggmono' || name === 'SourceCodePro'
    const fontFamily = isCode ? codeFamily : family
    if (!fontFamily) return

    const style: FontStyle = { fontFamily }
    // A font with a weight in its name has no others
    if (!/-\w+$/.test(fontFamily) || fontFamily.startsWith('sans-serif')) {
        const weight = Weights[variant.replace(/Italic$/, '')]
        if (weight) style.fontWeight = weight
    }
    if (variant.endsWith('Italic')) style.fontStyle = 'italic'
    return style
}
