import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Theme } from '../types'

interface FakeRepo {
    url: string
    enabled: boolean
    internal: boolean
    name: string | null
    /** The JSON text that the loader gives. Nothing stands for a repository that was not read yet. */
    themes?: string
}

const state = vi.hoisted(() => ({
    repos: [] as FakeRepo[],
    listeners: new Map<string, ((event?: unknown) => void)[]>(),
    reads: 0,
    /** The loader is older than themes in repositories. */
    isOld: false,
    refreshErrors: [] as { url: string; error: unknown }[],
    refreshes: 0,
}))

vi.mock('@duskcord/plugins/_/repositories', () => ({
    async listRepos() {
        state.reads++
        return state.repos.map(repo => ({ ...repo }))
    },
    async listRepoThemes(url: string) {
        if (state.isOld)
            throw new Error(
                'Call failed: java.lang.Error: Native bridge method not registered: duskcord.plugins.repos.listThemes',
            )
        const repo = state.repos.find(repo => repo.url === url)
        if (repo?.themes === undefined) throw new Error('Not read yet')
        return repo.themes
    },
    isMissingNativeMethod: (error: unknown) =>
        String(error).includes('Native bridge method not registered'),
    async refreshAllRepos() {
        state.refreshes++
        return { refreshed: [], errors: state.refreshErrors }
    },
    repoEvents: {
        on(event: string, listener: (event?: unknown) => void) {
            state.listeners.set(event, [
                ...(state.listeners.get(event) ?? []),
                listener,
            ])
        },
    },
}))

const First = 'https://example.com/a/index.json'
const Second = 'https://example.org/b/index.json'

const theme = (id: string, version = '1.0.0', extra: object = {}) => ({
    format: 1,
    id,
    name: id[0]!.toUpperCase() + id.slice(1),
    version,
    base: 'dark',
    palette: { accent: '#c9803a' },
    ...extra,
})

const themes = (entries: Record<string, unknown>) => JSON.stringify(entries)

const repo = (given: Partial<FakeRepo> = {}): FakeRepo => ({
    url: First,
    enabled: true,
    internal: false,
    name: 'First',
    themes: themes({
        ember: {
            theme: theme('ember'),
            url: 'https://example.com/a/ember.json',
            updated: '2026-12-20',
        },
    }),
    ...given,
})

async function start() {
    vi.resetModules()
    return await import('../catalog')
}

function emit(event: string, payload?: unknown) {
    for (const listener of state.listeners.get(event) ?? []) listener(payload)
}

const settle = () => new Promise(done => setTimeout(done))

const added = (installed: Theme[], sources: Record<string, unknown> = {}) =>
    ({ installed, sources }) as Parameters<
        Awaited<ReturnType<typeof start>>['getThemeUpdates']
    >[0]

beforeEach(() => {
    state.repos = [repo()]
    state.listeners.clear()
    state.reads = 0
    state.isOld = false
    state.refreshErrors = []
    state.refreshes = 0
})

describe('reading the themes of repositories', () => {
    test('reads each one as a theme', async () => {
        const { loadThemeCatalog, catalogStore } = await start()
        expect(catalogStore.getState()).toMatchObject({
            offers: [],
            loadedAt: 0,
            isLoading: false,
        })

        const loading = loadThemeCatalog()
        expect(catalogStore.getState().isLoading).toBe(true)
        await loading

        const { offers, problems, isLoading, loadedAt } =
            catalogStore.getState()
        expect(offers).toEqual([
            {
                theme: { ...theme('ember') },
                repoUrl: First,
                repoName: 'First',
                url: 'https://example.com/a/ember.json',
                updated: '2026-12-20',
            },
        ])
        expect(problems).toEqual([])
        expect(isLoading).toBe(false)
        expect(loadedAt).toBeGreaterThan(0)
    })

    test('entries that are no theme are problems, and the others stay', async () => {
        state.repos = [
            repo({
                themes: themes({
                    ember: { theme: theme('ember'), url: 5, updated: null },
                    broken: { theme: { ...theme('broken'), base: 'pink' } },
                    other: { theme: theme('another') },
                    none: 5,
                }),
            }),
        ]
        const { loadThemeCatalog, catalogStore } = await start()
        await loadThemeCatalog()

        const { offers, problems } = catalogStore.getState()
        expect(offers.map(offer => offer.theme.id)).toEqual(['ember'])
        expect(offers[0]).not.toHaveProperty('url')
        expect(offers[0]).not.toHaveProperty('updated')
        expect(problems).toEqual([
            {
                repoUrl: First,
                id: 'broken',
                error: expect.stringContaining('"base"'),
            },
            {
                repoUrl: First,
                id: 'other',
                error: expect.stringContaining('"another"'),
            },
            { repoUrl: First, id: 'none', error: 'The entry is no object.' },
        ])
    })

    test('only from repositories that are on and were read', async () => {
        state.repos = [
            repo({ enabled: false }),
            repo({ url: Second, internal: true }),
            repo({ url: 'https://example.net/index.json', themes: undefined }),
            repo({ url: 'https://example.dev/index.json', themes: 'not json' }),
        ]
        const { loadThemeCatalog, catalogStore } = await start()
        await loadThemeCatalog()

        expect(catalogStore.getState().offers).toEqual([])
    })

    test('an app that is too old lists none, and says so', async () => {
        state.isOld = true
        const { loadThemeCatalog, catalogStore } = await start()
        await loadThemeCatalog()

        expect(catalogStore.getState()).toMatchObject({
            offers: [],
            isUnsupported: true,
        })
    })

    test('a list that fails keeps the one before', async () => {
        const { loadThemeCatalog, catalogStore } = await start()
        await loadThemeCatalog()

        state.repos = null as never
        await loadThemeCatalog()
        expect(catalogStore.getState().offers).toHaveLength(1)
    })

    test('asking while it reads reads once more, after', async () => {
        const { loadThemeCatalog, catalogStore } = await start()
        const first = loadThemeCatalog()
        state.repos = [
            repo({ themes: themes({ slate: { theme: theme('slate') } }) }),
        ]
        const second = loadThemeCatalog()
        expect(second).toBe(first)
        await first

        expect(state.reads).toBe(2)
        expect(catalogStore.getState().offers[0]!.theme.id).toBe('slate')
    })

    test('follows the repositories', async () => {
        const { watchThemeCatalog, catalogStore } = await start()
        watchThemeCatalog()
        expect(state.reads).toBe(0)

        emit('repoState', { url: First, state: 'refreshing' })
        await settle()
        expect(state.reads).toBe(0)

        emit('repoState', { url: First, state: 'ready' })
        await settle()
        expect(catalogStore.getState().offers).toHaveLength(1)

        state.repos = []
        emit('listChanged')
        await settle()
        expect(catalogStore.getState().offers).toEqual([])
    })

    test('refreshing asks the servers first', async () => {
        state.refreshErrors = [{ url: Second, error: new Error('offline') }]
        const { refreshThemeCatalog, catalogStore } = await start()

        expect(await refreshThemeCatalog()).toEqual(state.refreshErrors)
        expect(state.refreshes).toBe(1)
        expect(catalogStore.getState().offers).toHaveLength(1)
    })
})

describe('offers', () => {
    const both = () => [
        repo({
            themes: themes({
                ember: { theme: theme('ember', '1.0.0') },
                slate: {
                    theme: theme('slate'),
                    url: 'https://example.com/a/slate.json',
                },
            }),
        }),
        repo({
            url: Second,
            name: 'Second',
            themes: themes({
                ember: {
                    theme: theme('ember', '2.0.0'),
                    url: 'https://example.org/b/ember.json',
                },
            }),
        }),
    ]

    test('one for each theme, from the first repository', async () => {
        state.repos = both()
        const { loadThemeCatalog, listThemeOffers, findThemeOffer } =
            await start()
        await loadThemeCatalog()

        const offers = listThemeOffers(added([]))
        expect(offers.map(o => [o.theme.id, o.repoUrl])).toEqual([
            ['ember', First],
            ['slate', First],
        ])
        expect(findThemeOffer('ember', added([]))?.repoUrl).toBe(First)
        expect(findThemeOffer('gone', added([]))).toBeUndefined()
    })

    test('an added theme keeps the repository it came from', async () => {
        state.repos = both()
        const { loadThemeCatalog, listThemeOffers, findThemeOffer } =
            await start()
        await loadThemeCatalog()

        const fromSecond = added([theme('ember') as Theme], {
            ember: { kind: 'repository', url: Second },
        })
        expect(
            listThemeOffers(fromSecond).map(o => [o.theme.id, o.repoUrl]),
        ).toEqual([
            ['ember', Second],
            ['slate', First],
        ])
        expect(findThemeOffer('ember', fromSecond)?.repoUrl).toBe(Second)
    })

    test('by the address of their file', async () => {
        state.repos = both()
        const { loadThemeCatalog, findThemeOfferByUrl } = await start()
        await loadThemeCatalog()

        expect(
            findThemeOfferByUrl('https://example.org/b/ember.json')?.theme
                .version,
        ).toBe('2.0.0')
        expect(
            findThemeOfferByUrl('https://example.com/a/slate.json')?.theme.id,
        ).toBe('slate')
        expect(
            findThemeOfferByUrl('https://example.com/a/x.json'),
        ).toBeUndefined()
    })
})

describe('updates', () => {
    test('come from the repository that a theme came from', async () => {
        state.repos = [
            repo({
                themes: themes({
                    ember: { theme: theme('ember', '1.2.0') },
                    slate: { theme: theme('slate', '1.10') },
                    dusk: { theme: theme('dusk', '1.0.0') },
                }),
            }),
            repo({
                url: Second,
                themes: themes({ pine: { theme: theme('pine', '9.0.0') } }),
            }),
        ]
        const { loadThemeCatalog, getThemeUpdates } = await start()
        await loadThemeCatalog()

        const updates = getThemeUpdates(
            added(
                [
                    theme('ember', '1.0.0'),
                    theme('slate', '1.9.5'),
                    theme('dusk', '1.0.0'),
                    theme('pine', '1.0.0'),
                    theme('copied', '1.0.0'),
                ] as Theme[],
                {
                    ember: { kind: 'repository', url: First },
                    slate: { kind: 'repository', url: First },
                    dusk: { kind: 'repository', url: First },
                    // Another repository has a theme with this ID
                    pine: { kind: 'repository', url: First },
                    copied: { kind: 'clipboard' },
                },
            ),
        )

        expect(
            updates.map(({ installed, offer }) => [
                installed.id,
                installed.version,
                offer.theme.version,
            ]),
        ).toEqual([
            ['ember', '1.0.0', '1.2.0'],
            ['slate', '1.9.5', '1.10'],
        ])
    })

    test('versions compare by their numbers', async () => {
        const { compareThemeVersions } = await start()
        expect(compareThemeVersions('1.10', '1.9')).toBe(1)
        expect(compareThemeVersions('1.0', '1.0.0')).toBe(0)
        expect(compareThemeVersions('2', '10')).toBe(-1)
        expect(compareThemeVersions('1.0.1', '1.0')).toBe(1)
    })
})

describe('what a theme is to the added ones', () => {
    type Standing = Awaited<ReturnType<typeof start>>['getThemeStanding']
    type Source = Parameters<Standing>[1]

    const FromFirst: Source = { kind: 'repository', url: First }
    const FromSecond: Source = { kind: 'repository', url: Second }
    const FromChat: Source = { kind: 'chat' }

    async function standingOf(
        shown: object,
        source: Source,
        given: {
            active?: object | null
            installed?: object[]
            sources?: Record<string, Source>
        } = {},
    ) {
        const { getThemeStanding } = await start()
        return getThemeStanding(shown as Theme, source, {
            active: (given.active ?? null) as Theme | null,
            installed: (given.installed ?? []) as Theme[],
            sources: given.sources ?? {},
        })
    }

    const ember = theme('ember', '1.0.0')
    const fromFirst = { installed: [ember], sources: { ember: FromFirst } }

    test('one that nobody added is new', async () => {
        expect(await standingOf(theme('ember'), FromFirst)).toEqual({
            added: undefined,
            isActive: false,
            isNewer: false,
            isOther: false,
        })
    })

    test('a newer version from the repository of the added one is an update', async () => {
        expect(
            await standingOf(theme('ember', '1.1.0'), FromFirst, {
                ...fromFirst,
                active: ember,
            }),
        ).toEqual({
            added: ember,
            isActive: true,
            isNewer: true,
            isOther: false,
        })
    })

    test('an older version from that repository turns on the added one', async () => {
        expect(
            await standingOf(theme('ember', '0.9.0'), FromFirst, fromFirst),
        ).toMatchObject({ added: ember, isNewer: false, isOther: false })
    })

    test('the same theme from anywhere is the added one', async () => {
        expect(
            await standingOf(theme('ember', '1.0.0'), FromChat, {
                ...fromFirst,
                active: ember,
            }),
        ).toEqual({
            added: ember,
            isActive: true,
            isNewer: false,
            isOther: false,
        })
    })

    test.each([
        ['from chat', FromChat],
        ['from another repository', FromSecond],
    ])(
        'another one with the same ID is no update, also with a higher version: %s',
        async (_, source) => {
            expect(
                await standingOf(theme('ember', '9.0.0'), source, {
                    ...fromFirst,
                    active: ember,
                }),
            ).toEqual({
                added: ember,
                isActive: false,
                isNewer: false,
                isOther: true,
            })
        },
    )

    test('a theme from the clipboard has no repository to update from', async () => {
        expect(
            await standingOf(theme('ember', '1.1.0'), FromFirst, {
                installed: [ember],
                sources: { ember: { kind: 'clipboard' } },
            }),
        ).toMatchObject({ isNewer: false, isOther: true })
    })

    test('a theme that is on but not added, like a built-in one, is on only as itself', async () => {
        const builtIn = theme('nightfall')
        expect(
            await standingOf(theme('nightfall'), FromChat, { active: builtIn }),
        ).toMatchObject({ added: undefined, isActive: true, isOther: false })
        expect(
            await standingOf(theme('nightfall', '2.0.0'), FromChat, {
                active: builtIn,
            }),
        ).toMatchObject({ added: undefined, isActive: false, isOther: false })
    })
})
