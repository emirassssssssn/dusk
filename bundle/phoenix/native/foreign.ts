import { parseColor } from './color'
import { textProps } from './style'
import type { Props } from '../render/nodes'
import type { StyleObject } from './style'

/**
 * Styles of React Native, turned into props for the views that Phoenix draws itself.
 *
 * Such a view is not made here. The app sets the props on it, on top of what Phoenix gave it, see `docs/phoenix.md`.
 * So only what a view looks like goes over, never where it sits among its neighbors, which Phoenix decided with
 * props that a style has no word for. A side of `padding` or `margin` that the style leaves alone is `null`, and
 * the view keeps what it has there.
 */
export interface ForeignProps {
    /** For every kind of view. */
    box: Props
    /** More for the kinds that show text. */
    text: Props
    /** More for pictures. */
    image: Props
}

/** The props that the app takes for every kind of view. Keep in step with `StyleProp.kt`. */
const BoxNames = [
    'background',
    'opacity',
    'width',
    'height',
    'minWidth',
    'maxWidth',
    'minHeight',
    'maxHeight',
    'elevation',
    'rotation',
    'scaleX',
    'scaleY',
    'translateX',
    'translateY',
] as const

const TextNames = [
    'color',
    'fontSize',
    'fontWeight',
    'lineHeight',
    'lineHeightExact',
    'letterSpacing',
    'textAlign',
    'fontFamily',
] as const

const number = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? value : undefined

/** Left, top, right and bottom, each as the style gives it. Nothing when the style gives none. */
function sides(
    style: StyleObject,
    name: 'padding' | 'margin',
): (number | null)[] | undefined {
    const all = number(style[name])
    const horizontal = number(
        style[`${name}Horizontal`] ?? style[`${name}Inline`],
    )
    const vertical = number(style[`${name}Vertical`] ?? style[`${name}Block`])
    const side = (...values: unknown[]) => {
        for (const value of values) {
            const found = number(value)
            if (found !== undefined) return found
        }
        return null
    }

    const found = [
        side(style[`${name}Left`], style[`${name}Start`], horizontal, all),
        side(style[`${name}Top`], vertical, all),
        side(style[`${name}Right`], style[`${name}End`], horizontal, all),
        side(style[`${name}Bottom`], vertical, all),
    ]
    return found.some(value => value !== null) ? found : undefined
}

/** The value that all of [keys] share in the style, with [all] for the ones that the style leaves out. */
function shared<T>(
    style: StyleObject,
    all: string,
    keys: readonly string[],
    read: (value: unknown) => T | undefined,
): T | undefined {
    let found: T | undefined
    for (const key of keys) {
        const value = read(style[key] ?? style[all])
        if (value === undefined) return
        if (found !== undefined && value !== found) return
        found = value
    }
    return found
}

const Corners = [
    ['borderTopLeftRadius', 'radiusTopLeft'],
    ['borderTopRightRadius', 'radiusTopRight'],
    ['borderBottomLeftRadius', 'radiusBottomLeft'],
    ['borderBottomRightRadius', 'radiusBottomRight'],
] as const

const BorderSides = ['Top', 'Right', 'Bottom', 'Left'] as const

export function foreignProps(style: StyleObject): ForeignProps {
    // A view of Phoenix has no parent that React Native knows, so nothing here may depend on one
    const all = textProps(style, 'column')
    const box: Props = {}
    const text: Props = {}
    const image: Props = {}

    for (const name of BoxNames) if (name in all) box[name] = all[name]!
    for (const name of TextNames) if (name in all) text[name] = all[name]!

    for (const name of ['padding', 'margin'] as const) {
        const found = sides(style, name)
        if (found) box[name] = found
    }

    // One number for all corners also goes to each corner, so it wins over a corner of a rule before it
    const radius = shared(
        style,
        'borderRadius',
        Corners.map(([from]) => from),
        number,
    )
    if (radius !== undefined) box.radius = radius
    for (const [from, to] of Corners) {
        const corner = number(style[from] ?? style.borderRadius)
        if (corner !== undefined) box[to] = corner
    }

    // Phoenix draws one border around a view, so the sides have to agree
    const width = shared(
        style,
        'borderWidth',
        BorderSides.map(side => `border${side}Width`),
        number,
    )
    if (width !== undefined) box.borderWidth = width
    const color = shared(
        style,
        'borderColor',
        BorderSides.map(side => `border${side}Color`),
        parseColor,
    )
    if (color !== undefined) box.borderColor = color

    // Both ways, so a later rule can bring back what an earlier one hid
    if (typeof style.display === 'string') box.hidden = style.display === 'none'
    if (typeof style.overflow === 'string')
        box.clip = style.overflow === 'hidden'

    if (typeof style.fontStyle === 'string')
        text.italic = style.fontStyle === 'italic'
    if (typeof style.textDecorationLine === 'string') {
        text.underline = style.textDecorationLine.includes('underline')
        text.strike = style.textDecorationLine.includes('line-through')
    }

    const tint = parseColor(style.tintColor)
    if (tint !== undefined) image.tint = tint

    return { box, text, image }
}
