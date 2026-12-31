import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Theme } from '../types'

const state = vi.hoisted(() => ({
    files: new Map<string, string>(),
    notices: [] as {
        id?: string
        title: string
        buttons?: { text: string; onPress?(): void }[]
    }[],
    opened: [] as string[],
    failsToWrite: false,
}))

vi.mock('@duskcord/modules/native/fs', () => ({
    getConstants: () => ({ files: '/files' }),
    existsSync: (path: string) => state.files.has(path),
    readFile: async (path: string) => state.files.get(path),
    writeFile: async (path: string, text: string) => {
        if (state.failsToWrite) throw new Error('No room')
        state.files.set(path, text)
    },
}))
vi.mock('@duskcord/ui', () => ({
    showNotice: (notice: (typeof state.notices)[number]) => {
        state.notices.push(notice)
    },
}))
// The real stores need the loader, these only hold the state
vi.mock('../store', async () => {
    const { createStore } = await import('zustand/vanilla')
    return {
        themesStore: createStore(() => ({
            installed: [] as Theme[],
            sources: {} as Record<string, unknown>,
        })),
    }
})
vi.mock('@duskcord/plugins/_/repositories', () => ({
    repoEvents: { on() {} },
}))
vi.mock('../../navigation', () => ({
    openSettingsPage: (route: string) => {
        state.opened.push(route)
        return true
    },
}))

const Path = '/files/duskcord/theme-updates.json'
const Repo = 'https://example.com/index.json'

const theme = (id: string, version: string): Theme => ({
    format: 1,
    id,
    name: id[0]!.toUpperCase() + id.slice(1),
    version,
    base: 'dark',
    palette: { accent: '#c9803a' },
})

async function start(installed: Theme[], offered: Theme[]) {
    vi.resetModules()
    const { themesStore } = await import('../store')
    const { catalogStore } = await import('../catalog')
    themesStore.setState({
        installed,
        sources: Object.fromEntries(
            installed.map(({ id }) => [id, { kind: 'repository', url: Repo }]),
        ),
    })
    catalogStore.setState({
        offers: offered.map(offered => ({
            theme: offered,
            repoUrl: Repo,
            repoName: 'Example',
        })),
    })
    return await import('../ui/updates')
}

beforeEach(() => {
    state.files.clear()
    state.notices = []
    state.opened = []
    state.failsToWrite = false
})

describe('notices of theme updates', () => {
    test('tell of each version once', async () => {
        const { notifyOfThemeUpdates } = await start(
            [theme('ember', '1.0.0')],
            [theme('ember', '1.1.0')],
        )

        expect((await notifyOfThemeUpdates()).length).toBe(1)
        expect(state.notices).toMatchObject([
            { id: 'duskcord-theme-updates', title: 'New version of Ember' },
        ])
        expect(JSON.parse(state.files.get(Path)!)).toEqual({
            format: 1,
            told: ['ember@1.1.0'],
        })

        // The same version again, also after a restart
        const again = await start(
            [theme('ember', '1.0.0')],
            [theme('ember', '1.1.0')],
        )
        expect(await again.notifyOfThemeUpdates()).toEqual([])
        expect(state.notices).toHaveLength(1)

        // A newer one is news
        const newer = await start(
            [theme('ember', '1.0.0')],
            [theme('ember', '1.2.0')],
        )
        expect((await newer.notifyOfThemeUpdates()).length).toBe(1)
        expect(state.notices).toHaveLength(2)
    })

    test('of several themes as one', async () => {
        const { notifyOfThemeUpdates } = await start(
            [theme('ember', '1.0.0'), theme('slate', '1.0.0')],
            [theme('ember', '2.0.0'), theme('slate', '1.0.1')],
        )
        await notifyOfThemeUpdates()

        expect(state.notices).toMatchObject([
            { title: 'New versions of 2 themes' },
        ])

        state.notices[0]!.buttons![0]!.onPress!()
        expect(state.opened).toEqual(['Duskcord Themes'])
    })

    test('say nothing without updates, and forget those that are gone', async () => {
        state.files.set(
            Path,
            JSON.stringify({ format: 1, told: ['gone@1.0.0', 5] }),
        )
        const { notifyOfThemeUpdates } = await start(
            [theme('ember', '1.1.0')],
            [theme('ember', '1.1.0')],
        )

        expect(await notifyOfThemeUpdates()).toEqual([])
        expect(state.notices).toEqual([])
        expect(JSON.parse(state.files.get(Path)!).told).toEqual([])
    })

    test('remember what they told while a repository is missing, and forget versions that the theme has', async () => {
        const first = await start(
            [theme('ember', '1.0.0')],
            [theme('ember', '1.1.0')],
        )
        await first.notifyOfThemeUpdates()
        expect(state.notices).toHaveLength(1)

        // The repository was not read at this start
        const missing = await start([theme('ember', '1.0.0')], [])
        expect(await missing.notifyOfThemeUpdates()).toEqual([])
        expect(JSON.parse(state.files.get(Path)!).told).toEqual(['ember@1.1.0'])

        const back = await start(
            [theme('ember', '1.0.0')],
            [theme('ember', '1.1.0')],
        )
        expect(await back.notifyOfThemeUpdates()).toEqual([])
        expect(state.notices).toHaveLength(1)

        // Updated, so that version is no news anymore
        const updated = await start([theme('ember', '1.1.0')], [])
        await updated.notifyOfThemeUpdates()
        expect(JSON.parse(state.files.get(Path)!).told).toEqual([])
    })

    test('a broken file tells again, and a file that fails to save stops nothing', async () => {
        state.files.set(Path, 'not json')
        state.failsToWrite = true
        const { notifyOfThemeUpdates } = await start(
            [theme('ember', '1.0.0')],
            [theme('ember', '1.1.0')],
        )

        expect((await notifyOfThemeUpdates()).length).toBe(1)
        expect(state.notices).toHaveLength(1)
    })
})
