import { inLanguage } from '@duskcord/utils/intl'
import { describe, expect, test } from 'vitest'
import {
    actionFor,
    buildCard,
    GuildInviteType,
    initialsOf,
    isNewerVersion,
    readPalette,
} from '../card'
import { t } from '../messages'
import type { CardTexts, EmbedPalette } from '../card'

const texts: CardTexts = {
    header: 'DUSKCORD PLUGIN',
    subtitle: (version, author) => `Version ${version} by ${author}`,
    install: 'Install',
    update: 'Update',
    open: 'Open',
}

const palette: EmbedPalette = {
    baseColors: {
        backgroundColor: -14803426,
        borderColor: 268435455,
        headerColor: -4868683,
        thumbnailCornerRadius: 15,
    },
    colors: {
        headerColor: -4868683,
        titleColor: -855310,
        subtitleColor: -4868683,
        thumbnailBackgroundColor: -11644840,
        acceptLabelGreenColor: -1,
        acceptLabelGreenBackgroundColor: -14384058,
        bodyTextColor: -2368549,
    },
}

const info = { name: 'Quick Notes', version: '1.2.0', author: 'someone' }

// What the chat of Discord 352.6 and 360.9 refuses a card without
const RequiredKeys = [
    'backgroundColor',
    'borderColor',
    'headerColor',
    'headerText',
    'type',
]

// Every key that the card of an invite takes in Discord 352.6 and 360.9
const KnownKeys = new Set([
    ...RequiredKeys,
    'acceptLabelBackgroundColor',
    'acceptLabelBorderColor',
    'acceptLabelColor',
    'acceptLabelText',
    'bodyText',
    'bodyTextColor',
    'canBeAccepted',
    'channelIcon',
    'channelName',
    'embedCanBeTapped',
    'memberText',
    'onlineText',
    'resolvingGradientEnd',
    'resolvingGradientStart',
    'splashHasRadialGradient',
    'splashOpacity',
    'splashUrl',
    'inviteSplash',
    'subtitle',
    'subtitleColor',
    'thumbnailBackgroundColor',
    'thumbnailCornerRadius',
    'thumbnailText',
    'thumbnailUrl',
    'titleColor',
    'titleText',
    'badgeIconUrl',
])

describe('readPalette', () => {
    test('takes the colors of Discord', () => {
        expect(readPalette(palette)).toEqual(palette)
    })

    test('refuses what is no palette', () => {
        expect(readPalette(undefined)).toBeUndefined()
        expect(readPalette(null)).toBeUndefined()
        expect(readPalette('dark')).toBeUndefined()
        expect(readPalette({})).toBeUndefined()
        expect(readPalette({ baseColors: palette.baseColors })).toBeUndefined()
        expect(readPalette({ colors: palette.colors })).toBeUndefined()
        expect(
            readPalette({ baseColors: null, colors: palette.colors }),
        ).toBeUndefined()
    })

    test.each(['backgroundColor', 'borderColor', 'headerColor'])(
        'refuses a palette without %s',
        key => {
            const baseColors = { ...palette.baseColors, [key]: undefined }
            expect(
                readPalette({ baseColors, colors: palette.colors }),
            ).toBeUndefined()
        },
    )

    test('refuses colors that are no whole numbers', () => {
        for (const color of ['#ffffff', 1.5, Number.NaN, null]) {
            const baseColors = { ...palette.baseColors, borderColor: color }
            expect(
                readPalette({ baseColors, colors: palette.colors }),
            ).toBeUndefined()
        }
    })
})

describe('initialsOf', () => {
    test('takes the first letters of the first two words', () => {
        expect(initialsOf('Quick Notes')).toBe('QN')
        expect(initialsOf('Better Themes Studio')).toBe('BT')
    })

    test('takes one letter of a single word', () => {
        expect(initialsOf('Notepad')).toBe('N')
    })

    test('splits at dots, dashes and underscores', () => {
        expect(initialsOf('double-tap.actions')).toBe('DT')
        expect(initialsOf('message_logger')).toBe('ML')
    })

    test('makes capitals', () => {
        expect(initialsOf('quick notes')).toBe('QN')
    })

    test('skips marks and takes digits', () => {
        expect(initialsOf('(Beta) 2048')).toBe('B2')
        expect(initialsOf('  !! Notes')).toBe('N')
    })

    test('keeps letters of other alphabets whole', () => {
        expect(initialsOf('Çok Özel')).toBe('ÇÖ')
        expect(initialsOf('😀 Notes')).toBe('N')
    })

    test('gives a mark for a name without letters', () => {
        expect(initialsOf('')).toBe('?')
        expect(initialsOf('---')).toBe('?')
    })
})

describe('buildCard', () => {
    test('has every key that the chat can not do without', () => {
        const card = buildCard(info, 'install', palette, texts)

        for (const key of RequiredKeys) expect(card).toHaveProperty(key)
        expect(Number.isInteger(card.backgroundColor)).toBe(true)
        expect(Number.isInteger(card.borderColor)).toBe(true)
        expect(Number.isInteger(card.headerColor)).toBe(true)
    })

    test('has only keys that the chat knows', () => {
        const card = buildCard(info, 'install', palette, texts)

        for (const key of Object.keys(card))
            expect(KnownKeys.has(key), key).toBe(true)
    })

    test('says what the plugin is', () => {
        const card = buildCard(info, 'install', palette, texts)

        expect(card).toMatchObject({
            headerText: 'DUSKCORD PLUGIN',
            titleText: 'Quick Notes',
            subtitle: 'Version 1.2.0 by someone',
            thumbnailText: 'QN',
            acceptLabelText: 'Install',
            embedCanBeTapped: true,
            canBeAccepted: true,
            type: GuildInviteType,
        })
    })

    test.each([
        ['install', 'Install'],
        ['update', 'Update'],
        ['open', 'Open'],
    ] as const)('labels the button for %s', (action, label) => {
        expect(buildCard(info, action, palette, texts).acceptLabelText).toBe(
            label,
        )
    })

    test('takes the colors of the palette', () => {
        const card = buildCard(info, 'install', palette, texts)

        expect(card).toMatchObject({
            backgroundColor: -14803426,
            borderColor: 268435455,
            headerColor: -4868683,
            thumbnailCornerRadius: 15,
            titleColor: -855310,
            subtitleColor: -4868683,
            thumbnailBackgroundColor: -11644840,
            acceptLabelColor: -1,
            acceptLabelBackgroundColor: -14384058,
        })
    })

    test('has no text under the title, which Discord draws without a button', () => {
        const card = buildCard(info, 'install', palette, texts)

        expect(card).not.toHaveProperty('bodyText')
        expect(card).not.toHaveProperty('bodyTextColor')
    })

    test('leaves out the colors that the palette lacks', () => {
        const bare: EmbedPalette = {
            baseColors: { backgroundColor: 1, borderColor: 2, headerColor: 3 },
            colors: { titleColor: '#fff', subtitleColor: 1.5 },
        }
        const card = buildCard(info, 'install', bare, texts)

        expect(card.headerColor).toBe(3)
        for (const key of [
            'titleColor',
            'subtitleColor',
            'thumbnailBackgroundColor',
            'acceptLabelColor',
            'acceptLabelBackgroundColor',
        ])
            expect(card).not.toHaveProperty(key)
    })

    test('is plain data', () => {
        const card = buildCard(info, 'install', palette, texts)
        expect(JSON.parse(JSON.stringify(card))).toEqual(card)
    })

    test('does not change the palette', () => {
        const copy = JSON.parse(JSON.stringify(palette))
        buildCard(info, 'update', palette, texts)

        expect(palette).toEqual(copy)
    })
})

describe('isNewerVersion', () => {
    test('compares by the numbers', () => {
        expect(isNewerVersion('1.2.0', '1.1.9')).toBe(true)
        expect(isNewerVersion('1.10.0', '1.9.0')).toBe(true)
        expect(isNewerVersion('2.0.0', '1.99.99')).toBe(true)
        expect(isNewerVersion('1.1.9', '1.2.0')).toBe(false)
    })

    test('says no for the same version', () => {
        expect(isNewerVersion('1.2.0', '1.2.0')).toBe(false)
        expect(isNewerVersion('1.2', '1.2.0')).toBe(false)
    })

    test('reads a version with fewer or more numbers', () => {
        expect(isNewerVersion('1.2.0.1', '1.2.0')).toBe(true)
        expect(isNewerVersion('1.3', '1.2.9')).toBe(true)
    })

    test('looks only at the numbers before a label', () => {
        expect(isNewerVersion('1.3.0-beta', '1.2.0')).toBe(true)
        expect(isNewerVersion('1.2.0-beta', '1.2.0')).toBe(false)
    })

    test('says no for what is no version', () => {
        expect(isNewerVersion('latest', '1.0.0')).toBe(false)
        expect(isNewerVersion('1.0.0', 'x.y')).toBe(false)
        expect(isNewerVersion('', '')).toBe(false)
    })
})

describe('actionFor', () => {
    test('installs a plugin that is not there', () => {
        expect(actionFor('1.0.0', undefined, false)).toBe('install')
        expect(actionFor('1.0.0', undefined, true)).toBe('install')
    })

    test('updates to a newer version that the plugin manager lists', () => {
        expect(actionFor('1.1.0', '1.0.0', true)).toBe('update')
    })

    test('opens the plugin if the plugin manager lists no update', () => {
        // Its updates page would have nothing to show for this plugin
        expect(actionFor('1.1.0', '1.0.0', false)).toBe('open')
    })

    test('opens the plugin that is already as new', () => {
        expect(actionFor('1.0.0', '1.0.0', false)).toBe('open')
        expect(actionFor('1.0.0', '1.4.0', false)).toBe('open')
        // An update to a version above the linked one is not what the link is about
        expect(actionFor('1.0.0', '1.4.0', true)).toBe('open')
    })
})

describe('the texts of a card', () => {
    test('name the author, or leave that part out', () => {
        expect(t.subtitle('1.0.0', 'someone')).toBe('Version 1.0.0 by someone')
        expect(t.subtitle('1.0.0', '')).toBe('Version 1.0.0')

        expect(inLanguage('tr', () => t.subtitle('1.0.0', 'someone'))).toBe(
            'Sürüm 1.0.0, someone',
        )
        expect(inLanguage('tr', () => t.subtitle('1.0.0', ''))).toBe(
            'Sürüm 1.0.0',
        )
    })
})
