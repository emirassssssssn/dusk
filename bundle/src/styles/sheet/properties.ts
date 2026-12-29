/**
 * Properties that style sheets know, and how each value becomes React Native's style.
 *
 * Names and values follow CSS where React Native has the same thing. A few names exist only for messages in the
 * chat, which Discord draws natively from a handful of colors.
 */

import { fadeHex, hexColor, hslToRgb, namedColor, rgbaHex } from './colors'
import type { ValueNode } from './parse'

export type ColorValue =
    | { kind: 'color'; hex: string }
    /** One of Discord's semantic colors, resolved for the theme that shows */
    | { kind: 'theme'; name: string; alpha: number }

export type TransformValue = Record<string, number | string>[]

export type StyleValue = number | string | ColorValue | TransformValue

/** Numbers past this are left out. No style needs them, and React Native turns some into ones it can't draw. */
export const MaxNumber = 1_000_000

/** Range of `z-index`, which keeps parts of the app below what Duskcord draws above it. */
export const MaxZIndex = 10_000

/** Most `elevation`, which keeps parts of the app below what Duskcord draws above it. */
export const MaxElevation = 1_000

const isSafeNumber = (value: number) =>
    Number.isFinite(value) && Math.abs(value) <= MaxNumber

/** What a property takes, to explain a value that it can't take. */
export type Expectation =
    | { kind: 'color' }
    | { kind: 'length'; percent: boolean; auto: boolean; negative: boolean }
    | { kind: 'number'; min?: number; max?: number; integer?: boolean }
    | { kind: 'opacity' }
    | { kind: 'keywords'; words: readonly string[] }
    | { kind: 'box'; percent: boolean; auto: boolean; negative: boolean }
    | { kind: 'corners' }
    | { kind: 'border' }
    | { kind: 'transform' }
    | { kind: 'font-family' }
    | { kind: 'font-weight' }
    | { kind: 'ratio' }

export type PropertyScope = 'view' | 'message'

export interface PropertySpec {
    scope: PropertyScope
    expects: Expectation
    /** Returns the style keys that the value sets, or `undefined` for a value the property can't take. */
    read(value: readonly ValueNode[]): Record<string, StyleValue> | undefined
}

/// VALUES

const ThemeNamePattern = /^[A-Za-z][A-Za-z0-9_-]{0,79}$/

const isIdent = (node: ValueNode | undefined, word?: string): boolean =>
    node?.kind === 'ident' &&
    (word === undefined || node.value.toLowerCase() === word)

/** Splits nodes at commas and slashes, which separate the arguments of a function. */
function splitArgs(args: readonly ValueNode[]) {
    const values: ValueNode[] = []
    const separators: ('comma' | 'slash')[] = []
    let expectValue = true

    for (const node of args) {
        if (node.kind === 'comma' || node.kind === 'slash') {
            if (expectValue) return
            separators.push(node.kind)
            expectValue = true
            continue
        }
        values.push(node)
        expectValue = false
    }
    if (expectValue && values.length) return

    return { values, separators }
}

const isPlainNumber = (node: ValueNode | undefined) =>
    node?.kind === 'number' && node.unit === '' && isSafeNumber(node.value)

/** A number, or a percentage of {@link whole}. */
function readFraction(node: ValueNode | undefined, whole: number) {
    if (node?.kind !== 'number' || !isSafeNumber(node.value)) return
    if (node.unit === '') return node.value
    if (node.unit === '%') return (node.value / 100) * whole
}

/** Returns an angle in degrees. */
function readAngle(node: ValueNode | undefined): number | undefined {
    if (node?.kind !== 'number' || !isSafeNumber(node.value)) return
    switch (node.unit) {
        case 'deg':
            return node.value
        case 'rad':
            return (node.value * 180) / Math.PI
        case 'turn':
            return node.value * 360
        case 'grad':
            return node.value * 0.9
        case '':
            return node.value === 0 ? 0 : undefined
    }
}

/**
 * Whether the arguments of `rgb()` or `hsl()` have one of the forms of CSS: three values and an alpha with
 * commas between them, or three values parted by spaces and an alpha after a slash.
 */
function hasColorForm(
    values: readonly ValueNode[],
    separators: readonly ('comma' | 'slash')[],
) {
    if (values.length !== 3 && values.length !== 4) return false

    if (
        separators.length &&
        separators.every(separator => separator === 'comma')
    )
        return separators.length === values.length - 1

    return values.length === 3
        ? separators.length === 0
        : separators.length === 1 && separators[0] === 'slash'
}

function readRgb(args: readonly ValueNode[]): string | undefined {
    const split = splitArgs(args)
    if (!split) return

    const { values, separators } = split
    if (!hasColorForm(values, separators)) return

    const channels = values.slice(0, 3)
    const alphaNode = values[3]

    const rgb = channels.map(node => readFraction(node, 255))
    if (rgb.some(value => value === undefined)) return

    const alpha = alphaNode ? readFraction(alphaNode, 1) : 1
    if (alpha === undefined) return

    return rgbaHex(rgb[0]!, rgb[1]!, rgb[2]!, Math.min(1, Math.max(0, alpha)))
}

function readHsl(args: readonly ValueNode[]): string | undefined {
    const split = splitArgs(args)
    if (!split) return

    const { values, separators } = split
    if (!hasColorForm(values, separators)) return

    const [hueNode, saturationNode, lightnessNode, alphaNode] = values
    const hue =
        hueNode?.kind === 'number' && hueNode.unit === ''
            ? hueNode.value
            : readAngle(hueNode)
    if (hue === undefined || !Number.isFinite(hue)) return

    if (saturationNode?.kind !== 'number' || saturationNode.unit !== '%') return
    if (lightnessNode?.kind !== 'number' || lightnessNode.unit !== '%') return

    const alpha = alphaNode ? readFraction(alphaNode, 1) : 1
    if (alpha === undefined) return

    const [r, g, b] = hslToRgb(
        hue,
        saturationNode.value / 100,
        lightnessNode.value / 100,
    )
    return rgbaHex(r, g, b, Math.min(1, Math.max(0, alpha)))
}

/** Reads a color: `#5865f2`, `red`, `rgb()`, `hsl()` or `theme(TEXT_DEFAULT)`. */
export function readColor(node: ValueNode | undefined): ColorValue | undefined {
    if (!node) return

    let hex: string | undefined
    switch (node.kind) {
        case 'hash':
            hex = hexColor(node.value)
            break
        case 'ident':
            hex = namedColor(node.value)
            break
        case 'function':
            switch (node.name) {
                case 'rgb':
                case 'rgba':
                    hex = readRgb(node.args)
                    break
                case 'hsl':
                case 'hsla':
                    hex = readHsl(node.args)
                    break
                case 'theme':
                    return readThemeColor(node.args)
            }
    }

    return hex ? { kind: 'color', hex } : undefined
}

/** `theme(text-default)` or `theme(TEXT_DEFAULT, 50%)`: a color of Discord's theme, with a share of its alpha. */
function readThemeColor(args: readonly ValueNode[]): ColorValue | undefined {
    const split = splitArgs(args)
    if (!split) return

    const { values, separators } = split
    if (separators.some(separator => separator !== 'comma')) return
    if (values.length !== 1 && values.length !== 2) return

    const [nameNode, alphaNode] = values
    if (nameNode?.kind !== 'ident' || !ThemeNamePattern.test(nameNode.value))
        return

    const alpha = alphaNode ? readFraction(alphaNode, 1) : 1
    if (alpha === undefined || alpha < 0 || alpha > 1) return

    return {
        kind: 'theme',
        name: nameNode.value.replace(/-/g, '_').toUpperCase(),
        alpha,
    }
}

/** Returns a color with its alpha multiplied by {@link factor}. */
export function fadeColor(color: ColorValue, factor: number): ColorValue {
    return color.kind === 'color'
        ? { kind: 'color', hex: fadeHex(color.hex, factor) }
        : { ...color, alpha: color.alpha * factor }
}

interface LengthOptions {
    percent: boolean
    auto: boolean
    negative: boolean
}

function readLength(
    node: ValueNode | undefined,
    options: LengthOptions,
): number | string | undefined {
    if (!node) return
    if (isIdent(node, 'auto')) return options.auto ? 'auto' : undefined
    if (node.kind !== 'number' || !isSafeNumber(node.value)) return
    if (node.value < 0 && !options.negative) return

    if (node.unit === '' || node.unit === 'px' || node.unit === 'dp')
        return node.value
    if (node.unit === '%' && options.percent) return `${node.value}%`
}

/** Values of 1 to 4 sides or corners, in the order CSS gives them. */
function spread<T>(values: readonly T[]): [T, T, T, T] | undefined {
    switch (values.length) {
        case 1:
            return [values[0]!, values[0]!, values[0]!, values[0]!]
        case 2:
            return [values[0]!, values[1]!, values[0]!, values[1]!]
        case 3:
            return [values[0]!, values[1]!, values[2]!, values[1]!]
        case 4:
            return [values[0]!, values[1]!, values[2]!, values[3]!]
    }
}

/// MAKERS

const single =
    (read: (node: ValueNode) => StyleValue | undefined, ...keys: string[]) =>
    (value: readonly ValueNode[]) => {
        if (value.length !== 1) return
        const result = read(value[0]!)
        if (result === undefined) return

        const values: Record<string, StyleValue> = {}
        for (const key of keys) values[key] = result
        return values
    }

function length(key: string, options: LengthOptions): PropertySpec {
    return {
        scope: 'view',
        expects: { kind: 'length', ...options },
        read: single(node => readLength(node, options), key),
    }
}

const Size: LengthOptions = { percent: true, auto: true, negative: false }
const Limit: LengthOptions = { percent: true, auto: false, negative: false }
const Offset: LengthOptions = { percent: true, auto: true, negative: true }
const Margin: LengthOptions = { percent: true, auto: true, negative: true }
const Padding: LengthOptions = { percent: true, auto: false, negative: false }
const Thickness: LengthOptions = {
    percent: false,
    auto: false,
    negative: false,
}
const Radius: LengthOptions = { percent: true, auto: false, negative: false }
const TextSize: LengthOptions = { percent: false, auto: false, negative: false }
const Spacing: LengthOptions = { percent: false, auto: false, negative: true }

/** `margin` and `padding`: 1 to 4 sides, as CSS gives them. */
function box(prefix: string, options: LengthOptions): PropertySpec {
    return {
        scope: 'view',
        expects: { kind: 'box', ...options },
        read(value) {
            const lengths = value.map(node => readLength(node, options))
            if (lengths.some(length => length === undefined)) return

            const sides = spread(lengths as (number | string)[])
            if (!sides) return

            return {
                [`${prefix}Top`]: sides[0],
                [`${prefix}Right`]: sides[1],
                [`${prefix}Bottom`]: sides[2],
                [`${prefix}Left`]: sides[3],
            }
        },
    }
}

function number(
    key: string,
    limits: { min?: number; max?: number; integer?: boolean } = {},
): PropertySpec {
    return {
        scope: 'view',
        expects: { kind: 'number', ...limits },
        read: single(node => {
            if (!isPlainNumber(node)) return
            const { value } = node as { value: number }
            if (limits.integer && !Number.isInteger(value)) return
            if (limits.min !== undefined && value < limits.min) return
            if (limits.max !== undefined && value > limits.max) return
            return value
        }, key),
    }
}

function keywords(
    key: string,
    words: readonly string[],
    rename: Readonly<Record<string, string>> = {},
): PropertySpec {
    return {
        scope: 'view',
        expects: { kind: 'keywords', words },
        read: single(node => {
            if (node.kind !== 'ident') return
            const word = node.value.toLowerCase()
            if (!words.includes(word)) return
            return rename[word] ?? word
        }, key),
    }
}

function color(scope: PropertyScope, ...keys: string[]): PropertySpec {
    return {
        scope,
        expects: { kind: 'color' },
        read: single(readColor, ...keys),
    }
}

const opacity = (scope: PropertyScope, key: string): PropertySpec => ({
    scope,
    expects: { kind: 'opacity' },
    read: single(node => {
        const value = readFraction(node, 1)
        if (value === undefined || value < 0 || value > 1) return
        return value
    }, key),
})

/** `border-radius`: 1 to 4 corners, as CSS gives them. */
const corners: PropertySpec = {
    scope: 'view',
    expects: { kind: 'corners' },
    read(value): Record<string, StyleValue> | undefined {
        const radii = value.map(node => readLength(node, Radius))
        if (radii.some(radius => radius === undefined)) return

        if (radii.length === 1) return { borderRadius: radii[0]! }

        const all = spread(radii as (number | string)[])
        if (!all) return

        return {
            borderTopLeftRadius: all[0],
            borderTopRightRadius: all[1],
            borderBottomRightRadius: all[2],
            borderBottomLeftRadius: all[3],
        }
    },
}

/** `border-width` and `border-color`: one for all sides, or 2 to 4 sides. */
function sides(
    key: 'Width' | 'Color',
    read: (node: ValueNode) => StyleValue | undefined,
): PropertySpec {
    return {
        scope: 'view',
        expects:
            key === 'Width' ? { kind: 'box', ...Thickness } : { kind: 'color' },
        read(value) {
            const values = value.map(read)
            if (values.some(item => item === undefined)) return

            if (values.length === 1) return { [`border${key}`]: values[0]! }

            const all = spread(values as StyleValue[])
            if (!all) return

            return {
                [`borderTop${key}`]: all[0],
                [`borderRight${key}`]: all[1],
                [`borderBottom${key}`]: all[2],
                [`borderLeft${key}`]: all[3],
            }
        },
    }
}

const BorderStyles = ['solid', 'dotted', 'dashed'] as const

/** `border: 1 solid red`, its parts in any order. */
const border: PropertySpec = {
    scope: 'view',
    expects: { kind: 'border' },
    read(value) {
        if (!value.length || value.length > 3) return

        const style: Record<string, StyleValue> = {}
        for (const node of value) {
            const width = readLength(node, Thickness)
            if (typeof width === 'number' && style.borderWidth === undefined) {
                style.borderWidth = width
                continue
            }
            if (
                node.kind === 'ident' &&
                BorderStyles.includes(node.value.toLowerCase() as never) &&
                style.borderStyle === undefined
            ) {
                style.borderStyle = node.value.toLowerCase()
                continue
            }
            const found = readColor(node)
            if (found && style.borderColor === undefined) {
                style.borderColor = found
                continue
            }
            return
        }

        return style
    },
}

const TransformFunctions: Readonly<
    Record<string, (args: ValueNode[]) => TransformValue | undefined>
> = {
    scale: (args): TransformValue | undefined => {
        const [x, y] = args.map(node => readFraction(node, 1))
        if (x === undefined || args.length > 2) return
        if (args.length === 2)
            return y === undefined ? undefined : [{ scaleX: x }, { scaleY: y }]
        return [{ scale: x }]
    },
    scalex: args => scalar(args, 'scaleX'),
    scaley: args => scalar(args, 'scaleY'),
    rotate: args => angle(args, 'rotate'),
    rotatex: args => angle(args, 'rotateX'),
    rotatey: args => angle(args, 'rotateY'),
    rotatez: args => angle(args, 'rotateZ'),
    skewx: args => angle(args, 'skewX'),
    skewy: args => angle(args, 'skewY'),
    translate: (args): TransformValue | undefined => {
        if (args.length !== 1 && args.length !== 2) return
        const [x, y] = args.map(node => readLength(node, Translation))
        if (x === undefined || (args.length === 2 && y === undefined)) return
        return args.length === 2
            ? [{ translateX: x }, { translateY: y! }]
            : [{ translateX: x }]
    },
    translatex: args => shift(args, 'translateX'),
    translatey: args => shift(args, 'translateY'),
}

const Translation: LengthOptions = {
    percent: true,
    auto: false,
    negative: true,
}

function scalar(args: ValueNode[], key: string): TransformValue | undefined {
    const value = args.length === 1 ? readFraction(args[0], 1) : undefined
    return value === undefined ? undefined : [{ [key]: value }]
}

function angle(args: ValueNode[], key: string): TransformValue | undefined {
    const value = args.length === 1 ? readAngle(args[0]) : undefined
    return value === undefined ? undefined : [{ [key]: `${value}deg` }]
}

function shift(args: ValueNode[], key: string): TransformValue | undefined {
    const value =
        args.length === 1 ? readLength(args[0], Translation) : undefined
    return value === undefined ? undefined : [{ [key]: value }]
}

const transform: PropertySpec = {
    scope: 'view',
    expects: { kind: 'transform' },
    read(value) {
        if (value.length === 1 && isIdent(value[0], 'none'))
            return { transform: [] }

        const list: TransformValue = []
        for (const node of value) {
            if (node.kind !== 'function') return
            const split = splitArgs(node.args)
            if (
                !split ||
                split.separators.some(separator => separator !== 'comma')
            )
                return

            const items = TransformFunctions[node.name]?.(split.values)
            if (!items) return
            list.push(...items)
        }

        return list.length ? { transform: list } : undefined
    },
}

const fontFamily: PropertySpec = {
    scope: 'view',
    expects: { kind: 'font-family' },
    read(value) {
        if (value.length !== 1) return
        const [node] = value
        if (node?.kind === 'string' && node.value.trim())
            return { fontFamily: node.value.trim() }
        if (node?.kind === 'ident') return { fontFamily: node.value }
    },
}

const fontWeight: PropertySpec = {
    scope: 'view',
    expects: { kind: 'font-weight' },
    read: single(node => {
        if (isIdent(node, 'normal')) return 'normal'
        if (isIdent(node, 'bold')) return 'bold'
        if (
            isPlainNumber(node) &&
            (node as { value: number }).value >= 100 &&
            (node as { value: number }).value <= 900 &&
            (node as { value: number }).value % 100 === 0
        )
            return String((node as { value: number }).value)
    }, 'fontWeight'),
}

const aspectRatio: PropertySpec = {
    scope: 'view',
    expects: { kind: 'ratio' },
    read(value) {
        const [a, slash, b] = value
        if (
            value.length === 1 &&
            isPlainNumber(a) &&
            (a as { value: number }).value > 0
        )
            return { aspectRatio: (a as { value: number }).value }
        if (
            value.length === 3 &&
            slash?.kind === 'slash' &&
            isPlainNumber(a) &&
            isPlainNumber(b) &&
            (a as { value: number }).value > 0 &&
            (b as { value: number }).value > 0
        )
            return {
                aspectRatio:
                    (a as { value: number }).value /
                    (b as { value: number }).value,
            }
    },
}

const TextDecorations = ['none', 'underline', 'line-through'] as const

const textDecorationLine: PropertySpec = {
    scope: 'view',
    expects: {
        kind: 'keywords',
        words: [...TextDecorations, 'underline line-through'],
    },
    read(value) {
        const words = value.map(node =>
            node.kind === 'ident' ? node.value.toLowerCase() : '',
        )
        if (words.length === 1 && TextDecorations.includes(words[0] as never))
            return { textDecorationLine: words[0]! }
        if (
            words.length === 2 &&
            words.includes('underline') &&
            words.includes('line-through')
        )
            return { textDecorationLine: 'underline line-through' }
    },
}

/** `gap`: one for rows and columns, or rows then columns. */
const gap: PropertySpec = {
    scope: 'view',
    expects: { kind: 'length', ...Limit },
    read(value) {
        const lengths = value.map(node => readLength(node, Limit))
        if (!lengths.length || lengths.length > 2) return
        if (lengths.some(length => length === undefined)) return
        return { rowGap: lengths[0]!, columnGap: lengths[1] ?? lengths[0]! }
    },
}

/// TABLES

const sizeKeys = {
    width: Size,
    height: Size,
    'min-width': Limit,
    'min-height': Limit,
    'max-width': Limit,
    'max-height': Limit,
    top: Offset,
    right: Offset,
    bottom: Offset,
    left: Offset,
    'flex-basis': Size,
} as const

const camel = (name: string) =>
    name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())

function buildViewProperties(): Record<string, PropertySpec> {
    const table: Record<string, PropertySpec> = {}

    for (const [name, options] of Object.entries(sizeKeys))
        table[name] = length(camel(name), options)

    table.margin = box('margin', Margin)
    table.padding = box('padding', Padding)
    for (const side of [
        'top',
        'right',
        'bottom',
        'left',
        'horizontal',
        'vertical',
    ]) {
        table[`margin-${side}`] = length(camel(`margin-${side}`), Margin)
        table[`padding-${side}`] = length(camel(`padding-${side}`), Padding)
    }

    table.gap = gap
    table['row-gap'] = length('rowGap', Limit)
    table['column-gap'] = length('columnGap', Limit)

    table['border-radius'] = corners
    for (const corner of [
        'top-left',
        'top-right',
        'bottom-right',
        'bottom-left',
    ])
        table[`border-${corner}-radius`] = length(
            camel(`border-${corner}-radius`),
            Radius,
        )

    table.border = border
    table['border-width'] = sides('Width', node => {
        const width = readLength(node, Thickness)
        return typeof width === 'number' ? width : undefined
    })
    table['border-color'] = sides('Color', readColor)
    for (const side of ['top', 'right', 'bottom', 'left']) {
        table[`border-${side}-width`] = length(
            camel(`border-${side}-width`),
            Thickness,
        )
        table[`border-${side}-color`] = color(
            'view',
            camel(`border-${side}-color`),
        )
    }
    table['border-style'] = keywords('borderStyle', BorderStyles)

    table.display = keywords('display', ['flex', 'none', 'contents'])
    table.position = keywords('position', ['relative', 'absolute', 'static'])
    table.overflow = keywords('overflow', ['visible', 'hidden', 'scroll'])
    table['flex-direction'] = keywords('flexDirection', [
        'row',
        'column',
        'row-reverse',
        'column-reverse',
    ])
    table['flex-wrap'] = keywords('flexWrap', [
        'wrap',
        'nowrap',
        'wrap-reverse',
    ])
    table['align-items'] = keywords('alignItems', [
        'flex-start',
        'flex-end',
        'center',
        'stretch',
        'baseline',
    ])
    table['align-self'] = keywords('alignSelf', [
        'auto',
        'flex-start',
        'flex-end',
        'center',
        'stretch',
        'baseline',
    ])
    table['align-content'] = keywords('alignContent', [
        'flex-start',
        'flex-end',
        'center',
        'stretch',
        'space-between',
        'space-around',
        'space-evenly',
    ])
    table['justify-content'] = keywords('justifyContent', [
        'flex-start',
        'flex-end',
        'center',
        'space-between',
        'space-around',
        'space-evenly',
    ])
    table.flex = number('flex')
    table['flex-grow'] = number('flexGrow', { min: 0 })
    table['flex-shrink'] = number('flexShrink', { min: 0 })
    table['z-index'] = number('zIndex', {
        integer: true,
        min: -MaxZIndex,
        max: MaxZIndex,
    })
    table['aspect-ratio'] = aspectRatio

    table.opacity = opacity('view', 'opacity')
    table.elevation = number('elevation', { min: 0, max: MaxElevation })
    table['background-color'] = color('view', 'backgroundColor')
    table.background = color('view', 'backgroundColor')
    table['tint-color'] = color('view', 'tintColor')
    table.transform = transform
    table['object-fit'] = keywords(
        'resizeMode',
        ['cover', 'contain', 'fill', 'none', 'scale-down'],
        { fill: 'stretch', none: 'center', 'scale-down': 'contain' },
    )
    table['pointer-events'] = keywords('pointerEvents', [
        'auto',
        'none',
        'box-none',
        'box-only',
    ])

    table.color = color('view', 'color')
    table['font-size'] = length('fontSize', TextSize)
    table['line-height'] = length('lineHeight', TextSize)
    table['letter-spacing'] = length('letterSpacing', Spacing)
    table['font-family'] = fontFamily
    table['font-weight'] = fontWeight
    table['font-style'] = keywords('fontStyle', ['normal', 'italic'])
    table['text-align'] = keywords('textAlign', [
        'auto',
        'left',
        'right',
        'center',
        'justify',
    ])
    table['text-transform'] = keywords('textTransform', [
        'none',
        'uppercase',
        'lowercase',
        'capitalize',
    ])
    table['text-decoration-line'] = textDecorationLine
    table['text-decoration-color'] = color('view', 'textDecorationColor')

    return table
}

/** Keys of what a message rule sets, which the chat code turns into fields of Discord's rows. */
export const MessageKeys = {
    background: 'background',
    gutter: 'gutter',
    text: 'text',
    link: 'link',
    name: 'name',
    timestamp: 'timestamp',
    attachmentOpacity: 'attachmentOpacity',
} as const

function buildMessageProperties(): Record<string, PropertySpec> {
    return {
        'background-color': color('message', MessageKeys.background),
        background: color('message', MessageKeys.background),
        'border-left-color': color('message', MessageKeys.gutter),
        color: color('message', MessageKeys.text),
        'link-color': color('message', MessageKeys.link),
        'name-color': color('message', MessageKeys.name),
        'timestamp-color': color('message', MessageKeys.timestamp),
        'attachment-opacity': opacity('message', MessageKeys.attachmentOpacity),
    }
}

let viewProperties: Record<string, PropertySpec> | undefined
let messageProperties: Record<string, PropertySpec> | undefined

/** Properties of rules for parts of the app. */
export function getViewProperties(): Readonly<Record<string, PropertySpec>> {
    viewProperties ??= buildViewProperties()
    return viewProperties
}

/** Properties of rules for messages in the chat. */
export function getMessageProperties(): Readonly<Record<string, PropertySpec>> {
    messageProperties ??= buildMessageProperties()
    return messageProperties
}

/** Returns the known property closest to a misspelled one, or `undefined` if none is close. */
export function suggestProperty(
    name: string,
    table: Readonly<Record<string, PropertySpec>>,
): string | undefined {
    let best: string | undefined
    let bestDistance = Math.max(2, Math.floor(name.length / 4)) + 1

    for (const known of Object.keys(table)) {
        const distance = editDistance(name, known, bestDistance)
        if (distance < bestDistance) {
            best = known
            bestDistance = distance
        }
    }

    return best
}

/** Levenshtein distance, which stops counting at {@link limit}. */
export function editDistance(a: string, b: string, limit = Infinity): number {
    if (Math.abs(a.length - b.length) >= limit) return limit

    let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
    for (let i = 1; i <= a.length; i++) {
        const row = [i]
        let smallest = i
        for (let j = 1; j <= b.length; j++) {
            const value = Math.min(
                previous[j]! + 1,
                row[j - 1]! + 1,
                previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
            )
            row.push(value)
            if (value < smallest) smallest = value
        }
        if (smallest >= limit) return limit
        previous = row
    }

    return previous[b.length]!
}
