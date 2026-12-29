import { beforeEach, describe, expect, test, vi } from 'vitest'

interface FakeRepo {
    url: string
    enabled: boolean
    internal: boolean
    name: string | null
    /** Versions of plugins by ID, each with the address of its file. Nothing stands for a repository that was not read yet. */
    plugins?: Record<string, Record<string, string | null>>
}

const state = vi.hoisted(() => ({
    repos: [] as FakeRepo[],
    listeners: new Map<string, ((event?: unknown) => void)[]>(),
    /** How often the list of repositories was read. */
    reads: 0,
    failsToList: false,
    /** Holds every read back until it is called. */
    gate: undefined as Promise<void> | undefined,
}))

vi.mock('@duskcord/plugins/_/repositories', () => ({
    async listRepos() {
        state.reads++
        await state.gate
        if (state.failsToList) throw new Error('The loader is busy')
        return state.repos.map(repo => ({ ...repo }))
    },
    async listRepoPlugins(url: string) {
        const repo = state.repos.find(repo => repo.url === url)
        if (!repo?.plugins) throw new Error('Not read yet')

        return Object.entries(repo.plugins).map(([id, versions]) => ({
            id,
            name: id,
            author: 'someone',
            versions: Object.fromEntries(
                Object.entries(versions).map(([version, url]) => [
                    version,
                    { url, size: 1 },
                ]),
            ),
        }))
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

const Folder = 'https://example.com/plugins/'
const Index = `${Folder}index.json`
const Notes = `${Folder}notes-1.0.0.zip`
const Dice = `${Folder}dice-2.0.0.zip`

const repo = (given: Partial<FakeRepo> = {}): FakeRepo => ({
    url: Index,
    enabled: true,
    internal: false,
    name: 'Example',
    plugins: { notes: { '1.0.0': Notes } },
    ...given,
})

/** Starts over, like a new start of the app. */
async function start() {
    vi.resetModules()
    return await import('../catalog')
}

function emit(event: string, payload?: unknown) {
    for (const listener of state.listeners.get(event) ?? []) listener(payload)
}

/** Waits for what is being read. */
const settle = () => new Promise(done => setTimeout(done))

beforeEach(() => {
    state.repos = [repo()]
    state.listeners.clear()
    state.reads = 0
    state.failsToList = false
    state.gate = undefined
    vi.useRealTimers()
})

describe('loadCatalog', () => {
    test('offers the files of a repository that is turned on', async () => {
        const { findOffer, hasOffers, loadCatalog } = await start()
        expect(hasOffers()).toBe(false)

        await loadCatalog()

        expect(hasOffers()).toBe(true)
        expect(findOffer(Notes)).toMatchObject({
            id: 'notes',
            url: Notes,
            version: '1.0.0',
            repoUrl: Index,
            repoName: 'Example',
        })
        expect(findOffer(Dice)).toBeUndefined()
    })

    test.each([
        ['is turned off', { enabled: false }],
        ['holds the built-in plugins', { internal: true }],
        ['was not read from its server yet', { plugins: undefined }],
        ['has an address without a folder', { url: 'https://example.com' }],
    ])('offers nothing of a repository that %s', async (_, given) => {
        state.repos = [repo(given)]
        const { hasOffers, loadCatalog } = await start()
        await loadCatalog()

        expect(hasOffers()).toBe(false)
    })

    test('offers no file outside of the folder of the repository', async () => {
        state.repos = [
            repo({
                plugins: {
                    notes: {
                        '1.0.0': Notes,
                        // A link that many messages have, which must never get a card
                        '0.9.0': 'https://discord.gg/duskcord',
                        '0.8.0': 'https://example.com/elsewhere/notes.zip',
                        '0.7.0': null,
                    },
                },
            }),
        ]
        const { findOffer, loadCatalog } = await start()
        await loadCatalog()

        expect(findOffer(Notes)).toBeDefined()
        expect(findOffer('https://discord.gg/duskcord')).toBeUndefined()
        expect(
            findOffer('https://example.com/elsewhere/notes.zip'),
        ).toBeUndefined()
    })

    test('lets the first repository win a file that two of them list', async () => {
        state.repos = [
            repo({ name: 'First' }),
            // Its index is in the same folder
            repo({ url: `${Folder}other.json`, name: 'Second' }),
        ]
        const { findOffer, loadCatalog } = await start()
        await loadCatalog()

        expect(findOffer(Notes)?.repoName).toBe('First')
    })

    test('keeps the list that it had when the loader fails', async () => {
        const { findOffer, loadCatalog } = await start()
        await loadCatalog()

        state.failsToList = true
        await loadCatalog()

        expect(findOffer(Notes)).toBeDefined()
    })

    test('reads once more for a request that came while it was reading', async () => {
        let open!: () => void
        state.gate = new Promise(done => {
            open = done
        })
        const { findOffer, loadCatalog } = await start()

        const first = loadCatalog()
        // The first read already has the old list of repositories
        await Promise.resolve()
        state.repos = [repo({ plugins: { dice: { '2.0.0': Dice } } })]
        const second = loadCatalog()
        expect(second).toBe(first)

        state.gate = undefined
        open()
        await first

        expect(state.reads).toBe(2)
        expect(findOffer(Dice)).toBeDefined()
        expect(findOffer(Notes)).toBeUndefined()
    })
})

describe('hasOffers', () => {
    test('reads an old list again, also while it is empty', async () => {
        vi.useFakeTimers()
        vi.setSystemTime(1_800_000_000_000)
        state.repos = [repo({ enabled: false })]
        const { hasOffers, loadCatalog } = await start()
        await loadCatalog()
        expect(hasOffers()).toBe(false)
        expect(state.reads).toBe(1)

        // The repository goes on without an event that tells of it
        state.repos = [repo()]
        vi.setSystemTime(1_800_000_000_000 + 9 * 60 * 1000)
        expect(hasOffers()).toBe(false)
        expect(state.reads).toBe(1)

        vi.setSystemTime(1_800_000_000_000 + 11 * 60 * 1000)
        expect(hasOffers()).toBe(false)
        expect(state.reads).toBe(2)

        await loadCatalog()
        expect(hasOffers()).toBe(true)
    })
})

describe('isOffered', () => {
    test('says no once the repository of a card is off or gone', async () => {
        const { findOffer, isOffered, loadCatalog } = await start()
        await loadCatalog()
        const offer = findOffer(Notes)!
        expect(isOffered(offer)).toBe(true)

        state.repos = [repo({ enabled: false })]
        await loadCatalog()
        expect(isOffered(offer)).toBe(false)
    })

    test('says no if another repository offers the file now', async () => {
        const { findOffer, isOffered, loadCatalog } = await start()
        await loadCatalog()
        const offer = findOffer(Notes)!

        state.repos = [repo({ url: `${Folder}other.json` })]
        await loadCatalog()
        expect(isOffered(offer)).toBe(false)
    })
})

describe('watchCatalog', () => {
    test('reads the list at the start', async () => {
        const { hasOffers, watchCatalog } = await start()
        watchCatalog()
        await settle()

        expect(state.reads).toBe(1)
        expect(hasOffers()).toBe(true)
    })

    test('reads again after a repository was read from its server', async () => {
        state.repos = [repo({ plugins: undefined })]
        const { hasOffers, watchCatalog } = await start()
        watchCatalog()
        await settle()
        expect(hasOffers()).toBe(false)

        state.repos = [repo()]
        emit('repoState', { url: Index, state: 'refreshing' })
        await settle()
        expect(state.reads).toBe(1)

        emit('repoState', { url: Index, state: 'ready' })
        await settle()
        expect(state.reads).toBe(2)
        expect(hasOffers()).toBe(true)
    })

    test('reads again after the list of repositories changed', async () => {
        const { findOffer, watchCatalog } = await start()
        watchCatalog()
        await settle()
        expect(findOffer(Notes)).toBeDefined()

        // The user turns the repository off
        state.repos = [repo({ enabled: false })]
        emit('listChanged')
        await settle()

        expect(state.reads).toBe(2)
        expect(findOffer(Notes)).toBeUndefined()
    })
})
