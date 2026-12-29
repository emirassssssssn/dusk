import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ThemeOffer } from '../catalog'

const state = vi.hoisted(() => ({ reads: 0 }))

vi.mock('@duskcord/plugins/_/repositories', () => ({
    async listRepos() {
        state.reads++
        return []
    },
    listRepoThemes: async () => '{}',
    isMissingNativeMethod: () => false,
    refreshAllRepos: async () => ({ refreshed: [], errors: [] }),
    repoEvents: { on() {} },
}))

const { currentItemOf, themeCardsOf, themesInText } = await import('../cards')
const { catalogStore } = await import('../catalog')
const { MaxThemeLength } = await import('../parse')

const theme = (id: string, extra: object = {}) => ({
    format: 1,
    id,
    name: id[0]!.toUpperCase() + id.slice(1),
    version: '1.0.0',
    base: 'dark',
    palette: { accent: '#c4a7e7' },
    ...extra,
})

const json = (value: unknown) => JSON.stringify(value, null, 2)
const block = (value: unknown, language = 'json') =>
    `\`\`\`${language}\n${json(value)}\n\`\`\``

const Repo = 'https://example.com/themes/index.json'
const DuskUrl = 'https://example.com/themes/dusk.json'

const offer = (given: Partial<ThemeOffer> = {}): ThemeOffer => ({
    theme: themesInText(json(theme('dusk')))[0]!,
    repoUrl: Repo,
    repoName: 'Example',
    url: DuskUrl,
    ...given,
})

/** A list that was just read, so that nothing reads it again. */
function setOffers(offers: ThemeOffer[]) {
    catalogStore.setState({ offers, loadedAt: Date.now(), isLoading: false })
}

let nextId = 0
/** A message with an ID of its own, as every test starts with no themes kept. */
const message = (content: string, extra: object = {}) => ({
    id: `m${++nextId}`,
    content,
    ...extra,
})

beforeEach(() => {
    state.reads = 0
    setOffers([])
})

describe('themes in a text', () => {
    test('are read from a code block, with or without a language', () => {
        expect(themesInText(`Try it:\n${block(theme('dusk'))}`)).toEqual([
            expect.objectContaining({ id: 'dusk', name: 'Dusk' }),
        ])
        expect(themesInText(block(theme('dusk'), ''))).toHaveLength(1)
        expect(themesInText(block(theme('dusk'), 'JSON'))).toHaveLength(1)
        expect(themesInText(block(theme('dusk'), 'json5'))).toHaveLength(1)
        // All in one line
        expect(
            themesInText(`\`\`\`${JSON.stringify(theme('dusk'))}\`\`\``),
        ).toHaveLength(1)
    })

    test('are read from a whole message that is one theme', () => {
        expect(themesInText(`  ${json(theme('dusk'))}\n`)).toEqual([
            expect.objectContaining({ id: 'dusk' }),
        ])
    })

    test('are read from a message written on Windows', () => {
        const text = block(theme('dusk')).replaceAll('\n', '\r\n')

        expect(themesInText(text)).toHaveLength(1)
    })

    test('are not read from text around a theme without a code block', () => {
        expect(themesInText(`look ${json(theme('dusk'))} nice`)).toEqual([])
    })

    test('leave out code that is no theme', () => {
        expect(themesInText('hello')).toEqual([])
        expect(themesInText(block({ hello: 'world' }))).toEqual([])
        expect(themesInText('```json\n{ "base": "dark", oops }\n```')).toEqual(
            [],
        )
        // A theme that breaks a rule
        expect(themesInText(block(theme('Not An ID')))).toEqual([])
    })

    test('go on after a block that is no theme', () => {
        const text = [block({ base: 'nothing' }), block(theme('dusk'))].join(
            '\n',
        )

        expect(themesInText(text).map(theme => theme.id)).toEqual(['dusk'])
    })

    test('count each theme once, and at most three', () => {
        const text = ['dusk', 'dusk', 'mist', 'fog', 'ash']
            .map(id => block(theme(id)))
            .join('\n')

        expect(themesInText(text).map(theme => theme.id)).toEqual([
            'dusk',
            'mist',
            'fog',
        ])
    })

    test('leave out a block that is too long for a theme', () => {
        const long = theme('dusk', { description: 'a'.repeat(MaxThemeLength) })

        expect(themesInText(block(long))).toEqual([])
    })
})

describe('the theme cards of a message', () => {
    test('are there for a link to a theme that a repository offers', () => {
        const dusk = offer()
        setOffers([dusk])

        expect(themeCardsOf(message(`Look: ${DuskUrl}`))).toEqual([
            { theme: dusk.theme, offer: dusk },
        ])
        expect(
            themeCardsOf(message('Look: https://example.com/other.json')),
        ).toEqual([])
    })

    test('are there for a link in an embed', () => {
        const dusk = offer()
        setOffers([dusk])

        expect(
            themeCardsOf(message('', { embeds: [{ url: DuskUrl }] })),
        ).toEqual([{ theme: dusk.theme, offer: dusk }])
    })

    test('have the links first, and each theme once', () => {
        const dusk = offer()
        setOffers([dusk])
        const text = [
            block(theme('mist')),
            block(theme('dusk')),
            `and ${DuskUrl}`,
        ].join('\n')

        expect(
            themeCardsOf(message(text)).map(item => [
                item.theme.id,
                Boolean(item.offer),
            ]),
        ).toEqual([
            ['dusk', true],
            ['mist', false],
        ])
    })

    test('take no more places than they get', () => {
        const text = ['dusk', 'mist', 'fog']
            .map(id => block(theme(id)))
            .join('\n')

        expect(
            themeCardsOf(message(text), 1).map(item => item.theme.id),
        ).toEqual(['dusk'])
        expect(themeCardsOf(message(text), 0)).toEqual([])
    })

    test('do no work without a place', () => {
        catalogStore.setState({ offers: [], loadedAt: 0, isLoading: false })

        expect(themeCardsOf(message('https://example.com/a.json'), 0)).toEqual(
            [],
        )
        expect(state.reads).toBe(0)
    })

    test('read each message once until it changes', () => {
        const first = message(block(theme('dusk')))
        const themes = themeCardsOf(first).map(item => item.theme)

        expect(themeCardsOf(first).map(item => item.theme)).toEqual(themes)
        expect(themeCardsOf(first)[0]!.theme).toBe(themes[0])

        // An edit
        const edited = { ...first, content: block(theme('mist')) }
        expect(themeCardsOf(edited).map(item => item.theme.id)).toEqual([
            'mist',
        ])
    })

    test('read a message without an ID too', () => {
        expect(
            themeCardsOf({ content: block(theme('dusk')) }).map(
                item => item.theme.id,
            ),
        ).toEqual(['dusk'])
    })

    test('read the list of themes when a link first asks, and once it is old', async () => {
        catalogStore.setState({ offers: [], loadedAt: 0, isLoading: false })

        themeCardsOf(message('just text'))
        expect(state.reads).toBe(0)

        themeCardsOf(message('https://example.com/a.json'))
        expect(state.reads).toBe(1)
        expect(catalogStore.getState().isLoading).toBe(true)

        // Being read already, so it is not read once more after that
        themeCardsOf(message('https://example.com/b.json'))
        await vi.waitFor(() =>
            expect(catalogStore.getState().isLoading).toBe(false),
        )
        expect(state.reads).toBe(1)
    })

    test('do not read a list that is new', () => {
        themeCardsOf(message('https://example.com/a.json'))

        expect(state.reads).toBe(0)
    })
})

describe('what a card opens', () => {
    test('is the theme of a message as it is', () => {
        const item = { theme: themesInText(block(theme('dusk')))[0]! }

        expect(currentItemOf(item)).toBe(item)
    })

    test('is what the repository offers now', () => {
        const old = offer()
        const newer = offer({
            theme: themesInText(json(theme('dusk', { version: '1.1.0' })))[0]!,
        })
        setOffers([newer])

        expect(currentItemOf({ theme: old.theme, offer: old })).toEqual({
            theme: newer.theme,
            offer: newer,
        })
    })

    test('is nothing once no repository that is on offers it', () => {
        const old = offer()

        expect(currentItemOf({ theme: old.theme, offer: old })).toBeUndefined()

        // Another repository with the same address is not the one that the card was for
        setOffers([offer({ repoUrl: 'https://example.org/index.json' })])
        expect(currentItemOf({ theme: old.theme, offer: old })).toBeUndefined()
    })
})
