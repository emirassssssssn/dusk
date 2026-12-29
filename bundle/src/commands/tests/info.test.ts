import { describe, expect, test } from 'vitest'
import { formatInfo, formatPluginList, plain } from '../info'
import type { AppFacts, InfoLabels, PluginListLabels } from '../info'

const infoLabels: InfoLabels = {
    loader: 'Loader',
    system: 'System',
    device: 'Device',
    language: 'Language',
    plugins: 'Plugins',
    pluginCount: (running, added) => `${running} running, ${added} added`,
}

const listLabels: PluginListLabels = {
    addedPlugins: count => `Added (${count})`,
    noAddedPlugins: 'Nothing added.',
    builtInPlugins: count => `${count} built in.`,
    andMore: count => `and ${count} more`,
}

const facts: AppFacts = {
    duskcord: '1.14.0-abc1234 (production)',
    discord: '360.9 (360009), stable',
    loader: 'Duskcord 2.3.0',
    reactNative: '0.81.0',
    react: '19.1.0',
    hermes: '96 (Release)',
    system: 'Android 14 (SDK 34)',
    device: 'Google Pixel 8',
    language: 'tr',
    runningPlugins: 21,
    addedPlugins: 4,
}

describe('plain', () => {
    test('keeps a name from mentioning anyone', () => {
        expect(plain('@everyone')).toBe('@​everyone')
        expect(plain('<@123>')).not.toContain('<@1')
    })

    test('keeps a name from changing the look of the message', () => {
        expect(plain('**bold** `code` _x_ ~~y~~ ||z||')).toBe(
            '\\*\\*bold\\*\\* \\`code\\` \\_x\\_ \\~\\~y\\~\\~ \\|\\|z\\|\\|',
        )
        expect(plain('[text](https://example.com)')).toBe(
            '\\[text\\]\\(https://example.com\\)',
        )
        expect(plain('> quote\n# heading')).toBe('\\> quote \\# heading')
    })

    test('leaves plain names alone', () => {
        expect(plain('Message Logger')).toBe('Message Logger')
        expect(plain('1.0.1-beta.2')).toBe('1.0.1-beta.2')
    })
})

describe('formatInfo', () => {
    test('lists every fact on its own line', () => {
        expect(formatInfo(facts, infoLabels).split('\n')).toEqual([
            '**Duskcord** 1.14.0-abc1234 \\(production\\)',
            '> **Discord:** 360.9 \\(360009\\), stable',
            '> **Loader:** Duskcord 2.3.0',
            '> **React Native:** 0.81.0',
            '> **React:** 19.1.0',
            '> **Hermes:** 96 \\(Release\\)',
            '> **System:** Android 14 \\(SDK 34\\)',
            '> **Device:** Google Pixel 8',
            '> **Language:** tr',
            '> **Plugins:** 21 running, 4 added',
        ])
    })

    test('leaves out what is not known', () => {
        const text = formatInfo(
            { ...facts, discord: undefined, loader: undefined, device: '' },
            infoLabels,
        )

        expect(text).not.toContain('Discord:')
        expect(text).not.toContain('Loader:')
        expect(text).not.toContain('Device:')
        expect(text.split('\n')).toHaveLength(7)
    })
})

describe('formatPluginList', () => {
    test('lists the added plugins by name, then counts the built-in ones', () => {
        const text = formatPluginList(
            [
                { name: 'Quick Delete', version: '1.0.0' },
                { name: 'better themes', version: '3.0.1' },
                { name: 'Account Switcher', version: '1.2.0' },
            ],
            17,
            listLabels,
        )

        expect(text.split('\n')).toEqual([
            '**Added (3)**',
            '> Account Switcher `1.2.0`',
            '> better themes `3.0.1`',
            '> Quick Delete `1.0.0`',
            '17 built in.',
        ])
    })

    test('says so when nothing was added', () => {
        expect(formatPluginList([], 17, listLabels)).toBe(
            'Nothing added.\n17 built in.',
        )
        expect(formatPluginList([], 0, listLabels)).toBe('Nothing added.')
    })

    test('a name can not mention anyone', () => {
        const text = formatPluginList(
            [{ name: '@everyone `x`', version: '1.0.0' }],
            0,
            listLabels,
        )

        expect(text).not.toContain('@everyone')
        expect(text).toContain('> @​everyone \\`x\\` `1.0.0`')
    })

    test('a long list fits one message and tells how many are left out', () => {
        const added = Array.from({ length: 200 }, (_, index) => ({
            name: `Plugin number ${String(index).padStart(3, '0')}`,
            version: '1.0.0',
        }))

        const text = formatPluginList(added, 17, listLabels)
        const lines = text.split('\n')
        const shown = lines.filter(line => line.startsWith('> Plugin')).length

        expect(text.length).toBeLessThanOrEqual(1800)
        expect(shown).toBeGreaterThan(40)
        expect(lines.at(-2)).toBe(`> and ${200 - shown} more`)
        expect(lines.at(-1)).toBe('17 built in.')
    })

    test('never cuts off just one plugin to say that one is left out', () => {
        const added = [
            { name: 'A'.repeat(40), version: '1.0.0' },
            { name: 'B'.repeat(40), version: '1.0.0' },
        ]
        // Room for both lines and nothing else
        const full = formatPluginList(added, 0, listLabels)
        const text = formatPluginList(added, 0, listLabels, full.length)

        expect(text).toBe(full)
    })
})
