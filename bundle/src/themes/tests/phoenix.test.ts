import { describe, expect, test } from 'vitest'
import { BuiltInThemes } from '../builtin'
import { createThemeEngine } from '../engine'
import { getColorUse, getPhoenixSelection } from '../phoenix'
import discordColors from './discord-colors.json'
import type { ColorTables } from '../palette'
import type { Theme } from '../types'

const theme = (changes: Partial<Theme>): Theme => ({
    format: 1,
    id: 'test',
    name: 'Test',
    version: '1.0.0',
    base: 'dark',
    ...changes,
})

const discord = () => structuredClone(discordColors) as ColorTables

const everywhere = (raw: string, opacity = 1) => ({
    light: { raw, opacity },
    dark: { raw, opacity },
    darker: { raw, opacity },
    midnight: { raw, opacity },
})

/** A few colors that share a value, to tell them apart by their use. */
const small = (): ColorTables => ({
    raw: { A: '#111111', B: '#222222', CLEAR: '#333333' },
    semantic: {
        TEXT_ONE: everywhere('A'),
        BACKGROUND_ONE: everywhere('A'),
        BORDER_ONE: everywhere('A'),
        THING: everywhere('B', 0.5),
        BACKGROUND_NONE: everywhere('CLEAR', 0),
    },
})

describe('without a theme', () => {
    test('has the colors of each theme of Discord, and changes none', () => {
        const {
            format,
            theme: id,
            bases,
        } = getPhoenixSelection(null, discord())
        expect(format).toBe(1)
        expect(id).toBeNull()
        expect(Object.keys(bases)).toEqual([
            'light',
            'dark',
            'darker',
            'midnight',
        ])

        expect(bases.darker!.stock).toContain('ff1a1a1e')
        expect(bases.darker!.stock).toContain('1f97979f')
        expect(bases.light!.stock).toContain('fffbfbfb')
        expect(bases.light!.stock).not.toContain('ff1a1a1e')
        for (const base of Object.values(bases)) {
            expect(base.stock).toEqual([...new Set(base.stock)].sort())
            for (const use of [
                'text',
                'icon',
                'border',
                'background',
                'any',
                'rgb',
            ] as const)
                expect(base[use]).toEqual({})
        }
    })

    test('a theme of Discord that the app lacks has no colors', () => {
        const tables = small()
        for (const color of Object.values(tables.semantic))
            color.midnight = undefined
        expect(Object.keys(getPhoenixSelection(null, tables).bases)).toEqual([
            'light',
            'dark',
            'darker',
        ])
    })
})

describe('with a theme', () => {
    test('a raw color changes where a theme of Discord uses it', () => {
        const { theme: id, bases } = getPhoenixSelection(
            theme({ raw: { NEUTRAL_86: '#010203' } }),
            discord(),
        )
        expect(id).toBe('test')
        expect(bases.darker!.any.ff1a1a1e).toBe('ff010203')
        expect(bases.darker!.rgb['1a1a1e']).toBe('010203')
    })

    test('the other themes of Discord get the look of the theme', () => {
        // In the other client the theme makes Discord show its Dark theme. Phoenix keeps the one the user chose
        // there, so each color of that one becomes what the theme makes of the same color in Dark.
        const tables = discord()
        const { bases } = getPhoenixSelection(
            theme({ base: 'dark', raw: { NEUTRAL_5: '#fafbfc' } }),
            tables,
        )
        const own = (base: 'light' | 'midnight') =>
            `ff${tables.raw[tables.semantic.TEXT_DEFAULT![base].raw]!.slice(1)}`

        // Plain text of the Dark theme points to that gray
        expect(tables.semantic.TEXT_DEFAULT!.darker.raw).toBe('NEUTRAL_5')
        for (const base of ['light', 'midnight'] as const)
            expect(
                bases[base]!.text[own(base)] ?? bases[base]!.any[own(base)],
            ).toBe('fffafbfc')
    })

    test('a color of the theme shows in every theme of Discord', () => {
        // Phoenix shows the theme of Discord that the user chose there, whatever the theme starts from
        const { bases } = getPhoenixSelection(
            theme({ base: 'onyx', colors: { TEXT_DEFAULT: '#fff000' } }),
            discord(),
        )
        const tables = discord()
        for (const base of ['light', 'dark', 'darker', 'midnight'] as const) {
            const own = tables.raw[tables.semantic.TEXT_DEFAULT![base].raw]!
            const from = `ff${own.slice(1)}`
            expect(bases[base]!.text[from] ?? bases[base]!.any[from]).toBe(
                'fffff000',
            )
        }
    })

    test('a palette moves the colors of every theme of Discord to the same look', () => {
        const palette = BuiltInThemes.find(
            ({ palette }) => palette?.background,
        )!
        const background = `ff${palette.palette!.background!.slice(1)}`
        const { bases } = getPhoenixSelection(palette, discord())
        // The color behind most screens is the one of the palette
        expect(bases.darker!.any.ff1a1a1e).toBe(background)
        // The same place has another color in Discord's other themes, and gets a dark one of the theme there too
        for (const [base, own] of [
            ['light', 'fffbfbfb'],
            ['dark', 'ff323339'],
        ] as const) {
            const to = bases[base]!.background[own] ?? bases[base]!.any[own]
            expect(to).toBeDefined()
            expect(Number.parseInt(to!.slice(2, 4), 16)).toBeLessThan(0x60)
        }
        // A see-through gray keeps how much shows through it
        const subtle = bases.darker!.any['1f97979f']
        if (subtle) expect(subtle.slice(0, 2)).toBe('1f')
    })

    test('a changed color wins over the ones with the same value, and each use keeps its own', () => {
        const { bases } = getPhoenixSelection(
            theme({ colors: { BACKGROUND_ONE: '#444444' } }),
            small(),
        )
        const { any, text, border, background, icon, rgb, stock } =
            bases.darker!
        expect(stock).toEqual(['80222222', 'ff111111'])
        expect(any).toEqual({ ff111111: 'ff444444' })
        // Text and borders of that value stay, as the theme only changes the background
        expect(text).toEqual({ ff111111: 'ff111111' })
        expect(border).toEqual({ ff111111: 'ff111111' })
        expect(background).toEqual({})
        expect(icon).toEqual({})
        expect(rgb).toEqual({ 111111: '444444' })
    })

    test('a see-through color changes with its raw color', () => {
        const { bases } = getPhoenixSelection(
            theme({ raw: { B: '#555555' } }),
            small(),
        )
        expect(bases.light!.any).toEqual({ '80222222': '80555555' })
        expect(bases.light!.rgb).toEqual({ 222222: '555555' })
    })

    test("a color that doesn't show is left out", () => {
        const { bases } = getPhoenixSelection(
            theme({ raw: { CLEAR: '#666666' } }),
            small(),
        )
        expect(bases.darker!.stock).not.toContain('00333333')
        expect(bases.darker!.any).toEqual({})
    })

    test('the most common of the changed colors wins', () => {
        const tables = small()
        tables.semantic.TEXT_TWO = everywhere('A')
        tables.semantic.TEXT_THREE = everywhere('A')
        const { bases } = getPhoenixSelection(
            theme({
                colors: {
                    TEXT_ONE: '#777777',
                    TEXT_TWO: '#888888',
                    TEXT_THREE: '#888888',
                },
            }),
            tables,
        )
        expect(bases.darker!.any.ff111111).toBe('ff888888')
        expect(bases.darker!.text).toEqual({})
        expect(bases.darker!.background).toEqual({ ff111111: 'ff111111' })
    })
})

describe('the engine', () => {
    test("gives the colors for Phoenix from Discord's own colors, also while a theme shows", () => {
        const tables = discord()
        const engine = createThemeEngine(tables)
        const other = theme({ raw: { NEUTRAL_86: '#010203' } })
        const before = engine.getPhoenixColors(other)

        engine.apply(BuiltInThemes[0]!)
        expect(engine.getPhoenixColors(other)).toEqual(before)
        expect(engine.getPhoenixColors(null)).toEqual(
            getPhoenixSelection(null, discord()),
        )
        expect(before).toEqual(getPhoenixSelection(other, discord()))
    })

    test('gives another theme of Discord the look of the theme, and takes it away again', () => {
        const tables = discord()
        const engine = createThemeEngine(tables)
        const read = (name: string, base: 'light' | 'darker') => {
            const { raw, opacity } = tables.semantic[name]![base]
            return { color: tables.raw[raw], opacity }
        }

        const dark = theme({
            base: 'dark',
            raw: { NEUTRAL_5: '#fafbfc' },
            colors: { BACKGROUND_BASE_LOWER: '#0a0b0c' },
        })
        engine.apply(dark, 'light')
        // The light theme of Discord shows, in the colors that the theme has in the dark one
        expect(read('TEXT_DEFAULT', 'light')).toEqual({
            color: '#fafbfc',
            opacity: 1,
        })
        expect(read('BACKGROUND_BASE_LOWER', 'light')).toEqual({
            color: '#0a0b0c',
            opacity: 1,
        })
        expect(read('BACKGROUND_MOD_SUBTLE', 'light').opacity).toBeCloseTo(
            0.1216,
            2,
        )
        // The dark one stays as Discord has it, as it doesn't show
        expect(read('BACKGROUND_BASE_LOWER', 'darker')).toEqual({
            color: '#1a1a1e',
            opacity: 1,
        })

        // The theme of Discord that the theme starts from shows: the same as in the other client
        engine.apply(dark, 'darker')
        expect(read('BACKGROUND_BASE_LOWER', 'darker')).toEqual({
            color: '#0a0b0c',
            opacity: 1,
        })
        expect(read('TEXT_DEFAULT', 'darker')).toEqual({
            color: '#fafbfc',
            opacity: 1,
        })
        expect(tables.semantic.TEXT_DEFAULT!.light).toEqual(
            discordColors.semantic.TEXT_DEFAULT.light,
        )

        engine.apply(null, 'light')
        expect(tables).toEqual(discordColors)
    })

    test('takes over what a plugin with themes of its own changed in the tables', () => {
        const tables = discord()
        const engine = createThemeEngine(tables)

        // The way Better Themes does it: a raw color of its own, for one theme of Discord
        tables.raw.PLUGIN_BACK = '#10201b'
        expect(
            engine.getPhoenixColors(null, 'darker'),
            'A new raw color alone shows nowhere',
        ).toEqual(getPhoenixSelection(null, discord()))

        tables.semantic.BACKGROUND_BASE_LOWER!.darker = {
            raw: 'PLUGIN_BACK',
            opacity: 1,
        }
        const { theme: id, bases } = engine.getPhoenixColors(null, 'darker')
        expect(id).toBe('plugin')
        // Whatever theme of Discord Phoenix shows, its color for this becomes the one of the plugin
        expect(bases.darker!.any.ff1a1a1e).toBe('ff10201b')
        expect(
            bases.light!.background.fffbfbfb ?? bases.light!.any.fffbfbfb,
        ).toBe('ff10201b')
        // The other colors of the light theme get the look of the one that the plugin shows
        const text = (base: 'light' | 'darker') => {
            const { raw } = tables.semantic.TEXT_DEFAULT![base]
            return `ff${tables.raw[raw]!.slice(1)}`
        }
        expect(
            bases.light!.text[text('light')] ?? bases.light!.any[text('light')],
        ).toBe(text('darker'))

        // Without a word about which theme shows, as in the other client, only Duskcord's theme counts
        expect(engine.getPhoenixColors(null)).toEqual(
            getPhoenixSelection(null, discord()),
        )
    })

    test("a raw color that a plugin changed counts, and a theme of Duskcord's own doesn't", () => {
        const tables = discord()
        const engine = createThemeEngine(tables)
        const own = theme({
            base: 'dark',
            raw: { NEUTRAL_5: '#fafbfc' },
            colors: { BACKGROUND_BASE_LOWER: '#0a0b0c' },
        })

        for (const shownOn of ['darker', 'light'] as const) {
            engine.apply(own, shownOn)
            expect(engine.getPhoenixColors(own, shownOn)).toEqual(
                getPhoenixSelection(own, discord()),
            )
        }

        engine.apply(own, 'darker')
        tables.raw.NEUTRAL_5 = '#ffeedd'
        const { theme: id, bases } = engine.getPhoenixColors(own, 'darker')
        expect(id).toBe('plugin')
        // The plugin lies over the theme of Duskcord, which still shows below it
        const text = discordColors.semantic.TEXT_DEFAULT.darker.raw
        const from = `ff${(discordColors.raw as Record<string, string>)[text]!.slice(1)}`
        expect(bases.darker!.text[from] ?? bases.darker!.any[from]).toBe(
            'ffffeedd',
        )
        expect(bases.darker!.any.ff1a1a1e).toBe('ff0a0b0c')

        // The plugin lets go of it
        tables.raw.NEUTRAL_5 = '#fafbfc'
        expect(engine.getPhoenixColors(own, 'darker').theme).toBe('test')
    })

    test('every theme that comes with Duskcord gives colors that the app can read', () => {
        const engine = createThemeEngine(discord())
        for (const builtIn of BuiltInThemes) {
            const { bases } = engine.getPhoenixColors(builtIn)
            for (const base of Object.values(bases)) {
                for (const use of [
                    'text',
                    'icon',
                    'border',
                    'background',
                    'any',
                ] as const)
                    for (const [from, to] of Object.entries(base[use])) {
                        expect(from).toMatch(/^[0-9a-f]{8}$/)
                        expect(to).toMatch(/^[0-9a-f]{8}$/)
                        expect(base.stock).toContain(from)
                    }
                for (const [from, to] of Object.entries(base.rgb)) {
                    expect(from).toMatch(/^[0-9a-f]{6}$/)
                    expect(to).toMatch(/^[0-9a-f]{6}$/)
                }
            }
        }
    })
})

test('tells what a color is for from its name', () => {
    expect(getColorUse('TEXT_DEFAULT')).toBe('text')
    expect(getColorUse('INTERACTIVE_TEXT_DEFAULT')).toBe('text')
    expect(getColorUse('INPUT_PLACEHOLDER_TEXT_DEFAULT')).toBe('text')
    expect(getColorUse('MENTION_FOREGROUND')).toBe('text')
    expect(getColorUse('ICON_DEFAULT')).toBe('icon')
    expect(getColorUse('CHAT_INPUT_SEND_BUTTON_ICON_ACTIVE_TINT')).toBe('icon')
    expect(getColorUse('BORDER_SUBTLE')).toBe('border')
    expect(getColorUse('APP_FRAME_BORDER')).toBe('border')
    expect(getColorUse('BACKGROUND_BASE_LOWER')).toBe('background')
    expect(getColorUse('CHANNELTEXTAREA_BACKGROUND')).toBe('background')
    expect(getColorUse('CONTROL_PRIMARY_BACKGROUND_DEFAULT')).toBe('background')
    expect(getColorUse('BG_SURFACE_OVERLAY')).toBe('background')
    expect(getColorUse('ANDROID_NAVIGATION_SCRIM_BACKGROUND')).toBe(
        'background',
    )
    expect(getColorUse('HEADER_PRIMARY')).toBeUndefined()
    expect(getColorUse('STATUS_DANGER')).toBeUndefined()
})
