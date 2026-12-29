import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

interface FakeNotice {
    id: string
    title: string
    body: string
    duration: number
    buttons: { text: string; onPress?(): void }[]
}

const Path = '/files/duskcord/updates.json'

const mocks = vi.hoisted(() => ({
    files: new Map<string, string>(),
    failWrites: { on: false },
    recovery: { on: false },
    onboardingShown: { on: true },
    preferences: { checkForUpdates: true },
    /** What runs once Discord has its connection. */
    connected: [] as (() => void)[],
    /** What the loader answers when asked for the update file. */
    answer: { value: { state: 'missing' } as object },
    fetched: [] as string[],
    notices: [] as FakeNotice[],
    windows: [] as string[][],
    windowFails: { on: false },
    pages: [] as string[],
}))

vi.mock('@duskcord/modules/native/fs', () => ({
    getConstants: () => ({ files: '/files' }),
    exists: async (path: string) => mocks.files.has(path),
    readFile: async (path: string) => mocks.files.get(path),
    writeFile: async (path: string, text: string) => {
        if (mocks.failWrites.on) throw new Error('Disk full')
        mocks.files.set(path, text)
    },
}))
vi.mock('@duskcord/plugins/_', () => ({
    get isDefaultsOnlyBoot() {
        return mocks.recovery.on
    },
}))
vi.mock('@duskcord/ui', () => ({
    showNotice: (notice: FakeNotice) => void mocks.notices.push(notice),
}))
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }))
vi.mock('~/connection', () => ({
    onceConnected: (run: () => void) => void mocks.connected.push(run),
}))
vi.mock('~/navigation', () => ({
    openSettingsPage: (route: string) => void mocks.pages.push(route),
}))
vi.mock('~/onboarding/storage', () => ({
    wasOnboardingShown: () => mocks.onboardingShown.on,
}))
vi.mock('~/plugins/start/settings/constants', () => ({
    Setting: { DuskcordUpdates: 'updates' },
    RouteNames: { updates: 'Duskcord Updates' },
}))
vi.mock('~/preferences', () => ({
    preferences: {
        whenLoaded: async () => {},
        get: (key: 'checkForUpdates') => mocks.preferences[key],
    },
}))
vi.mock('../native', () => ({
    fetchUpdateFile: async (url: string) => {
        mocks.fetched.push(url)
        return mocks.answer.value
    },
}))
vi.mock('../changelog', () => ({
    Changelog: ['1.15.0', '1.14.0', '1.13.0'].map(version => ({
        version,
        date: '2026-12-25',
        changes: { en: { new: [`News of ${version}`] } },
    })),
}))
vi.mock('../whats-new', () => ({
    openWhatsNew: (entries: { version: string }[]) => {
        if (mocks.windowFails.on) throw new Error('No window')
        mocks.windows.push(entries.map(entry => entry.version))
    },
}))

const release = (versionName: string, versionCode: number) => ({
    state: 'found',
    text: JSON.stringify({ format: 1, versionName, versionCode }),
})

const saved = () => JSON.parse(mocks.files.get(Path) ?? 'null')

/** Starts the app with the updates part, up to the moment after its wait. */
async function start() {
    vi.resetModules()
    const updates = await import('../index')

    for (const run of mocks.connected.splice(0)) run()
    await vi.advanceTimersByTimeAsync(updates.StartDelayMs)

    return updates
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(Date.UTC(2026, 11, 25))
    vi.stubGlobal('__BUILD_VERSION__', '1.15.0')
    vi.stubGlobal(
        '__BUILD_SOURCE_REPOSITORY_URL__',
        'https://github.com/duskcord/duskcord',
    )

    mocks.files.clear()
    mocks.failWrites.on = false
    mocks.recovery.on = false
    mocks.onboardingShown.on = true
    mocks.preferences.checkForUpdates = true
    mocks.connected.length = 0
    mocks.answer.value = { state: 'missing' }
    mocks.fetched.length = 0
    mocks.notices.length = 0
    mocks.windows.length = 0
    mocks.windowFails.on = false
    mocks.pages.length = 0
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe('after the start', () => {
    test('waits for the connection and a moment more', async () => {
        vi.resetModules()
        const { StartDelayMs } = await import('../index')
        mocks.files.set(Path, '{"format":1,"seen":"1.14.0"}')

        await vi.advanceTimersByTimeAsync(StartDelayMs * 10)
        expect(mocks.windows).toEqual([])
        expect(mocks.fetched).toEqual([])

        expect(mocks.connected).toHaveLength(1)
        mocks.connected[0]!()

        await vi.advanceTimersByTimeAsync(StartDelayMs - 1)
        expect(mocks.windows).toEqual([])

        await vi.advanceTimersByTimeAsync(1)
        expect(mocks.windows).toEqual([['1.15.0']])
        expect(mocks.fetched).toEqual([
            'https://github.com/duskcord/duskcord/releases/latest/download/update.json',
        ])
    })

    test('does nothing in Recovery Mode', async () => {
        mocks.recovery.on = true
        mocks.files.set(Path, '{"format":1,"seen":"1.14.0"}')

        await start()

        expect(mocks.windows).toEqual([])
        expect(mocks.fetched).toEqual([])
        expect(saved()).toEqual({ format: 1, seen: '1.14.0' })
    })
})

describe('the window after an update', () => {
    test('shows what changed since the version that the user saw, once', async () => {
        mocks.files.set(Path, '{"format":1,"seen":"1.13.0"}')

        await start()
        expect(mocks.windows).toEqual([['1.15.0', '1.14.0']])
        expect(saved()).toMatchObject({ seen: '1.15.0' })

        await start()
        expect(mocks.windows).toHaveLength(1)
    })

    test('stays closed on a new phone, and remembers the version', async () => {
        mocks.onboardingShown.on = false

        await start()

        expect(mocks.windows).toEqual([])
        expect(saved()).toMatchObject({ seen: '1.15.0' })
    })

    test('shows the installed version after an update from a version without this part', async () => {
        await start()

        expect(mocks.windows).toEqual([['1.15.0']])
    })

    test('still opens if its file can not be written, and once more after the next start', async () => {
        mocks.files.set(Path, '{"format":1,"seen":"1.14.0"}')
        mocks.failWrites.on = true

        await start()
        expect(mocks.windows).toEqual([['1.15.0']])
        expect(saved()).toEqual({ format: 1, seen: '1.14.0' })

        await start()
        expect(mocks.windows).toHaveLength(2)

        mocks.failWrites.on = false
        await start()
        await start()
        expect(mocks.windows).toHaveLength(3)
    })

    test('does not come back if it fails to open', async () => {
        mocks.files.set(Path, '{"format":1,"seen":"1.14.0"}')
        mocks.windowFails.on = true
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

        await start()
        expect(logged).toHaveBeenCalledTimes(1)
        expect(saved()).toMatchObject({ seen: '1.15.0' })

        mocks.windowFails.on = false
        await start()
        expect(mocks.windows).toEqual([])
        logged.mockRestore()
    })
})

describe('the check by itself', () => {
    test('asks for the newest release and tells about a newer one, once', async () => {
        mocks.files.set(Path, '{"format":1,"seen":"1.15.0"}')
        mocks.answer.value = release('1.16.0', 11600)

        await start()

        expect(mocks.fetched).toHaveLength(1)
        expect(mocks.notices).toHaveLength(1)
        expect(mocks.notices[0]).toMatchObject({
            id: 'duskcord-update',
            title: 'Duskcord 1.16.0 is out',
            duration: 15_000,
        })
        expect(saved()).toMatchObject({
            checkedAt: Date.UTC(2026, 11, 25) + 6000,
            latest: { versionName: '1.16.0', versionCode: 11600 },
            notified: '1.16.0',
        })

        mocks.notices[0]!.buttons[0]!.onPress!()
        expect(mocks.pages).toEqual(['Duskcord Updates'])

        // The same day and the same release
        await start()
        expect(mocks.fetched).toHaveLength(1)
        expect(mocks.notices).toHaveLength(1)
    })

    test('asks again a day later, and tells about the next release', async () => {
        mocks.files.set(Path, '{"format":1,"seen":"1.15.0"}')
        mocks.answer.value = release('1.16.0', 11600)
        await start()

        vi.setSystemTime(Date.UTC(2026, 11, 26, 1))
        mocks.answer.value = release('1.17.0', 11700)
        await start()

        expect(mocks.fetched).toHaveLength(2)
        expect(mocks.notices.map(notice => notice.title)).toEqual([
            'Duskcord 1.16.0 is out',
            'Duskcord 1.17.0 is out',
        ])
    })

    test('says nothing if the installed version is the newest', async () => {
        mocks.files.set(Path, '{"format":1,"seen":"1.15.0"}')
        mocks.answer.value = release('1.15.0', 11500)

        await start()

        expect(mocks.fetched).toHaveLength(1)
        expect(mocks.notices).toEqual([])
    })

    test('stays quiet if the check fails, and asks again at the next start', async () => {
        mocks.files.set(Path, '{"format":1,"seen":"1.15.0"}')
        mocks.answer.value = { state: 'failed', reason: 'network' }

        await start()
        expect(mocks.notices).toEqual([])
        expect(saved()).toEqual({ format: 1, seen: '1.15.0' })

        mocks.answer.value = release('1.16.0', 11600)
        await start()
        expect(mocks.fetched).toHaveLength(2)
        expect(mocks.notices).toHaveLength(1)
    })

    test('does not run with the switch off, but the window still shows', async () => {
        mocks.files.set(Path, '{"format":1,"seen":"1.14.0"}')
        mocks.preferences.checkForUpdates = false
        mocks.answer.value = release('1.16.0', 11600)

        await start()

        expect(mocks.windows).toEqual([['1.15.0']])
        expect(mocks.fetched).toEqual([])
        expect(mocks.notices).toEqual([])
    })

    test('still runs and tells if nothing can be written', async () => {
        mocks.files.set(Path, '{"format":1,"seen":"1.14.0"}')
        mocks.failWrites.on = true
        mocks.answer.value = release('1.16.0', 11600)

        await start()

        expect(mocks.windows).toEqual([['1.15.0']])
        expect(mocks.fetched).toHaveLength(1)
        expect(mocks.notices.map(notice => notice.title)).toEqual([
            'Duskcord 1.16.0 is out',
        ])
        expect(saved()).toEqual({ format: 1, seen: '1.14.0' })
    })

    test('still runs and tells if the window fails to open', async () => {
        mocks.files.set(Path, '{"format":1,"seen":"1.14.0"}')
        mocks.windowFails.on = true
        mocks.answer.value = release('1.16.0', 11600)
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

        await start()

        expect(mocks.fetched).toHaveLength(1)
        expect(mocks.notices).toHaveLength(1)
        logged.mockRestore()
    })
})

describe('notifyOfUpdate', () => {
    test('tells whether it showed a notice', async () => {
        mocks.files.set(Path, '{"format":1,"seen":"1.15.0"}')
        mocks.answer.value = release('1.16.0', 11600)
        mocks.preferences.checkForUpdates = false

        const { notifyOfUpdate } = await start()
        expect(await notifyOfUpdate()).toBe(false)

        const { checkForUpdates } = await import('../check')
        expect(await checkForUpdates()).toBe(true)

        expect(await notifyOfUpdate()).toBe(true)
        expect(await notifyOfUpdate()).toBe(false)
        expect(mocks.notices).toHaveLength(1)
    })
})
