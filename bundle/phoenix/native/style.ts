import { parseColor } from './color'
import type { Props, PropValue } from '../render/nodes'

/**
 * Styles of React Native, turned into the props of Phoenix's views.
 *
 * Phoenix lays its views out much like React Native does: a view puts its children in a row or a column, aligns them
 * across, spreads them along, and a child can take the space that is left. The names differ, and some things have no
 * counterpart. Those are left out.
 */

export type StyleObject = Record<string, unknown>
export type StyleInput =
    | StyleObject
    | StyleInput[]
    | null
    | undefined
    | false
    | 0
    | ''

export type Direction = 'row' | 'column'

/** Merges nested style lists into one object. Later entries win. */
export function flattenStyle(style: StyleInput): StyleObject {
    if (!style) return {}
    if (!Array.isArray(style)) return style

    const flat: StyleObject = {}
    for (const entry of style) Object.assign(flat, flattenStyle(entry))
    return flat
}

const number = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? value : undefined

function first(...values: unknown[]): number | undefined {
    for (const value of values) {
        const found = number(value)
        if (found !== undefined) return found
    }
}

/** Left, top, right and bottom of `padding` or `margin`, or nothing when the style sets none. */
function edges(
    style: StyleObject,
    name: 'padding' | 'margin',
): [number, number, number, number] | undefined {
    const all = style[name]
    const horizontal = style[`${name}Horizontal`] ?? style[`${name}Inline`]
    const vertical = style[`${name}Vertical`] ?? style[`${name}Block`]

    const left = first(
        style[`${name}Left`],
        style[`${name}Start`],
        horizontal,
        all,
    )
    const top = first(style[`${name}Top`], vertical, all)
    const right = first(
        style[`${name}Right`],
        style[`${name}End`],
        horizontal,
        all,
    )
    const bottom = first(style[`${name}Bottom`], vertical, all)

    if (
        left === undefined &&
        top === undefined &&
        right === undefined &&
        bottom === undefined
    )
        return
    return [left ?? 0, top ?? 0, right ?? 0, bottom ?? 0]
}

const Align: Record<string, string> = {
    'flex-start': 'start',
    start: 'start',
    center: 'center',
    'flex-end': 'end',
    end: 'end',
    stretch: 'stretch',
    baseline: 'baseline',
}

const Justify: Record<string, string> = {
    center: 'center',
    'flex-end': 'end',
    end: 'end',
    'space-between': 'between',
    // Phoenix has no counterpart. The children stay in the middle, as with one child.
    'space-around': 'center',
    'space-evenly': 'center',
}

/** A share of the parent, such as `48.5%`. */
const Share = /^\d+(\.\d+)?%$/

function size(props: Props, name: string, value: unknown) {
    const fixed = number(value)
    if (fixed !== undefined) props[name] = fixed
    else if (value === '100%') props[name] = 'fill'
    // Phoenix takes a width as a share of the parent in the same words. It takes no height like that.
    else if (name === 'width' && typeof value === 'string' && Share.test(value))
        props[name] = value
}

function color(props: Props, name: string, value: unknown) {
    const parsed = parseColor(value)
    if (parsed !== undefined) props[name] = parsed
}

/** A background that runs from one color into another, as Phoenix draws it. */
export interface Gradient {
    colors: number[]
    /** From top to bottom. Otherwise from left to right. */
    vertical: boolean
}

const GradientRun = /linear-gradient\(((?:[^()]|\([^()]*\))*)\)/g
const GradientAngle = /^(-?[\d.]+)(deg|grad|rad|turn)$/
const Turns: Record<string, number> = {
    deg: 1,
    grad: 0.9,
    rad: 180 / Math.PI,
    turn: 360,
}

/** Where a run of CSS points to, as steps to the right and down. Null if [text] is a color. */
function gradientAim(text: string): [right: number, down: number] | null {
    const angle = text.match(GradientAngle)
    if (angle) {
        // CSS counts from the top and clockwise: 90deg points to the right
        const turn = (Number(angle[1]) * Turns[angle[2]!]! * Math.PI) / 180
        return [Math.sin(turn), -Math.cos(turn)]
    }
    if (!text.startsWith('to ')) return null

    const words = text.split(/\s+/)
    return [
        Number(words.includes('right')) - Number(words.includes('left')),
        Number(words.includes('bottom')) - Number(words.includes('top')),
    ]
}

/**
 * Reads a background that CSS writes as `linear-gradient(45deg, red, blue)`.
 *
 * Phoenix draws one run per view, through a list of colors, from left to right or from top to bottom. So a run
 * takes the nearer one of the two, with its colors turned around where it points the other way. Of several runs on
 * top of each other, the first color of the first and the last color of the last remain, along the last one.
 */
export function gradientOf(value: unknown): Gradient | undefined {
    if (typeof value !== 'string') return

    const runs: Gradient[] = []
    for (const [, inside] of value.matchAll(GradientRun)) {
        const colors: number[] = []
        // CSS points down where a run says nothing else
        let aim: [number, number] = [0, 1]

        // Commas also sit inside `rgba(...)`
        for (const part of inside!.split(/,(?![^(]*\))/)) {
            const stop = part.trim().toLowerCase()
            const said = colors.length ? null : gradientAim(stop)
            if (said) {
                aim = said
                continue
            }

            // A stop may say where it lies, `red 40%`. Phoenix spreads the colors evenly.
            const parsed = parseColor(stop.replace(/\s+-?[\d.]+(%|px)$/, ''))
            if (parsed !== undefined) colors.push(parsed)
        }
        if (colors.length < 2) continue

        const [right, down] = aim
        const vertical = Math.abs(down) > Math.abs(right) + 1e-9
        if ((vertical ? down : right) < 0) colors.reverse()
        runs.push({ colors, vertical })
    }

    const first = runs[0]
    const last = runs[runs.length - 1]
    if (!first || !last) return
    if (first === last) return first

    return {
        colors: [first.colors[0]!, last.colors[last.colors.length - 1]!],
        vertical: last.vertical,
    }
}

/** What every kind of view takes: its size, its place in the parent, and how it looks. */
function boxProps(style: StyleObject, parent: Direction, props: Props) {
    size(props, 'width', style.width)
    size(props, 'height', style.height)

    for (const name of ['minWidth', 'maxWidth', 'minHeight', 'maxHeight']) {
        const value = number(style[name])
        if (value !== undefined) props[name] = value
    }

    const flex = first(style.flex, style.flexGrow)
    if (flex !== undefined && flex > 0) props.flex = flex
    else if ((number(style.flexShrink) ?? 0) > 0) props.shrink = true

    const padding = edges(style, 'padding')
    if (padding) props.padding = padding

    let margin = edges(style, 'margin')

    if (style.position === 'absolute') {
        // Phoenix places such a view by a corner of its parent and takes the distances from the margin
        const { top, bottom } = style
        const left = style.left ?? style.start
        const right = style.right ?? style.end

        props.absolute = true
        props.paddingBox = true
        props.gravity = `${top === undefined && bottom !== undefined ? 'bottom' : 'top'}|${
            left === undefined && right !== undefined ? 'end' : 'start'
        }`

        margin = [
            (margin?.[0] ?? 0) + (number(left) ?? 0),
            (margin?.[1] ?? 0) + (number(top) ?? 0),
            (margin?.[2] ?? 0) + (number(right) ?? 0),
            (margin?.[3] ?? 0) + (number(bottom) ?? 0),
        ]

        if (
            left !== undefined &&
            right !== undefined &&
            style.width === undefined
        )
            props.width = 'fill'
        if (
            top !== undefined &&
            bottom !== undefined &&
            style.height === undefined
        )
            props.height = 'fill'
    } else {
        // Across the parent's direction
        switch (style.alignSelf) {
            case 'stretch':
                props[parent === 'row' ? 'height' : 'width'] ??= 'fill'
                break
            case 'center':
                props.gravity = 'center'
                break
            case 'flex-start':
                props.gravity = parent === 'row' ? 'top' : 'start'
                break
            case 'flex-end':
                props.gravity = parent === 'row' ? 'bottom' : 'end'
                break
        }
    }

    if (margin) props.margin = margin

    color(props, 'background', style.backgroundColor)

    const run = gradientOf(
        style.experimental_backgroundImage ?? style.backgroundImage,
    )
    if (run) {
        props.backgroundGradient = run.colors
        if (run.vertical) props.backgroundGradientAxis = 'vertical'
    }

    const border = borderOf(style)
    color(props, 'borderColor', border.color)
    const [top] = border.widths
    if (border.widths.some(width => width !== top))
        props.borderSides = border.widths.map(width => width ?? 0)
    else if (top !== undefined) props.borderWidth = top

    const radius = number(style.borderRadius)
    if (radius !== undefined) props.radius = radius
    for (const [from, to] of [
        ['borderTopLeftRadius', 'radiusTopLeft'],
        ['borderTopRightRadius', 'radiusTopRight'],
        ['borderBottomLeftRadius', 'radiusBottomLeft'],
        ['borderBottomRightRadius', 'radiusBottomRight'],
    ] as const) {
        const corner = number(style[from])
        if (corner !== undefined) props[to] = corner
    }

    const opacity = number(style.opacity)
    if (opacity !== undefined) props.opacity = opacity

    if (style.overflow === 'hidden') props.clip = true
    if (style.display === 'none') props.hidden = true

    const touches = touching(style.pointerEvents)
    if (touches) props.pointerEvents = touches

    const elevation = number(style.elevation)
    if (elevation !== undefined) props.elevation = elevation

    if (Array.isArray(style.transform))
        for (const step of style.transform as Array<Record<string, unknown>>) {
            if (number(step.translateX) !== undefined)
                props.translateX = step.translateX as number
            if (number(step.translateY) !== undefined)
                props.translateY = step.translateY as number
            if (number(step.scale) !== undefined)
                props.scaleX = props.scaleY = step.scale as number
            if (number(step.scaleX) !== undefined)
                props.scaleX = step.scaleX as number
            if (number(step.scaleY) !== undefined)
                props.scaleY = step.scaleY as number
            if (typeof step.rotate === 'string') {
                const angle = Number.parseFloat(step.rotate)
                if (Number.isFinite(angle))
                    props.rotation = step.rotate.endsWith('rad')
                        ? (angle * 180) / Math.PI
                        : angle
            }
        }
}

/** The sides of a border in Phoenix's order, from the top on with the clock, each with the words of a style for it. */
const BorderSides = [
    ['Top', 'BlockStart'],
    ['Right', 'End'],
    ['Bottom', 'BlockEnd'],
    ['Left', 'Start'],
] as const

/**
 * The border that a style gives a view: the width of each side, if the style gives one, and the color. Phoenix has
 * one color for the whole border, so the first side that shows decides.
 */
export function borderOf(style: StyleObject): {
    widths: (number | undefined)[]
    color: unknown
} {
    const of = (names: readonly string[], what: 'Width' | 'Color') => {
        for (const name of names) {
            const value = style[`border${name}${what}`]
            if (value != null) return value
        }
        return style[`border${what}`]
    }

    const widths = BorderSides.map(names => number(of(names, 'Width')))
    const shown = widths.findIndex(width => width !== undefined && width > 0)
    return {
        widths,
        color: of(BorderSides[shown === -1 ? 0 : shown]!, 'Color'),
    }
}

/**
 * Whether a view and the views in it take touches, as React Native's `pointerEvents` says. Phoenix has the same
 * prop, and of its values it knows `none` and `box-only`.
 */
export function touching(value: unknown): string | undefined {
    return value === 'none' || value === 'box-only' ? value : undefined
}

/** The direction a view with this style puts its children in. */
export function directionOf(style: StyleObject): Direction {
    return style.flexDirection === 'row' ||
        style.flexDirection === 'row-reverse'
        ? 'row'
        : 'column'
}

/**
 * Whether a view with this style puts the children that don't fit on a next row. Phoenix has a kind of view for
 * that, `flow`, which takes the props of a plain view.
 */
export function wraps(style: StyleObject): boolean {
    return (
        (style.flexWrap === 'wrap' || style.flexWrap === 'wrap-reverse') &&
        directionOf(style) === 'row'
    )
}

/** Props of a view that holds other views. */
export function viewProps(style: StyleObject, parent: Direction): Props {
    const props: Props = {
        direction: directionOf(style),
        // React Native stretches children across unless told otherwise
        align: Align[style.alignItems as string] ?? 'stretch',
    }

    const justify = Justify[style.justifyContent as string]
    if (justify) props.justify = justify

    const gap = number(style.gap)
    const gapX = number(style.columnGap) ?? gap
    const gapY = number(style.rowGap) ?? gap
    if (gapX !== undefined && gapX === gapY) props.gap = gapX
    else if (wraps(style)) {
        // Both count where the children go on to a next row
        if (gapX !== undefined) props.gapX = gapX
        if (gapY !== undefined) props.gapY = gapY
    } else {
        // Only the gap along the direction matters for a single row or column
        const along = props.direction === 'row' ? gapX : gapY
        if (along !== undefined) props.gap = along
    }

    boxProps(style, parent, props)
    return props
}

/** Props of a view that holds no other views, such as an image. */
export function leafProps(style: StyleObject, parent: Direction): Props {
    const props: Props = {}
    boxProps(style, parent, props)
    return props
}

const Weights: Record<string, number> = { normal: 400, bold: 700 }

/** Props of a text. Styles of the texts around it come first, as they do in React Native. */
export function textProps(style: StyleObject, parent: Direction): Props {
    const props: Props = {}
    boxProps(style, parent, props)

    color(props, 'color', style.color)

    const fontSize = number(style.fontSize)
    if (fontSize !== undefined) props.fontSize = fontSize

    const { fontWeight } = style
    const weight =
        typeof fontWeight === 'number'
            ? fontWeight
            : (Weights[fontWeight as string] ?? Number(fontWeight))
    if (Number.isFinite(weight) && weight > 0) props.fontWeight = weight

    const lineHeight = number(style.lineHeight)
    if (lineHeight !== undefined) {
        props.lineHeight = lineHeight
        props.lineHeightExact = true
    }

    if (typeof style.textAlign === 'string' && style.textAlign !== 'auto')
        props.textAlign = style.textAlign
    if (
        typeof style.fontFamily === 'string' &&
        /mono|courier|code/i.test(style.fontFamily)
    )
        props.fontFamily = 'monospace'
    if (style.fontStyle === 'italic') props.italic = true
    if (typeof style.textDecorationLine === 'string') {
        if (style.textDecorationLine.includes('underline'))
            props.underline = true
        if (style.textDecorationLine.includes('line-through'))
            props.strike = true
    }

    const spacing = number(style.letterSpacing)
    if (spacing !== undefined) props.letterSpacing = spacing

    return props
}

/** Changes the letters the way `textTransform` asks. */
export function transformText(text: string, style: StyleObject): string {
    switch (style.textTransform) {
        case 'uppercase':
            return text.toUpperCase()
        case 'lowercase':
            return text.toLowerCase()
        case 'capitalize':
            return text.replace(/(^|\s)\S/g, letter => letter.toUpperCase())
        default:
            return text
    }
}

export type { Props, PropValue }
