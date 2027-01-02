import { isThemedColor } from '../../native/color'
import { Text as NativeText } from '../../native/components'
import { AsText } from '../../native/text'
import { semanticColor, semanticColorByAnyName } from '../tokens'

/**
 * Discord's kinds of text, such as `text-md/medium`, and the component that shows them.
 */

type AnyProps = Record<string, any>

interface Kind {
    fontSize: number
    lineHeight: number
    fontWeight: string
    fontFamily?: string
    textTransform?: string
    letterSpacing?: number
}

const Weights = {
    normal: '400',
    medium: '500',
    semibold: '600',
    bold: '700',
    extrabold: '800',
} as const

const Sizes: Record<string, Record<string, [size: number, line: number]>> = {
    heading: {
        xs: [12, 16],
        sm: [14, 18],
        md: [16, 20],
        lg: [20, 24],
        xl: [24, 30],
        xxl: [32, 38],
    },
    text: {
        xxs: [10, 12],
        xs: [12, 16],
        sm: [14, 18],
        md: [16, 20],
        lg: [20, 24],
    },
    body: { xs: [12, 16], sm: [14, 18], md: [16, 20], lg: [20, 24] },
}

export const TextStyleSheet: Record<string, Kind> = {}

for (const family in Sizes)
    for (const size in Sizes[family])
        for (const weight in Weights) {
            const [fontSize, lineHeight] = Sizes[family]![size]!
            TextStyleSheet[`${family}-${size}/${weight}`] = {
                fontSize,
                lineHeight,
                fontWeight: Weights[weight as keyof typeof Weights],
            }
        }

Object.assign(TextStyleSheet, {
    'display-xs': { fontSize: 16, lineHeight: 20, fontWeight: '700' },
    'display-sm': { fontSize: 20, lineHeight: 24, fontWeight: '700' },
    'display-md': { fontSize: 28, lineHeight: 34, fontWeight: '700' },
    'display-lg': { fontSize: 36, lineHeight: 42, fontWeight: '700' },
    eyebrow: {
        fontSize: 12,
        lineHeight: 16,
        fontWeight: '600',
        textTransform: 'uppercase',
        letterSpacing: 0.24,
    },
    code: {
        fontSize: 14,
        lineHeight: 18,
        fontWeight: '400',
        fontFamily: 'monospace',
    },
    'redesign/heading-18/bold': {
        fontSize: 18,
        lineHeight: 22,
        fontWeight: '700',
    },
    'redesign/heading-18/semibold': {
        fontSize: 18,
        lineHeight: 22,
        fontWeight: '600',
    },
} satisfies Record<string, Kind>)

for (const weight in Weights) {
    const fontWeight = Weights[weight as keyof typeof Weights]
    TextStyleSheet[`redesign/message-preview/${weight}`] = {
        fontSize: 14,
        lineHeight: 18,
        fontWeight,
    }
    TextStyleSheet[`redesign/channel-title/${weight}`] = {
        fontSize: 16,
        lineHeight: 20,
        fontWeight,
    }
    TextStyleSheet[`footnote/${weight}`] = {
        fontSize: 12,
        lineHeight: 16,
        fontWeight,
    }
    TextStyleSheet[`mono-md/${weight}`] = {
        fontSize: 14,
        lineHeight: 18,
        fontWeight,
        fontFamily: 'monospace',
    }
}

/** A color of Discord by its name, `text-muted` or `TEXT_MUTED`, or any color that React Native takes. */
export function colorOf(color: unknown, fallback = 'TEXT_DEFAULT'): unknown {
    if (color == null) return semanticColor(fallback)
    if (isThemedColor(color)) return color
    if (
        typeof color === 'string' &&
        /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(color) &&
        /[-_]/.test(color)
    )
        return semanticColorByAnyName(color)
    return color
}

/** The props of Discord's text as React Native's text takes them. */
function plain(props: AnyProps): AnyProps {
    const {
        variant = 'text-md/normal',
        color,
        lineClamp,
        style,
        tabularNumbers: _tabular,
        ...rest
    } = props

    return {
        ...rest,
        numberOfLines: lineClamp ?? rest.numberOfLines,
        style: [
            TextStyleSheet[variant as string] ??
                TextStyleSheet['text-md/normal'],
            { color: colorOf(color) },
            style,
        ],
    }
}

export const Text = Object.assign(
    (props: AnyProps) => <NativeText {...plain(props)} />,
    // Inside another text it is a part of that text
    { [AsText]: plain },
)
