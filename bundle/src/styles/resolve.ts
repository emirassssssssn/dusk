/**
 * Turns the style of matched rules into React Native's style, for the theme and text direction that show.
 *
 * React Native lets a few keys win over the ones a sheet sets: logical sides (`marginStart`) over physical ones
 * (`marginLeft`), and aliases (`marginBlockStart`) over both. A rule should win, as in CSS, so each side a rule
 * sets also goes to the keys that would win over it.
 */

import { fadeHex } from './sheet/colors'
import { parseValue } from './sheet/parse'
import { readColor } from './sheet/properties'
import type { ColorValue, StyleValue } from './sheet/properties'

export interface ResolveContext {
    /** CSS color of one of Discord's semantic colors in the theme that shows, such as `BACKGROUND_BASE_LOW` */
    themeColor(name: string): string | undefined
    isRTL(): boolean
}

/** Keys for several sides or corners at once, with the keys for each one, which win over them */
const AllSides: Readonly<Record<string, readonly string[]>> = {
    marginHorizontal: ['marginLeft', 'marginRight'],
    marginVertical: ['marginTop', 'marginBottom'],
    paddingHorizontal: ['paddingLeft', 'paddingRight'],
    paddingVertical: ['paddingTop', 'paddingBottom'],
    borderRadius: [
        'borderTopLeftRadius',
        'borderTopRightRadius',
        'borderBottomRightRadius',
        'borderBottomLeftRadius',
    ],
    borderWidth: [
        'borderTopWidth',
        'borderRightWidth',
        'borderBottomWidth',
        'borderLeftWidth',
    ],
    borderColor: [
        'borderTopColor',
        'borderRightColor',
        'borderBottomColor',
        'borderLeftColor',
    ],
}

/** Physical keys with the keys that win over them, left to right and right to left */
const Winners: Readonly<
    Record<string, readonly [ltr: readonly string[], rtl: readonly string[]]>
> = {
    marginLeft: [
        ['marginStart', 'marginInlineStart'],
        ['marginEnd', 'marginInlineEnd'],
    ],
    marginRight: [
        ['marginEnd', 'marginInlineEnd'],
        ['marginStart', 'marginInlineStart'],
    ],
    marginTop: [['marginBlockStart'], ['marginBlockStart']],
    marginBottom: [['marginBlockEnd'], ['marginBlockEnd']],
    paddingLeft: [
        ['paddingStart', 'paddingInlineStart'],
        ['paddingEnd', 'paddingInlineEnd'],
    ],
    paddingRight: [
        ['paddingEnd', 'paddingInlineEnd'],
        ['paddingStart', 'paddingInlineStart'],
    ],
    paddingTop: [['paddingBlockStart'], ['paddingBlockStart']],
    paddingBottom: [['paddingBlockEnd'], ['paddingBlockEnd']],
    left: [
        ['start', 'insetInlineStart'],
        ['end', 'insetInlineEnd'],
    ],
    right: [
        ['end', 'insetInlineEnd'],
        ['start', 'insetInlineStart'],
    ],
    top: [['insetBlockStart'], ['insetBlockStart']],
    bottom: [['insetBlockEnd'], ['insetBlockEnd']],
    borderLeftWidth: [['borderStartWidth'], ['borderEndWidth']],
    borderRightWidth: [['borderEndWidth'], ['borderStartWidth']],
    borderLeftColor: [['borderStartColor'], ['borderEndColor']],
    borderRightColor: [['borderEndColor'], ['borderStartColor']],
    borderTopColor: [['borderBlockStartColor'], ['borderBlockStartColor']],
    borderBottomColor: [['borderBlockEndColor'], ['borderBlockEndColor']],
    borderTopLeftRadius: [
        ['borderTopStartRadius', 'borderStartStartRadius'],
        ['borderTopEndRadius', 'borderStartEndRadius'],
    ],
    borderTopRightRadius: [
        ['borderTopEndRadius', 'borderStartEndRadius'],
        ['borderTopStartRadius', 'borderStartStartRadius'],
    ],
    borderBottomLeftRadius: [
        ['borderBottomStartRadius', 'borderEndStartRadius'],
        ['borderBottomEndRadius', 'borderEndEndRadius'],
    ],
    borderBottomRightRadius: [
        ['borderBottomEndRadius', 'borderEndEndRadius'],
        ['borderBottomStartRadius', 'borderEndStartRadius'],
    ],
}

/** Reads a CSS color as `#rrggbbaa`, such as one that Discord's theme gives. */
export function readColorText(text: string): string | undefined {
    const nodes = parseValue(text)
    if (nodes?.length !== 1) return

    const color = readColor(nodes[0])
    return color?.kind === 'color' ? color.hex : undefined
}

export function resolveColor(
    color: ColorValue,
    context: ResolveContext,
): string | undefined {
    if (color.kind === 'color') return color.hex

    let text: string | undefined
    try {
        text = context.themeColor(color.name)
    } catch {
        return
    }
    if (typeof text !== 'string') return

    const hex = readColorText(text)
    if (!hex) return
    return color.alpha === 1 ? hex : fadeHex(hex, color.alpha)
}

const isColor = (value: StyleValue): value is ColorValue =>
    typeof value === 'object' && !Array.isArray(value)

/** Returns React Native's style for the style of matched rules. A theme color that can't be found is left out. */
export function resolveStyle(
    style: Readonly<Record<string, StyleValue>>,
    context: ResolveContext,
): Record<string, unknown> {
    const resolved: Record<string, unknown> = {}

    for (const [key, value] of Object.entries(style)) {
        if (!isColor(value)) {
            resolved[key] = value
            continue
        }

        const color = resolveColor(value, context)
        if (color !== undefined) resolved[key] = color
    }

    for (const [key, sides] of Object.entries(AllSides)) {
        if (!(key in resolved)) continue
        for (const side of sides)
            if (!(side in resolved)) resolved[side] = resolved[key]
    }

    const direction = context.isRTL() ? 1 : 0
    for (const key of Object.keys(resolved)) {
        const winners = Winners[key]?.[direction]
        if (!winners) continue
        for (const winner of winners)
            if (!(winner in style)) resolved[winner] = resolved[key]
    }

    return resolved
}
