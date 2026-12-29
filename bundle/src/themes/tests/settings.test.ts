import { describe, expect, test } from 'vitest'
import { compileSheet } from '../../styles/sheet/compile'
import {
    colorReference,
    isHexColor,
    MaxOptions,
    MaxSettings,
    MaxTags,
    parseTheme,
    settingOfColor,
} from '../parse'
import {
    changedValuesOf,
    coerceSettingValue,
    isSameValues,
    resolveTheme,
    sheetContextOf,
    snapNumber,
    valuesOf,
} from '../settings'
import type { NumberSetting, Theme } from '../types'

const Settings = [
    {
        id: 'accent',
        label: 'Accent',
        description: 'Buttons and links',
        type: 'color',
        default: '#C9803A',
    },
    {
        id: 'corners',
        label: 'Corners',
        type: 'number',
        default: 12,
        min: 0,
        max: 24,
        step: 2,
        unit: 'px',
    },
    { id: 'rounded', label: 'Round avatars', type: 'toggle', default: true },
    {
        id: 'density',
        label: 'Density',
        type: 'select',
        default: 'cozy',
        options: [
            { value: 'cozy', label: 'Cozy' },
            { value: 'compact', label: 'Compact' },
        ],
    },
]

const Source = {
    format: 2,
    id: 'tuned',
    name: 'Tuned',
    base: 'dark',
    tags: ['dark', 'warm', 'dark'],
    palette: { background: '#101820', accent: 'var(--accent)' },
    colors: { TEXT_LINK: 'var( --accent )' },
    raw: { NEUTRAL_86: '#123456' },
    settings: Settings,
    styles: '@if --rounded { Avatar { border-radius: var(--corners) } }\n',
}

const theme = parseTheme(Source)

describe('format 2', () => {
    test('keeps settings, styles and tags', () => {
        expect(theme).toEqual({
            format: 2,
            id: 'tuned',
            name: 'Tuned',
            version: '1.0.0',
            base: 'dark',
            tags: ['dark', 'warm'],
            palette: { background: '#101820', accent: 'var(--accent)' },
            colors: { TEXT_LINK: 'var(--accent)' },
            raw: { NEUTRAL_86: '#123456' },
            settings: [
                {
                    id: 'accent',
                    label: 'Accent',
                    description: 'Buttons and links',
                    type: 'color',
                    default: '#c9803a',
                },
                {
                    id: 'corners',
                    label: 'Corners',
                    type: 'number',
                    default: 12,
                    min: 0,
                    max: 24,
                    step: 2,
                    unit: 'px',
                },
                {
                    id: 'rounded',
                    label: 'Round avatars',
                    type: 'toggle',
                    default: true,
                },
                {
                    id: 'density',
                    label: 'Density',
                    type: 'select',
                    default: 'cozy',
                    options: [
                        { value: 'cozy', label: 'Cozy' },
                        { value: 'compact', label: 'Compact' },
                    ],
                },
            ],
            styles: Source.styles,
        })
    })

    test('drops what a setting does not need', () => {
        const parsed = parseTheme({
            ...Source,
            settings: [{ ...Settings[2], extra: 'x', min: 1 }],
            palette: undefined,
            colors: undefined,
        })
        expect(parsed.settings).toEqual([
            {
                id: 'rounded',
                label: 'Round avatars',
                type: 'toggle',
                default: true,
            },
        ])
    })

    test('a number with steps of fractions reaches its max and its default', () => {
        const parsed = parseTheme(
            withSetting({
                ...Settings[1],
                min: 0,
                max: 1,
                step: 0.1,
                default: 0.3,
            }),
        )
        expect(parsed.settings?.[0]).toMatchObject({
            min: 0,
            max: 1,
            step: 0.1,
            default: 0.3,
        })
    })

    test('a theme with styles only', () => {
        const parsed = parseTheme({
            format: 2,
            id: 'shapes',
            name: 'Shapes',
            base: 'ash',
            styles: 'Avatar { border-radius: 4 }',
        })
        expect(parsed.styles).toBe('Avatar { border-radius: 4 }')
    })

    test('empty parts are left out', () => {
        const parsed = parseTheme({
            ...Source,
            settings: [],
            tags: [],
            styles: '  \n',
            palette: { accent: '#ffffff' },
            colors: undefined,
        })
        expect(parsed).not.toHaveProperty('settings')
        expect(parsed).not.toHaveProperty('tags')
        expect(parsed).not.toHaveProperty('styles')
    })

    const withSetting = (setting: object) => ({
        ...Source,
        palette: undefined,
        colors: undefined,
        settings: [setting],
    })

    test.each([
        ['settings in format 1', { ...Source, format: 1 }, /needs "format": 2/],
        [
            'styles in format 1',
            {
                format: 1,
                id: 'x',
                name: 'X',
                base: 'dark',
                styles: 'A { color: red }',
            },
            /"styles" needs "format": 2/,
        ],
        [
            'no colors and no styles',
            {
                ...Source,
                palette: undefined,
                colors: undefined,
                raw: undefined,
                styles: undefined,
            },
            /no colors and no styles/,
        ],
        [
            'settings that are no list',
            { ...Source, settings: {} },
            /"settings" has to be a list/,
        ],
        [
            'too many settings',
            {
                ...Source,
                palette: undefined,
                colors: undefined,
                settings: Array.from(
                    { length: MaxSettings + 1 },
                    (_, index) => ({
                        ...Settings[2],
                        id: `s${index}`,
                    }),
                ),
            },
            /up to 24/,
        ],
        [
            'a setting that is no object',
            withSetting(5),
            /"settings\[0\]" has to be an object/,
        ],
        [
            'an ID with capitals',
            withSetting({ ...Settings[2], id: 'Round' }),
            /"settings\[0\].id"/,
        ],
        [
            'an ID that starts with a number',
            withSetting({ ...Settings[2], id: '1x' }),
            /"settings\[0\].id"/,
        ],
        [
            'two settings with one ID',
            {
                ...Source,
                palette: undefined,
                colors: undefined,
                settings: [Settings[2], Settings[2]],
            },
            /Two settings have the ID "rounded"/,
        ],
        [
            'no label',
            withSetting({ ...Settings[2], label: '' }),
            /"settings\[0\].label"/,
        ],
        [
            'a long label',
            withSetting({ ...Settings[2], label: 'x'.repeat(41) }),
            /up to 40/,
        ],
        [
            'a long description',
            withSetting({ ...Settings[2], description: 'x'.repeat(121) }),
            /up to 120/,
        ],
        [
            'an unknown type',
            withSetting({ ...Settings[2], type: 'text' }),
            /color, number, toggle, or select/,
        ],
        [
            'a see-through color',
            withSetting({ ...Settings[0], default: '#c9803a80' }),
            /can't be see-through/,
        ],
        [
            'a color that is none',
            withSetting({ ...Settings[0], default: 'orange' }),
            /has to be a color/,
        ],
        [
            'min above max',
            withSetting({ ...Settings[1], min: 30 }),
            /"min" below its "max"/,
        ],
        [
            'a default outside',
            withSetting({ ...Settings[1], default: 25 }),
            /"min" below its "max"/,
        ],
        [
            'a step of 0',
            withSetting({ ...Settings[1], step: 0 }),
            /"step" above 0/,
        ],
        [
            'a max between two steps',
            withSetting({ ...Settings[1], max: 25 }),
            /whole number of steps/,
        ],
        [
            'a default between two steps',
            withSetting({ ...Settings[1], default: 13 }),
            /whole number of steps/,
        ],
        [
            'a fraction without a step',
            withSetting({ ...Settings[1], step: undefined, default: 0.5 }),
            /whole number of steps/,
        ],
        [
            'an endless number',
            withSetting({ ...Settings[1], max: 1e7 }),
            /1000000/,
        ],
        [
            'no number',
            withSetting({ ...Settings[1], default: '12' }),
            /"min" below its "max"/,
        ],
        [
            'an unknown unit',
            withSetting({ ...Settings[1], unit: 'em' }),
            /px, %, deg/,
        ],
        [
            'a switch without true or false',
            withSetting({ ...Settings[2], default: 'yes' }),
            /true or false/,
        ],
        [
            'a list with one option',
            withSetting({
                ...Settings[3],
                options: [{ value: 'cozy', label: 'Cozy' }],
            }),
            /2 to 12 options/,
        ],
        [
            'a list with too many options',
            withSetting({
                ...Settings[3],
                options: Array.from({ length: MaxOptions + 1 }, (_, index) => ({
                    value: `o${index}`,
                    label: 'O',
                })),
            }),
            /2 to 12 options/,
        ],
        [
            'an option with spaces',
            withSetting({
                ...Settings[3],
                options: [
                    { value: 'a b', label: 'A' },
                    { value: 'cozy', label: 'C' },
                ],
            }),
            /"settings\[0\].options\[0\].value"/,
        ],
        [
            'an option that could end a rule',
            withSetting({
                ...Settings[3],
                options: [
                    { value: 'x;}', label: 'A' },
                    { value: 'cozy', label: 'C' },
                ],
            }),
            /lowercase letters, numbers, and dashes/,
        ],
        [
            'two options with one value',
            withSetting({
                ...Settings[3],
                options: [
                    { value: 'cozy', label: 'A' },
                    { value: 'cozy', label: 'B' },
                ],
            }),
            /have the value "cozy"/,
        ],
        [
            'a default that is no option',
            withSetting({ ...Settings[3], default: 'roomy' }),
            /one of its options/,
        ],
        ['tags that are no list', { ...Source, tags: 'dark' }, /"tags"/],
        ['a tag with capitals', { ...Source, tags: ['Dark'] }, /"tags"/],
        [
            'too many tags',
            {
                ...Source,
                tags: Array.from({ length: MaxTags + 1 }, (_, i) => `t${i}`),
            },
            /up to 8/,
        ],
        [
            'styles that are no text',
            { ...Source, styles: 5 },
            /"styles" has to be a text/,
        ],
        [
            'styles that are too long',
            { ...Source, styles: 'x'.repeat(100_001) },
            /"styles" can only have up to 100000/,
        ],
        [
            'a color of a setting the theme lacks',
            { ...Source, palette: { accent: 'var(--other)' } },
            /uses --other/,
        ],
        [
            'a color of a setting that is no color',
            { ...Source, colors: { TEXT_LINK: 'var(--corners)' } },
            /uses --corners/,
        ],
        [
            'a color of a setting in format 1',
            {
                format: 1,
                id: 'x',
                name: 'X',
                base: 'dark',
                palette: { accent: 'var(--accent)' },
            },
            /uses --accent/,
        ],
        [
            'a color with a fallback',
            { ...Source, palette: { accent: 'var(--accent, #fff)' } },
            /has to be a color/,
        ],
    ])('refuses %s', (_, value, message) => {
        expect(() => parseTheme(value)).toThrow(message)
    })

    test('colors of settings', () => {
        expect(isHexColor('#c9803a')).toBe(true)
        expect(isHexColor('var(--accent)')).toBe(false)
        expect(settingOfColor('var(--accent)')).toBe('accent')
        expect(settingOfColor('#c9803a')).toBeUndefined()
        expect(colorReference('accent')).toBe('var(--accent)')
    })
})

describe('values', () => {
    test('of every setting, with the defaults', () => {
        expect(valuesOf(theme)).toEqual({
            accent: '#c9803a',
            corners: 12,
            rounded: true,
            density: 'cozy',
        })
        expect(
            valuesOf(theme, {
                accent: '#ABCDEF',
                corners: 7,
                rounded: false,
                density: 'compact',
                gone: 1,
            }),
        ).toEqual({
            accent: '#abcdef',
            corners: 8,
            rounded: false,
            density: 'compact',
        })
    })

    test.each([
        ['a see-through color', 'accent', '#abcdef80'],
        ['a short color', 'accent', '#abc'],
        ['a color name', 'accent', 'red'],
        ['a text for a number', 'corners', '12'],
        ['no number', 'corners', Number.NaN],
        ['an endless number', 'corners', Number.POSITIVE_INFINITY],
        ['a text for a switch', 'rounded', 'true'],
        ['an option that is not there', 'density', 'roomy'],
        ['nothing', 'density', undefined],
    ])('the default for %s', (_, id, value) => {
        const setting = theme.settings!.find(other => other.id === id)!
        expect(coerceSettingValue(setting, value)).toBe(setting.default)
    })

    test('numbers stay in their range and on their steps', () => {
        const setting = theme.settings![1] as NumberSetting
        expect(snapNumber(setting, -5)).toBe(0)
        expect(snapNumber(setting, 99)).toBe(24)
        expect(snapNumber(setting, 4.9)).toBe(4)
        expect(snapNumber(setting, 5)).toBe(6)

        const fine: NumberSetting = {
            id: 'x',
            label: 'X',
            type: 'number',
            default: 0.3,
            min: 0,
            max: 1,
            step: 0.1,
        }
        expect(snapNumber(fine, 0.30000000000000004)).toBe(0.3)
        expect(snapNumber(fine, 0.71)).toBe(0.7)

        // Without a step, whole numbers
        const whole = { ...fine, step: undefined, min: 0, max: 10 }
        expect(snapNumber(whole, 2.6)).toBe(3)

        // The end of the range and the default count, also between two steps
        const odd = { ...fine, min: 0, max: 10, step: 4, default: 5 }
        expect(snapNumber(odd, 10)).toBe(10)
        expect(snapNumber(odd, 11)).toBe(10)
        expect(snapNumber(odd, 9.9)).toBe(8)
        expect(snapNumber(odd, 5)).toBe(5)
        expect(snapNumber(odd, 5.5)).toBe(4)
        // Steps from the start that would end before the end
        const short = { ...odd, step: 3 }
        expect(snapNumber(short, 10)).toBe(10)
        expect(snapNumber(short, 9.6)).toBe(9)
        expect(snapNumber(short, 0)).toBe(0)
        expect(
            changedValuesOf({ ...theme, settings: [odd] }, { x: 5 }),
        ).toEqual({})
    })

    test('only those that differ from the defaults are saved', () => {
        expect(
            changedValuesOf(theme, {
                accent: '#c9803a',
                corners: 16,
                rounded: 'no',
            }),
        ).toEqual({ corners: 16 })
    })

    test('compare with the defaults filled in', () => {
        expect(isSameValues(theme, undefined, { corners: 12 })).toBe(true)
        expect(isSameValues(theme, { corners: 14 }, { corners: 12 })).toBe(
            false,
        )
        expect(isSameValues(theme, { gone: 1 }, {})).toBe(true)
    })
})

describe('resolveTheme', () => {
    test('puts the values in the place of the settings', () => {
        expect(resolveTheme(theme)).toMatchObject({
            palette: { background: '#101820', accent: '#c9803a' },
            colors: { TEXT_LINK: '#c9803a' },
            raw: { NEUTRAL_86: '#123456' },
        })
        expect(resolveTheme(theme, { accent: '#00ff00' })).toMatchObject({
            palette: { accent: '#00ff00' },
            colors: { TEXT_LINK: '#00ff00' },
        })
    })

    test('leaves the theme alone', () => {
        resolveTheme(theme, { accent: '#00ff00' })
        expect(theme.palette!.accent).toBe('var(--accent)')

        const plain: Theme = {
            format: 1,
            id: 'plain',
            name: 'Plain',
            version: '1.0.0',
            base: 'dark',
            palette: { accent: '#ffffff' },
        }
        expect(resolveTheme(plain, { accent: '#000000' })).toBe(plain)
    })
})

describe('the styles of a theme', () => {
    const compile = (values?: Record<string, unknown>) =>
        compileSheet(theme.styles!, sheetContextOf(theme, values))

    test('use the values of the settings', () => {
        expect(compile().rules).toMatchObject([
            {
                selector: { text: 'Avatar' },
                declarations: [{ key: 'borderRadius', value: 12 }],
            },
        ])
        expect(compile({ corners: 20 }).rules[0]!.declarations).toMatchObject([
            { value: 20 },
        ])
        expect(compile({ rounded: false }).rules).toStrictEqual([])
    })

    test('every kind of setting', () => {
        const context = sheetContextOf(theme, {
            corners: 6,
            rounded: false,
            density: 'compact',
        })

        expect(Object.fromEntries(context.variables)).toEqual({
            accent: { text: '#c9803a', match: '#c9803a' },
            corners: { text: '6px', match: '6px' },
            rounded: { text: 'off', match: 'off', on: false },
            density: { text: 'compact', match: 'compact' },
        })

        const { rules, errors } = compileSheet(
            [
                '@if --density = compact { Row { padding: 0 } }',
                '@if not --rounded { Avatar { border-radius: 0 } }',
                '@if --corners = 6px { Card { margin: var(--corners) } }',
                'Link { color: var(--accent) }',
            ].join('\n'),
            context,
        )
        expect(errors).toStrictEqual([])
        expect(rules.map(rule => rule.selector.text)).toStrictEqual([
            'Row',
            'Avatar',
            'Card',
            'Link',
        ])
    })
})
