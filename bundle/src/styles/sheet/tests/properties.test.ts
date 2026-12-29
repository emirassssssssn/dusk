import { describe, expect, test } from 'vitest'
import { fadeHex, hexColor, hslToRgb, namedColor, rgbaHex } from '../colors'
import { parseValue } from '../parse'
import {
    editDistance,
    fadeColor,
    getMessageProperties,
    getViewProperties,
    MaxElevation,
    MaxNumber,
    MaxZIndex,
    readColor,
    suggestProperty,
} from '../properties'

const view = (property: string, text: string) =>
    getViewProperties()[property]!.read(parseValue(text) ?? [])

const color = (text: string) => readColor(parseValue(text)?.[0])

describe('colors', () => {
    test('hex digits of 3, 4, 6 and 8', () => {
        expect(hexColor('F0a')).toBe('#ff00aaff')
        expect(hexColor('f0a8')).toBe('#ff00aa88')
        expect(hexColor('5865F2')).toBe('#5865f2ff')
        expect(hexColor('5865f280')).toBe('#5865f280')
        expect(hexColor('12345')).toBeUndefined()
        expect(hexColor('ggg')).toBeUndefined()
    })

    test('named colors, in any case', () => {
        expect(namedColor('RebeccaPurple')).toBe('#663399ff')
        expect(namedColor('transparent')).toBe('#00000000')
        expect(namedColor('blurple')).toBeUndefined()
    })

    test('channels, hue and alpha', () => {
        expect(rgbaHex(255, 0, 127.6, 0.5)).toBe('#ff008080')
        expect(rgbaHex(300, -4, 0)).toBe('#ff0000ff')
        expect(hslToRgb(120, 1, 0.5).map(Math.round)).toStrictEqual([0, 255, 0])
        expect(hslToRgb(-120, 1, 0.5).map(Math.round)).toStrictEqual([
            0, 0, 255,
        ])
        expect(fadeHex('#ff000080', 0.5)).toBe('#ff000040')
        expect(fadeHex('#ff0000ff', 2)).toBe('#ff0000ff')
    })
})

describe('readColor', () => {
    test('hashes and names', () => {
        expect(color('#fff')).toStrictEqual({ kind: 'color', hex: '#ffffffff' })
        expect(color('red')).toStrictEqual({ kind: 'color', hex: '#ff0000ff' })
        expect(color('nope')).toBeUndefined()
    })

    test('rgb() with commas or spaces', () => {
        expect(color('rgb(255, 0, 0)')).toStrictEqual({
            kind: 'color',
            hex: '#ff0000ff',
        })
        expect(color('rgba(255, 0, 0, 0.5)')).toStrictEqual({
            kind: 'color',
            hex: '#ff000080',
        })
        expect(color('rgb(100% 0% 0% / 50%)')).toStrictEqual({
            kind: 'color',
            hex: '#ff000080',
        })
        expect(color('rgb(255 0 0)')).toStrictEqual({
            kind: 'color',
            hex: '#ff0000ff',
        })
        expect(color('rgb(255, 0 0)')).toBeUndefined()
        expect(color('rgb(255, 0, 0 / 1)')).toBeUndefined()
        expect(color('rgb(255 0)')).toBeUndefined()
    })

    test('hsl() with commas or spaces', () => {
        expect(color('hsl(120, 100%, 50%)')).toStrictEqual({
            kind: 'color',
            hex: '#00ff00ff',
        })
        expect(color('hsl(120 100% 50%)')).toStrictEqual({
            kind: 'color',
            hex: '#00ff00ff',
        })
        expect(color('hsla(0.5turn 100% 50% / 0.25)')).toStrictEqual({
            kind: 'color',
            hex: '#00ffff40',
        })
        expect(color('hsl(120, 100, 50)')).toBeUndefined()
    })

    test('colors of the theme, with names in either form', () => {
        expect(color('theme(text-default)')).toStrictEqual({
            kind: 'theme',
            name: 'TEXT_DEFAULT',
            alpha: 1,
        })
        expect(color('theme(BACKGROUND_BASE_LOW, 40%)')).toStrictEqual({
            kind: 'theme',
            name: 'BACKGROUND_BASE_LOW',
            alpha: 0.4,
        })
        expect(color('theme(x, 2)')).toBeUndefined()
        expect(color('theme("x")')).toBeUndefined()
    })

    test('fading keeps the kind', () => {
        expect(
            fadeColor({ kind: 'color', hex: '#ff0000ff' }, 0.5),
        ).toStrictEqual({
            kind: 'color',
            hex: '#ff000080',
        })
        expect(
            fadeColor({ kind: 'theme', name: 'A', alpha: 0.5 }, 0.5),
        ).toStrictEqual({
            kind: 'theme',
            name: 'A',
            alpha: 0.25,
        })
    })
})

describe('view properties', () => {
    test('lengths with units, percentages and auto where they fit', () => {
        expect(view('width', '12px')).toStrictEqual({ width: 12 })
        expect(view('width', '50%')).toStrictEqual({ width: '50%' })
        expect(view('width', 'auto')).toStrictEqual({ width: 'auto' })
        expect(view('width', '-1')).toBeUndefined()
        expect(view('width', '2em')).toBeUndefined()
        expect(view('max-width', 'auto')).toBeUndefined()
        expect(view('margin-left', '-4')).toStrictEqual({ marginLeft: -4 })
        expect(view('padding-left', '-4')).toBeUndefined()
        expect(view('font-size', '50%')).toBeUndefined()
    })

    test('margin and padding with 1 to 4 sides', () => {
        expect(view('margin', '4')).toStrictEqual({
            marginTop: 4,
            marginRight: 4,
            marginBottom: 4,
            marginLeft: 4,
        })
        expect(view('padding', '1 2 3')).toStrictEqual({
            paddingTop: 1,
            paddingRight: 2,
            paddingBottom: 3,
            paddingLeft: 2,
        })
        expect(view('margin', '1 2 3 4 5')).toBeUndefined()
    })

    test('corners, sides and borders', () => {
        expect(view('border-radius', '8')).toStrictEqual({ borderRadius: 8 })
        expect(view('border-radius', '1 2')).toStrictEqual({
            borderTopLeftRadius: 1,
            borderTopRightRadius: 2,
            borderBottomRightRadius: 1,
            borderBottomLeftRadius: 2,
        })
        expect(view('border-width', '2 0')).toStrictEqual({
            borderTopWidth: 2,
            borderRightWidth: 0,
            borderBottomWidth: 2,
            borderLeftWidth: 0,
        })
        expect(view('border', 'red 2 dashed')).toStrictEqual({
            borderColor: { kind: 'color', hex: '#ff0000ff' },
            borderWidth: 2,
            borderStyle: 'dashed',
        })
        expect(view('border', '2 3')).toBeUndefined()
    })

    test('keywords, with the names React Native uses', () => {
        expect(view('display', 'NONE')).toStrictEqual({ display: 'none' })
        expect(view('object-fit', 'fill')).toStrictEqual({
            resizeMode: 'stretch',
        })
        expect(view('object-fit', 'scale-down')).toStrictEqual({
            resizeMode: 'contain',
        })
        expect(view('display', 'grid')).toBeUndefined()
    })

    test('numbers with limits', () => {
        expect(view('z-index', '3')).toStrictEqual({ zIndex: 3 })
        expect(view('z-index', '1.5')).toBeUndefined()
        expect(view('flex-grow', '-1')).toBeUndefined()
        expect(view('opacity', '50%')).toStrictEqual({ opacity: 0.5 })
        expect(view('opacity', '2')).toBeUndefined()
    })

    test('z-index and elevation stay below what Duskcord draws above the app', () => {
        expect(view('z-index', String(-MaxZIndex))).toStrictEqual({
            zIndex: -MaxZIndex,
        })
        expect(view('z-index', String(MaxZIndex + 1))).toBeUndefined()
        expect(view('z-index', String(-MaxZIndex - 1))).toBeUndefined()
        expect(view('elevation', String(MaxElevation))).toStrictEqual({
            elevation: MaxElevation,
        })
        expect(view('elevation', String(MaxElevation + 1))).toBeUndefined()
    })

    test('numbers too large to draw, or without end, are left out', () => {
        expect(view('margin-top', String(MaxNumber))).toStrictEqual({
            marginTop: MaxNumber,
        })
        expect(view('margin-top', String(MaxNumber + 1))).toBeUndefined()
        expect(view('margin-top', '1e999')).toBeUndefined()
        expect(view('flex', '-1e999')).toBeUndefined()
        expect(view('flex', '1e300')).toBeUndefined()
        expect(view('opacity', '1e400%')).toBeUndefined()
        expect(view('transform', 'rotate(1e308turn)')).toBeUndefined()
        expect(view('transform', 'scale(1e308)')).toBeUndefined()
        expect(view('transform', 'translateX(1e308px)')).toBeUndefined()
        expect(color('rgb(1e308%, 0, 0)')).toBeUndefined()
    })

    test('transforms', () => {
        expect(
            view(
                'transform',
                'rotate(0.25turn) scale(2, 3) translate(4px, 10%)',
            ),
        ).toStrictEqual({
            transform: [
                { rotate: '90deg' },
                { scaleX: 2 },
                { scaleY: 3 },
                { translateX: 4 },
                { translateY: '10%' },
            ],
        })
        expect(view('transform', 'none')).toStrictEqual({ transform: [] })
        expect(view('transform', 'rotate(10)')).toBeUndefined()
        expect(view('transform', 'spin(1deg)')).toBeUndefined()
    })

    test('fonts and text', () => {
        expect(view('font-family', '"gg sans"')).toStrictEqual({
            fontFamily: 'gg sans',
        })
        expect(view('font-weight', '700')).toStrictEqual({ fontWeight: '700' })
        expect(view('font-weight', '750')).toBeUndefined()
        expect(
            view('text-decoration-line', 'line-through underline'),
        ).toStrictEqual({
            textDecorationLine: 'underline line-through',
        })
        expect(view('aspect-ratio', '16 / 9')).toStrictEqual({
            aspectRatio: 16 / 9,
        })
        expect(view('gap', '4 8')).toStrictEqual({ rowGap: 4, columnGap: 8 })
    })

    test('colors and the background', () => {
        expect(view('background', 'theme(BACKGROUND_BASE_LOW)')).toStrictEqual({
            backgroundColor: {
                kind: 'theme',
                name: 'BACKGROUND_BASE_LOW',
                alpha: 1,
            },
        })
        expect(view('color', 'red blue')).toBeUndefined()
    })
})

describe('message properties', () => {
    test('keys of the chat', () => {
        const table = getMessageProperties()
        expect(
            table['background-color']!.read(parseValue('red')!),
        ).toStrictEqual({
            background: { kind: 'color', hex: '#ff0000ff' },
        })
        expect(
            table['attachment-opacity']!.read(parseValue('0.5')!),
        ).toStrictEqual({
            attachmentOpacity: 0.5,
        })
        expect(table.margin).toBeUndefined()
    })
})

describe('suggestions', () => {
    test('the closest known property', () => {
        expect(suggestProperty('colr', getViewProperties())).toBe('color')
        expect(suggestProperty('backgrund-color', getViewProperties())).toBe(
            'background-color',
        )
        expect(suggestProperty('zzzzzz', getViewProperties())).toBeUndefined()
    })

    test('edit distance with a limit', () => {
        expect(editDistance('kitten', 'sitting')).toBe(3)
        expect(editDistance('a', 'abcdef', 2)).toBeGreaterThanOrEqual(2)
    })
})
