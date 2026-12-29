import { describe, expect, test } from 'vitest'
import { readColorText, resolveColor, resolveStyle } from '../resolve'
import type { ResolveContext } from '../resolve'

const context = (
    colors: Record<string, string> = {},
    rtl = false,
): ResolveContext => ({
    themeColor: name => colors[name],
    isRTL: () => rtl,
})

describe('colors', () => {
    test('CSS colors of the theme as `#rrggbbaa`', () => {
        expect(readColorText('#fff')).toBe('#ffffffff')
        expect(readColorText('rgba(0, 0, 0, 0.5)')).toBe('#00000080')
        expect(readColorText('hsl(0 100% 50%)')).toBe('#ff0000ff')
        expect(readColorText('not a color')).toBeUndefined()
        expect(readColorText('theme(X)')).toBeUndefined()
        expect(readColorText('#fff #000')).toBeUndefined()
    })

    test('theme colors with a share of their alpha', () => {
        const colors = context({ TEXT_DEFAULT: '#ffffff80' })
        expect(
            resolveColor(
                { kind: 'theme', name: 'TEXT_DEFAULT', alpha: 1 },
                colors,
            ),
        ).toBe('#ffffff80')
        expect(
            resolveColor(
                { kind: 'theme', name: 'TEXT_DEFAULT', alpha: 0.5 },
                colors,
            ),
        ).toBe('#ffffff40')
        expect(
            resolveColor({ kind: 'theme', name: 'MISSING', alpha: 1 }, colors),
        ).toBeUndefined()
        expect(resolveColor({ kind: 'color', hex: '#123456ff' }, colors)).toBe(
            '#123456ff',
        )
    })

    test('a theme that throws gives no color', () => {
        const broken: ResolveContext = {
            themeColor: () => {
                throw new Error('no theme')
            },
            isRTL: () => false,
        }
        expect(
            resolveColor({ kind: 'theme', name: 'A', alpha: 1 }, broken),
        ).toBeUndefined()
    })
})

describe('resolveStyle', () => {
    test('colors resolved, and a missing theme color left out', () => {
        expect(
            resolveStyle(
                {
                    backgroundColor: { kind: 'theme', name: 'BG', alpha: 1 },
                    color: { kind: 'theme', name: 'MISSING', alpha: 1 },
                    opacity: 0.5,
                    transform: [{ rotate: '1deg' }],
                },
                context({ BG: '#000' }),
            ),
        ).toStrictEqual({
            backgroundColor: '#000000ff',
            opacity: 0.5,
            transform: [{ rotate: '1deg' }],
        })
    })

    test('keys for every side go to each side the style leaves open', () => {
        expect(
            resolveStyle(
                { borderRadius: 8, borderTopLeftRadius: 0 },
                context(),
            ),
        ).toMatchObject({
            borderRadius: 8,
            borderTopLeftRadius: 0,
            borderTopRightRadius: 8,
            borderBottomRightRadius: 8,
            borderBottomLeftRadius: 8,
        })
        expect(resolveStyle({ marginHorizontal: 4 }, context())).toMatchObject({
            marginHorizontal: 4,
            marginLeft: 4,
            marginRight: 4,
        })
    })

    test('physical sides also set the keys that win over them, by the direction of text', () => {
        expect(
            resolveStyle({ marginLeft: 4, paddingTop: 2 }, context()),
        ).toStrictEqual({
            marginLeft: 4,
            marginStart: 4,
            marginInlineStart: 4,
            paddingTop: 2,
            paddingBlockStart: 2,
        })
        expect(
            resolveStyle({ marginLeft: 4 }, context({}, true)),
        ).toStrictEqual({
            marginLeft: 4,
            marginEnd: 4,
            marginInlineEnd: 4,
        })
    })

    test('a key that wins keeps the value that the style gives it', () => {
        expect(
            resolveStyle({ marginLeft: 4, marginStart: 8 }, context()),
        ).toStrictEqual({
            marginLeft: 4,
            marginStart: 8,
            marginInlineStart: 4,
        })
    })

    test('corners follow the direction of text too', () => {
        expect(
            resolveStyle({ borderTopLeftRadius: 3 }, context({}, true)),
        ).toStrictEqual({
            borderTopLeftRadius: 3,
            borderTopEndRadius: 3,
            borderStartEndRadius: 3,
        })
    })
})
