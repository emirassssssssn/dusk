import type { Kind, NumberKind } from './style-props'

/**
 * What the values outside of `style` can be.
 *
 * The code and the pages of the plugin both check with these.
 */

const number = (min: number, max: number): NumberKind => ({
    type: 'number',
    min,
    max,
})
const part = (min: number, max: number): NumberKind => ({
    type: 'number',
    min,
    max,
    isPart: true,
})

const letterSpacing = number(-5, 10)

export const SizeKind = number(-1000, 5000)
export const CornerKind = number(0, 5000)

export const LayoutKinds = {
    spacing: part(0.25, 2),
    /** How thick lines around things are. Nothing takes them away. */
    borders: part(0, 3),
} as const

/** For all texts at once. */
export const TextKinds = {
    family: { type: 'font' },
    'code-family': { type: 'font' },
    scale: part(0.5, 2),
    'letter-spacing': letterSpacing,
    /** How high lines are, compared to what Discord has. */
    'line-spacing': part(0.8, 2),
    /** Steps that every text gets bolder, or thinner below 0. */
    boldness: number(-2, 2),
} as const satisfies Record<string, Kind>

/** How bold a text is, by the names that fonts use, and by their numbers. */
export const Weights: Readonly<Record<string, string>> = {
    thin: '100',
    light: '300',
    normal: '400',
    medium: '500',
    semibold: '600',
    bold: '700',
    extrabold: '800',
    // "black" is a color
    heavy: '900',
}

/** For one kind of text. */
export const VariantKinds = {
    size: number(4, 100),
    'line-height': number(4, 200),
    'letter-spacing': letterSpacing,
    family: { type: 'font' },
    weight: {
        type: 'word',
        words: [
            ...Object.keys(Weights),
            ...[100, 200, 300, 400, 500, 600, 700, 800, 900].map(String),
        ],
    },
} as const satisfies Record<string, Kind>

export const IconKinds = {
    scale: part(0.1, 5),
    rotate: number(-360, 360),
    opacity: part(0, 1),
} as const

export const ChatKinds = {
    dim: part(0, 1),
    blur: number(0, 100),
    tint: { type: 'color' },
} as const satisfies Record<string, Kind>
