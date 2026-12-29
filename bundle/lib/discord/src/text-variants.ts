/**
 * Discord renames its kinds of text from time to time. In 360.9 its new design replaced the old ones:
 * `text-md/medium` became `body-md/medium`, `text-xxs/*` became `footnote/*`, the `experimental/` names lost their prefix,
 * and the bold weights, `eyebrow`, `code`, and the `redesign/` kinds are gone.
 *
 * Duskcord and its plugins name the kinds of Discord 352. Without them, a text loses its size, and reading a kind
 * such as `TextStyleSheet['text-md/semibold'].lineHeight` throws. So every kind that this Discord doesn't have gets
 * the one of this Discord that looks closest, and the new names work with an older Discord the same way.
 * Kinds that Discord has stay as they are.
 */

type Styles = Record<string, unknown>

type Weight = 'normal' | 'medium' | 'semibold' | 'bold' | 'extrabold'

const Weights: Weight[] = ['normal', 'medium', 'semibold', 'bold', 'extrabold']

/** The weights to try in place of a weight, the closest first. Discord's new kinds have no bold ones. */
const CloseWeights: Record<Weight, Weight[]> = {
    normal: ['normal', 'medium'],
    medium: ['medium', 'normal', 'semibold'],
    semibold: ['semibold', 'medium', 'bold'],
    bold: ['bold', 'semibold', 'extrabold'],
    extrabold: ['extrabold', 'bold', 'semibold'],
}

const Experimental = 'experimental/'

/** The kinds of text of Discord 352 and 360, all of which Duskcord can be asked for. */
export const KnownTextVariants: readonly string[] = [
    ...['sm', 'md', 'lg', 'xl', 'xxl'].flatMap(size =>
        Weights.map(weight => `heading-${size}/${weight}`),
    ),
    ...['xxs', 'xs', 'sm', 'md', 'lg'].flatMap(size =>
        Weights.slice(0, 4).map(weight => `text-${size}/${weight}`),
    ),
    ...Weights.map(weight => `heading-deprecated-12/${weight}`),
    ...['medium', 'semibold', 'bold'].map(
        weight => `redesign/heading-18/${weight}`,
    ),
    ...['message-preview', 'channel-title'].flatMap(kind =>
        Weights.slice(0, 4).map(weight => `redesign/${kind}/${weight}`),
    ),
    'eyebrow',
    'code',
    ...['sm', 'md', 'lg'].map(size => `display-${size}`),
    ...['xs', 'sm', 'md', 'lg'].map(size => `nitro-${size}`),
    // The kinds of the new design, with and without the prefix that they had while they were new
    ...[
        ...['xs', 'sm', 'md', 'lg', 'xl', 'xxl'].flatMap(size =>
            ['medium', 'semibold'].map(weight => `heading-${size}/${weight}`),
        ),
        ...['xs', 'sm', 'md', 'lg'].flatMap(size =>
            ['normal', 'medium', 'semibold'].map(
                weight => `body-${size}/${weight}`,
            ),
        ),
        ...['normal', 'medium', 'semibold'].map(weight => `footnote/${weight}`),
        'mono-md/normal',
        'mono-md/bold',
        ...['xs', 'sm', 'md', 'lg'].flatMap(size => [
            `display-${size}`,
            `nitro-${size}`,
        ]),
    ].flatMap(name => [name, Experimental + name]),
].filter((name, index, all) => all.indexOf(name) === index)

/** The kinds that can stand in for [name], the closest first. */
export function textVariantStandIns(name: string): string[] {
    const standIns: string[] = []
    const add = (family: string, weight: Weight) => {
        for (const close of CloseWeights[weight]) {
            standIns.push(
                `${family}/${close}`,
                `${Experimental}${family}/${close}`,
            )
        }
    }

    // The same kind with or without the prefix of the new design
    if (name.startsWith(Experimental))
        standIns.push(name.slice(Experimental.length))
    else standIns.push(Experimental + name)

    const [family, weight] = splitWeight(name)
    if (weight) {
        let match: RegExpMatchArray | null
        if ((match = family.match(/^text-(xxs|xs|sm|md|lg)$/)))
            add(match[1] === 'xxs' ? 'footnote' : `body-${match[1]}`, weight)
        else if (/^heading-(xs|sm|md|lg|xl|xxl)$/.test(family))
            add(family, weight)
        else if (family === 'heading-deprecated-12') add('body-xs', weight)
        else if (family === 'redesign/heading-18') add('heading-md', weight)
        else if (
            family === 'redesign/message-preview' ||
            family === 'redesign/channel-title'
        )
            add('body-md', weight)
    } else if (name === 'eyebrow') add('body-xs', 'semibold')
    else if (name === 'code') add('mono-md', 'bold')

    return standIns.filter(standIn => standIn !== name)
}

function splitWeight(name: string): [family: string, weight?: Weight] {
    const slash = name.lastIndexOf('/')
    const weight = name.slice(slash + 1) as Weight
    return slash > 0 && Weights.includes(weight)
        ? [name.slice(0, slash), weight]
        : [name]
}

/**
 * Gives [styles], Discord's `TextStyleSheet`, every known kind of text that it doesn't have, as the closest kind that
 * it has. Returns the names that were added, with the kind that each one is.
 */
export function addTextVariantStandIns(styles: Styles): Map<string, string> {
    const added = new Map<string, string>()
    if (!styles || typeof styles !== 'object' || !Object.isExtensible(styles))
        return added

    for (const name of KnownTextVariants) {
        if (styles[name] !== undefined) continue
        const standIn = textVariantStandIns(name).find(
            candidate =>
                styles[candidate] !== undefined && !added.has(candidate),
        )
        if (!standIn) continue

        const style = styles[standIn]
        try {
            // An eyebrow is a small title in capitals
            styles[name] =
                name === 'eyebrow' && style && typeof style === 'object'
                    ? { ...style, textTransform: 'uppercase' }
                    : style
            added.set(name, standIn)
        } catch {}
    }

    return added
}
