import { describe, expect, test } from 'vitest'
import { buildCard, readPalette } from '../card'
import { makePalette, ThumbnailCornerRadius, withOpacity } from '../palette'
import type { ColorSource } from '../palette'

/** Like the conversion of React Native on Android: `#rrggbb` or `#rrggbbaa` to a signed whole number. */
function toNumber(color: string) {
    const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color)
    if (!hex) return

    const alpha = Number.parseInt(hex[2] ?? 'ff', 16)
    return (alpha << 24) | Number.parseInt(hex[1]!, 16) | 0
}

const DarkTokens: Record<string, string> = {
    MOBILE_EMBED_BACKGROUND_DEFAULT: '#232428',
    TEXT_SUBTLE: '#949ba4',
    TEXT_MUTED: '#80848e',
    MOBILE_TEXT_HEADING_PRIMARY: '#f2f3f5',
    TEXT_DEFAULT: '#dbdee1',
    CONTROL_CONNECTED_BACKGROUND_DEFAULT: '#248046',
}

const RawColors: Record<string, string> = {
    WHITE: '#ffffff',
    PRIMARY_200: '#e3e5e8',
    PRIMARY_600: '#4e5058',
    PRIMARY_860: '#060607',
}

function source(
    tokens: Record<string, string> = DarkTokens,
    raw: Record<string, string> = RawColors,
): ColorSource {
    return {
        token: name => tokens[name],
        raw: name => raw[name],
        toNumber,
    }
}

describe('withOpacity', () => {
    test('adds the opacity to a color', () => {
        expect(withOpacity('#ffffff', 0.06)).toBe('#ffffff0f')
        expect(withOpacity('#060607', 0.08)).toBe('#06060714')
        expect(withOpacity('#E3E5E8', 0.3)).toBe('#E3E5E84d')
    })

    test('reads the short form', () => {
        expect(withOpacity('#fff', 1)).toBe('#ffffffff')
        expect(withOpacity('#1a2', 0)).toBe('#11aa2200')
    })

    test('keeps the opacity between nothing and all', () => {
        expect(withOpacity('#000000', 4)).toBe('#000000ff')
        expect(withOpacity('#000000', -1)).toBe('#00000000')
    })

    test('gives nothing for another form', () => {
        expect(withOpacity('rgba(0, 0, 0, 0.5)', 0.5)).toBeUndefined()
        expect(withOpacity('#ffffff80', 0.5)).toBeUndefined()
        expect(withOpacity('white', 0.5)).toBeUndefined()
        expect(withOpacity('', 0.5)).toBeUndefined()
    })
})

describe('makePalette', () => {
    test('follows the rules of Discord for a dark theme', () => {
        expect(makePalette(true, source())).toEqual({
            baseColors: {
                backgroundColor: toNumber('#232428'),
                borderColor: toNumber('#ffffff0f'),
                headerColor: toNumber('#949ba4'),
                thumbnailCornerRadius: ThumbnailCornerRadius,
            },
            colors: {
                headerColor: toNumber('#949ba4'),
                subtitleColor: toNumber('#949ba4'),
                titleColor: toNumber('#f2f3f5'),
                acceptLabelGreenBackgroundColor: toNumber('#248046'),
                acceptLabelGreenColor: toNumber('#ffffff'),
                thumbnailBackgroundColor: toNumber('#4e5058'),
            },
        })
    })

    test('follows the rules of Discord for a light theme', () => {
        const tokens = {
            ...DarkTokens,
            MOBILE_EMBED_BACKGROUND_DEFAULT: '#ffffff',
            TEXT_SUBTLE: '#5c5e66',
            MOBILE_TEXT_HEADING_PRIMARY: '#060607',
        }
        const palette = makePalette(false, source(tokens))!

        expect(palette.baseColors).toEqual({
            backgroundColor: toNumber('#ffffff'),
            borderColor: toNumber('#06060714'),
            headerColor: toNumber('#5c5e66'),
            thumbnailCornerRadius: ThumbnailCornerRadius,
        })
        expect(palette.colors.titleColor).toBe(toNumber('#060607'))
        expect(palette.colors.thumbnailBackgroundColor).toBe(
            toNumber('#e3e5e84d'),
        )
    })

    test('takes the next token where Discord lacks the first', () => {
        const { TEXT_SUBTLE, MOBILE_TEXT_HEADING_PRIMARY, ...tokens } =
            DarkTokens
        const palette = makePalette(true, source(tokens))!

        expect(palette.baseColors.headerColor).toBe(toNumber('#80848e'))
        expect(palette.colors.titleColor).toBe(toNumber('#dbdee1'))
    })

    test('takes fixed colors where Discord has none', () => {
        const dark = makePalette(true, source({}, {}))!
        const light = makePalette(false, source({}, {}))!

        expect(dark.baseColors).toEqual({
            backgroundColor: toNumber('#2b2d31'),
            borderColor: toNumber('#ffffff0f'),
            headerColor: toNumber('#b5bac1'),
            thumbnailCornerRadius: ThumbnailCornerRadius,
        })
        expect(light.baseColors).toEqual({
            backgroundColor: toNumber('#f2f3f5'),
            borderColor: toNumber('#06060714'),
            headerColor: toNumber('#4e5058'),
            thumbnailCornerRadius: ThumbnailCornerRadius,
        })

        for (const palette of [dark, light])
            for (const color of Object.values(palette.colors))
                expect(Number.isInteger(color)).toBe(true)
    })

    test('takes the fixed color for a color that can not be read', () => {
        const tokens = {
            ...DarkTokens,
            MOBILE_EMBED_BACKGROUND_DEFAULT: 'not a color',
        }
        const raw = { ...RawColors, WHITE: 'rgb(255, 255, 255)' }
        const palette = makePalette(true, source(tokens, raw))!

        expect(palette.baseColors.backgroundColor).toBe(toNumber('#2b2d31'))
        expect(palette.baseColors.borderColor).toBe(toNumber('#ffffff0f'))
    })

    test('gives nothing if no color can be made', () => {
        const broken: ColorSource = {
            token: () => '#232428',
            raw: () => '#ffffff',
            toNumber: () => undefined,
        }

        expect(makePalette(true, broken)).toBeUndefined()
        expect(makePalette(false, broken)).toBeUndefined()
    })

    test('makes a palette that a card can be built from', () => {
        for (const isDark of [true, false]) {
            const palette = readPalette(makePalette(isDark, source({}, {})))
            expect(palette).toBeDefined()

            const card = buildCard(
                { name: 'Notes', version: '1.0.0', author: 'someone' },
                'install',
                palette!,
                {
                    header: 'H',
                    subtitle: () => 'S',
                    install: 'I',
                    update: 'U',
                    open: 'O',
                },
            )

            for (const key of [
                'backgroundColor',
                'borderColor',
                'headerColor',
                'titleColor',
                'subtitleColor',
                'thumbnailBackgroundColor',
                'acceptLabelColor',
                'acceptLabelBackgroundColor',
            ])
                expect(Number.isInteger(card[key]), key).toBe(true)
        }
    })
})
