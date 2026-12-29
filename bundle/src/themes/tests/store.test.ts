import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { defineModule, reset } from '../../../lib/modules/tests/harness'
import { nativeCalls } from '../../../lib/modules/tests/mocks/native'
import { BuiltInThemes } from '../builtin'
import discordColors from './discord-colors.json'
import type { FC, ReactElement } from 'react'
import type { Theme } from '../types'

const { files, recovery, writeDelays } = vi.hoisted(() => ({
    files: new Map<string, string>(),
    writeDelays: [] as number[],
    recovery: { on: false },
}))

vi.mock('@duskcord/modules/native/fs', () => ({
    getConstants: () => ({ files: '/files' }),
    existsSync: (path: string) => files.has(path),
    readFileSync: (path: string) => files.get(path),
    writeFile: async (path: string, text: string) => {
        await new Promise(done => setTimeout(done, writeDelays.shift()))
        files.set(path, text)
    },
}))
vi.mock('@duskcord/plugins/_', () => ({
    get isDefaultsOnlyBoot() {
        return recovery.on
    },
}))
// There is no renderer here, so components are called directly
vi.mock('@duskcord/react', () => ({
    React: {
        createElement,
        useMemo: (create: () => unknown) => create(),
        useSyncExternalStore: (_: unknown, get: () => unknown) => get(),
    },
}))
vi.mock('@duskcord/discord/flux', () => ({
    getStore: (name: string, callback: (store: unknown) => void) =>
        name === 'ThemeStore' && callback(themeStore),
}))
const Path = '/files/duskcord/themes.json'
const [, DeepSea, Nightfall] = BuiltInThemes as [Theme, Theme, Theme]
const Custom: Theme = {
    format: 1,
    id: 'custom',
    name: 'Custom',
    version: '1.0.0',
    base: 'light',
    colors: { TEXT_LINK: '#123456' },
}
const FromClipboard = { kind: 'clipboard' } as const
/** A theme whose background is a setting. */
const Tunable: Theme = {
    format: 2,
    id: 'tunable',
    name: 'Tunable',
    version: '1.0.0',
    base: 'dark',
    palette: { background: 'var(--background)' },
    settings: [
        {
            id: 'background',
            label: 'Background',
            type: 'color',
            default: '#101820',
        },
        { id: 'rounded', label: 'Rounded', type: 'toggle', default: true },
    ],
    styles: '@if --rounded { Avatar { border-radius: 99 } }',
}

class ThemeStore {
    emitChange = vi.fn()
    get theme() {
        return 'midnight'
    }
}

let themeStore: ThemeStore
let colors: typeof discordColors

const RootThemeContextProvider = () => null
const AppRootThemeContextProvider = () => null
/** What the rest of Discord gets. */
let design: { RootThemeContextProvider: FC<object> }

/** Starts the app like `src/preinit.ts` does, with modules like in Discord 352.6. */
async function start() {
    vi.resetModules()
    reset()
    themeStore = new (class extends ThemeStore {
        override get theme() {
            return 'midnight'
        }
    })()
    colors = structuredClone(discordColors)

    await import('../preinit')

    // Reads its color while it starts, like many modules of Discord do
    let early: string | undefined
    defineModule(587, module => {
        Object.assign(module.exports, {
            default: { unsafe_rawColors: colors.raw },
            RawColor: colors.raw,
            SemanticColor: colors.semantic,
        })
    })
    defineModule(11707, module => {
        early = __r(587).default.unsafe_rawColors.NEUTRAL_86
        Object.assign(module.exports, {
            RootThemeContextProvider,
            DisableCustomTheme: () => null,
        })
    })
    // Passes the theme on, but isn't the one with the context
    defineModule(17316, module => {
        Object.assign(module.exports, {
            RootThemeContextProvider: AppRootThemeContextProvider,
        })
    })
    // Copies it while it starts
    defineModule(13171, module => {
        design = Object.assign(module.exports, {
            RootThemeContextProvider: __r(11707).RootThemeContextProvider,
        })
    })
    expect(__r(17316).RootThemeContextProvider).toBe(
        AppRootThemeContextProvider,
    )
    __r(13171)

    await new Promise(resolve => setTimeout(resolve))

    return { early, ...(await import('../store')) }
}

/** What Discord's theme context gets. */
function renderRoot(props: object = {}): Record<string, any> {
    const element = design.RootThemeContextProvider(props) as ReactElement<
        Record<string, any>
    >
    expect(element.type).toBe(RootThemeContextProvider)
    return element.props
}

const saved = () => JSON.parse(files.get(Path) ?? 'null')
const sentColors = () =>
    nativeCalls
        .filter(([name]) => name === 'duskcord.themes.setColors')
        .map(([, [selection]]) => JSON.parse((selection as string) ?? 'null'))
/** The theme of each sending of colors, and whether the app is to keep them. */
const sentThemes = () =>
    nativeCalls
        .filter(([name]) => name === 'duskcord.themes.setColors')
        .map(([, [selection, isKept]]) => [
            selection === null ? null : JSON.parse(selection as string).theme,
            isKept,
        ])

const background = () =>
    (colors.raw as Record<string, string>)[
        colors.semantic.BACKGROUND_BASE_LOWER.darker.raw
    ]

beforeEach(() => {
    files.clear()
    recovery.on = false
})

describe('without a theme', () => {
    test('Discord looks like Discord', async () => {
        const { getShownTheme } = await start()

        expect(getShownTheme()).toBeNull()
        expect(colors).toEqual(discordColors)
        expect(themeStore.theme).toBe('midnight')
        expect(
            renderRoot({ theme: 'midnight', enabledExperiments: ['a'] }),
        ).toEqual({
            theme: 'midnight',
            enabledExperiments: ['a'],
        })
        expect(renderRoot().enabledExperiments).toBeUndefined()
        expect(files.size).toBe(0)
    })
})

describe('with a theme', () => {
    test('colors are ready before Discord reads them', async () => {
        files.set(Path, JSON.stringify({ format: 1, active: 'deep-sea' }))

        const { early, getShownTheme } = await start()
        expect(getShownTheme()).toEqual(DeepSea)
        expect(early).toBe('#0c1b26')
        expect(themeStore.theme).toBe('darker')
    })

    test('everything changes without a restart', async () => {
        const { chooseTheme } = await start()
        const before = renderRoot({ enabledExperiments: ['a'] })

        await chooseTheme(DeepSea)
        expect(background()).toBe('#0c1b26')
        expect(themeStore.theme).toBe('darker')
        expect(themeStore.emitChange).toHaveBeenCalledTimes(1)

        const first = renderRoot({ enabledExperiments: ['a'] })
        expect(first.enabledExperiments).toHaveLength(2)
        expect(first.enabledExperiments[0]).toBe('a')

        await chooseTheme(Nightfall)
        const second = renderRoot({ enabledExperiments: ['a'] })
        expect(background()).toBe('#15172b')
        expect(second.enabledExperiments).not.toEqual(first.enabledExperiments)

        await chooseTheme(null)
        expect(colors).toEqual(discordColors)
        expect(themeStore.theme).toBe('midnight')
        expect(renderRoot({ enabledExperiments: ['a'] })).toEqual(before)
        expect(themeStore.emitChange).toHaveBeenCalledTimes(3)
    })

    test('it is there after a restart', async () => {
        const { chooseTheme } = await start()
        await chooseTheme(DeepSea)
        expect(saved()).toEqual({
            format: 1,
            active: 'deep-sea',
            installed: [],
        })

        const { getShownTheme, chooseTheme: chooseAgain } = await start()
        expect(getShownTheme()).toEqual(DeepSea)

        await chooseAgain(null)
        expect((await start()).getShownTheme()).toBeNull()
    })

    test('the app gets the colors', async () => {
        const { chooseTheme } = await start()

        await chooseTheme(Custom)
        await chooseTheme(null)
        expect(sentColors()).toEqual([
            {
                plugin: 'duskcord',
                group: 'themes',
                theme: 'custom',
                values: {
                    raw: {},
                    semantic: { light: { TEXT_LINK: '#123456' } },
                },
            },
            null,
        ])
    })

    test('a theme that fails keeps the one before', async () => {
        const { chooseTheme, getShownTheme } = await start()
        await chooseTheme(DeepSea)

        const broken = { ...Custom, palette: { accent: null } } as never
        Object.defineProperty(broken, 'colors', {
            get() {
                throw new Error('broken')
            },
        })
        await expect(chooseTheme(broken)).rejects.toThrow('broken')

        expect(getShownTheme()).toEqual(DeepSea)
        expect(background()).toBe('#0c1b26')
        expect(saved().active).toBe('deep-sea')
    })

    test('fast changes save the last one', async () => {
        const { chooseTheme } = await start()
        writeDelays.push(20, 10, 0)
        await Promise.all([
            chooseTheme(DeepSea),
            chooseTheme(null),
            chooseTheme(Nightfall),
        ])
        expect(saved().active).toBe('nightfall')
    })
})

describe('themes of the user', () => {
    test('stay after a restart', async () => {
        const { installTheme, chooseTheme, keepTheme } = await start()
        await installTheme(Custom, FromClipboard)
        await chooseTheme(Custom)
        await keepTheme()

        const { themesStore } = await start()
        expect(themesStore.getState()).toMatchObject({
            active: Custom,
            installed: [Custom],
        })
        expect(themeStore.theme).toBe('light')
    })

    test('update when added again', async () => {
        const { installTheme, chooseTheme, themesStore } = await start()
        await installTheme(Custom, FromClipboard)
        await chooseTheme(Custom)

        const updated = { ...Custom, colors: { TEXT_LINK: '#654321' } }
        await installTheme(updated, FromClipboard)

        expect(themesStore.getState().installed).toEqual([updated])
        expect(
            (colors.raw as Record<string, string>)[
                colors.semantic.TEXT_LINK.light.raw
            ],
        ).toBe('#654321')
    })

    test('can not replace a built-in one', async () => {
        const { installTheme, themesStore } = await start()
        await expect(
            installTheme({ ...Custom, id: 'deep-sea' }, FromClipboard),
        ).rejects.toThrow('already has a theme')
        expect(themesStore.getState().installed).toEqual([])
    })

    test('turn off when removed', async () => {
        const { installTheme, chooseTheme, removeTheme, themesStore } =
            await start()
        await installTheme(Custom, FromClipboard)
        await chooseTheme(Custom)
        await removeTheme('custom')

        expect(themesStore.getState()).toMatchObject({
            active: null,
            installed: [],
        })
        expect(colors).toEqual(discordColors)
        expect(saved()).toEqual({ format: 1, active: null, installed: [] })
        expect(themesStore.getState().sources).toEqual({})
    })

    test('can be removed while another is on', async () => {
        const { installTheme, chooseTheme, removeTheme, getShownTheme } =
            await start()
        await installTheme(Custom, FromClipboard)
        await chooseTheme(DeepSea)
        await removeTheme('custom')
        expect(getShownTheme()).toEqual(DeepSea)
    })
})

describe('a broken file', () => {
    test.each([
        ['no JSON', '{'],
        ['nothing', 'null'],
        ['a theme that is gone', '{ "format": 1, "active": "gone" }'],
        ['a wrong list', '{ "format": 1, "active": "gone", "installed": 5 }'],
    ])('starts without a theme (%s)', async (_, text) => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        files.set(Path, text)

        const { getShownTheme } = await start()
        expect(getShownTheme()).toBeNull()
        expect(colors).toEqual(discordColors)
    })

    test('keeps the themes that work', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        files.set(
            Path,
            JSON.stringify({
                format: 1,
                active: 'custom',
                installed: [{ id: 'broken' }, Custom],
            }),
        )

        const { themesStore } = await start()
        expect(themesStore.getState()).toMatchObject({
            active: Custom,
            installed: [Custom],
        })
    })
})

describe('recovery mode', () => {
    beforeEach(() => {
        recovery.on = true
        files.set(Path, JSON.stringify({ format: 1, active: 'deep-sea' }))
    })

    test('looks like Discord', async () => {
        const { getShownTheme, themesStore, previewTheme } = await start()

        expect(themesStore.getState().active).toEqual(DeepSea)
        expect(getShownTheme()).toBeNull()
        expect(colors).toEqual(discordColors)
        expect(themeStore.theme).toBe('midnight')
        expect(renderRoot().enabledExperiments).toBeUndefined()
        expect(previewTheme(DeepSea, ['BACKGROUND_BASE_LOWER'])).toEqual([
            '#0c1b26',
        ])
    })

    test('can choose a theme for the next start', async () => {
        const { chooseTheme } = await start()
        await chooseTheme(Nightfall)

        expect(colors).toEqual(discordColors)
        expect(themeStore.emitChange).not.toHaveBeenCalled()
        expect(saved().active).toBe('nightfall')
        expect(sentColors()).toMatchObject([
            { theme: 'nightfall', values: { raw: { NEUTRAL_86: '#15172b' } } },
        ])
    })

    test('can turn the theme off for the next start', async () => {
        const { chooseTheme } = await start()
        await chooseTheme(null)
        expect(saved().active).toBeNull()
        expect(sentColors()).toEqual([null])

        recovery.on = false
        expect((await start()).getShownTheme()).toBeNull()
    })
})

describe('keeping a look', () => {
    afterEach(() => {
        vi.useRealTimers()
    })

    test('an added theme shows at once, and goes to the file only once it is kept', async () => {
        const {
            installTheme,
            chooseTheme,
            keepTheme,
            hasUnkeptTheme,
            themesStore,
        } = await start()
        await installTheme(Custom, FromClipboard)
        await chooseTheme(Custom)

        expect(themeStore.theme).toBe('light')
        expect(hasUnkeptTheme()).toBe(true)
        expect(themesStore.getState().revertAt).toBeGreaterThan(Date.now())
        expect(saved()).toMatchObject({ active: null, installed: [Custom] })

        await keepTheme()
        expect(hasUnkeptTheme()).toBe(false)
        expect(themesStore.getState().revertAt).toBeNull()
        expect(saved()).toEqual({
            format: 1,
            active: 'custom',
            installed: [Custom],
            sources: { custom: FromClipboard },
        })
    })

    test('says what waits for an answer', async () => {
        const {
            installTheme,
            chooseTheme,
            keepTheme,
            setThemeValues,
            getUnkeptChange,
        } = await start()
        expect(getUnkeptChange()).toBeNull()

        await installTheme(Tunable, FromClipboard)
        await chooseTheme(Tunable)
        expect(getUnkeptChange()).toBe('theme')

        await keepTheme()
        expect(getUnkeptChange()).toBeNull()

        await setThemeValues(Tunable, { rounded: false })
        expect(getUnkeptChange()).toBe('settings')

        await keepTheme()
        await installTheme({ ...Tunable, version: '2.0.0' }, FromClipboard)
        expect(getUnkeptChange()).toBe('version')

        await chooseTheme(null)
        expect(getUnkeptChange()).toBeNull()
    })

    test('a theme that was not kept is gone after a restart', async () => {
        const { installTheme, chooseTheme } = await start()
        await installTheme(Custom, FromClipboard)
        await chooseTheme(Custom)

        const { themesStore, getShownTheme } = await start()
        expect(getShownTheme()).toBeNull()
        expect(themesStore.getState().installed).toEqual([Custom])
    })

    test('the theme from before comes back when the time is up', async () => {
        const {
            installTheme,
            chooseTheme,
            onThemeReverted,
            KeepSeconds,
            themesStore,
        } = await start()
        await installTheme(Custom, FromClipboard)
        await chooseTheme(DeepSea)
        const reverted = vi.fn()
        onThemeReverted(reverted)

        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
        await chooseTheme(Custom)
        expect(themeStore.theme).toBe('light')

        await vi.advanceTimersByTimeAsync(KeepSeconds * 1000 - 1)
        expect(reverted).not.toHaveBeenCalled()

        await vi.advanceTimersByTimeAsync(1)
        expect(reverted).toHaveBeenCalledTimes(1)
        expect(themesStore.getState()).toMatchObject({
            active: DeepSea,
            revertAt: null,
        })
        expect(background()).toBe('#0c1b26')
        expect(themeStore.theme).toBe('darker')
        expect(sentColors().at(-1)).toMatchObject({ theme: 'deep-sea' })
    })

    test('keeping stops the countdown', async () => {
        const {
            installTheme,
            chooseTheme,
            keepTheme,
            onThemeReverted,
            KeepSeconds,
        } = await start()
        await installTheme(Custom, FromClipboard)
        const reverted = vi.fn()
        onThemeReverted(reverted)

        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
        await chooseTheme(Custom)
        const keeping = keepTheme()
        await vi.advanceTimersByTimeAsync(KeepSeconds * 1000 * 2)
        await keeping

        expect(reverted).not.toHaveBeenCalled()
        expect(themeStore.theme).toBe('light')
        expect(saved().active).toBe('custom')
    })

    test('Discord and the themes of Duskcord are kept at once', async () => {
        const { installTheme, chooseTheme, keepTheme, hasUnkeptTheme } =
            await start()
        await installTheme(Custom, FromClipboard)
        await chooseTheme(Custom)
        await keepTheme()

        await chooseTheme(DeepSea)
        expect(hasUnkeptTheme()).toBe(false)
        expect(saved().active).toBe('deep-sea')

        await chooseTheme(Custom)
        await chooseTheme(null)
        expect(hasUnkeptTheme()).toBe(false)
        expect(saved().active).toBeNull()
    })

    test('the same theme added again needs no answer', async () => {
        const { installTheme, chooseTheme, keepTheme, hasUnkeptTheme } =
            await start()
        await installTheme(Custom, FromClipboard)
        await chooseTheme(Custom)
        await keepTheme()

        await installTheme(structuredClone(Custom), { kind: 'file' })
        expect(hasUnkeptTheme()).toBe(false)
        expect(saved().sources).toEqual({ custom: { kind: 'file' } })
    })

    test('an update of the theme that is on shows, and goes back when it is not kept', async () => {
        const {
            installTheme,
            chooseTheme,
            keepTheme,
            revertTheme,
            hasUnkeptTheme,
            themesStore,
        } = await start()
        await installTheme(Custom, FromClipboard)
        await chooseTheme(Custom)
        await keepTheme()

        const updated = {
            ...Custom,
            version: '1.1.0',
            colors: { TEXT_LINK: '#654321' },
        }
        await installTheme(updated, FromClipboard)

        expect(themesStore.getState().active).toEqual(updated)
        expect(hasUnkeptTheme()).toBe(true)
        // The file has the version that was kept
        expect(saved().installed).toEqual([Custom])

        await revertTheme()
        expect(themesStore.getState()).toMatchObject({
            active: Custom,
            installed: [Custom],
        })
        expect(
            (colors.raw as Record<string, string>)[
                colors.semantic.TEXT_LINK.light.raw
            ],
        ).toBe('#123456')

        await installTheme(updated, FromClipboard)
        await keepTheme()
        expect(saved().installed).toEqual([updated])
    })

    test('a new choice drops changes that wait for their answer', async () => {
        const {
            installTheme,
            chooseTheme,
            keepTheme,
            setThemeValues,
            themesStore,
        } = await start()
        await installTheme(Tunable, FromClipboard)
        await chooseTheme(Tunable)
        await keepTheme()
        await setThemeValues(Tunable, { background: '#203040' })

        await chooseTheme(DeepSea)
        await chooseTheme(Tunable)

        expect(themesStore.getState().values).toEqual({})
        expect(background()).toBe('#101820')
    })

    test('the kept theme can not change while another one waits for its answer', async () => {
        const {
            installTheme,
            chooseTheme,
            keepTheme,
            revertTheme,
            themesStore,
        } = await start()
        await installTheme(Custom, FromClipboard)
        await installTheme(Tunable, FromClipboard)
        await chooseTheme(Custom)
        await keepTheme()
        await chooseTheme(Tunable)

        const updated = {
            ...Custom,
            version: '1.1.0',
            colors: { TEXT_LINK: '#654321' },
        }
        // Going back to the kept theme would undo it
        await expect(
            installTheme(updated, { kind: 'repository', url: 'https://a.b/' }),
        ).rejects.toThrow('Keep the theme that shows')
        expect(themesStore.getState()).toMatchObject({
            installed: [Custom, Tunable],
            sources: { custom: FromClipboard },
        })
        // The same theme again changes nothing
        await installTheme(Custom, FromClipboard)

        await revertTheme()
        await installTheme(updated, FromClipboard)
        await keepTheme()
        expect(saved().installed).toEqual([updated, Tunable])
    })

    test('the app keeps the colors that were kept, and only shows those that wait for an answer', async () => {
        const { installTheme, chooseTheme, keepTheme, revertTheme } =
            await start()
        await installTheme(Custom, FromClipboard)

        await chooseTheme(Custom)
        expect(sentThemes()).toEqual([['custom', false]])

        await revertTheme()
        expect(sentThemes().at(-1)).toEqual([null, true])

        await chooseTheme(Custom)
        await keepTheme()
        expect(sentThemes().slice(-2)).toEqual([
            ['custom', false],
            ['custom', true],
        ])

        // Nothing waits, so nothing is sent
        const count = sentThemes().length
        await keepTheme()
        expect(sentThemes()).toHaveLength(count)

        // Kept at once, and sent once
        await chooseTheme(DeepSea)
        expect(sentThemes().slice(count)).toEqual([['deep-sea', true]])
    })

    test('removing the kept theme keeps the one that shows', async () => {
        const {
            installTheme,
            chooseTheme,
            keepTheme,
            removeTheme,
            hasUnkeptTheme,
            themesStore,
        } = await start()
        await installTheme(Custom, FromClipboard)
        await installTheme(Tunable, FromClipboard)
        await chooseTheme(Custom)
        await keepTheme()
        await chooseTheme(Tunable)

        await removeTheme('custom')
        expect(hasUnkeptTheme()).toBe(false)
        expect(themesStore.getState()).toMatchObject({
            active: Tunable,
            installed: [Tunable],
        })
        expect(saved()).toMatchObject({
            active: 'tunable',
            installed: [Tunable],
        })
    })

    test('in recovery mode, only Discord and the themes of Duskcord can be chosen', async () => {
        recovery.on = true
        const { installTheme, chooseTheme, setThemeValues, themesStore } =
            await start()
        await installTheme(Tunable, FromClipboard)

        await expect(chooseTheme(Tunable)).rejects.toThrow('normal start')
        expect(themesStore.getState().active).toBeNull()

        files.set(
            Path,
            JSON.stringify({
                format: 1,
                active: 'tunable',
                installed: [Tunable],
            }),
        )
        const after = await start()
        await expect(
            after.setThemeValues(Tunable, { rounded: false }),
        ).rejects.toThrow('normal start')
        expect(setThemeValues).toBeTypeOf('function')

        // An update of the theme that is on would wait for an answer that nobody can give
        const updated = { ...Tunable, version: '2.0.0' }
        await expect(
            after.installTheme(updated, FromClipboard),
        ).rejects.toThrow('normal start')
        expect(after.themesStore.getState().installed).toEqual([Tunable])
        expect(after.themesStore.getState().revertAt).toBeNull()

        // The same version again changes nothing that shows
        await after.installTheme(Tunable, FromClipboard)
        expect(after.themesStore.getState().revertAt).toBeNull()
    })
})

describe('settings of a theme', () => {
    test('change its colors, and have to be kept', async () => {
        const {
            installTheme,
            chooseTheme,
            keepTheme,
            revertTheme,
            setThemeValues,
            hasUnkeptTheme,
            themesStore,
        } = await start()
        await installTheme(Tunable, FromClipboard)
        await chooseTheme(Tunable)
        await keepTheme()
        expect(background()).toBe('#101820')

        themeStore.emitChange.mockClear()
        await setThemeValues(Tunable, { background: '#203040' })
        expect(background()).toBe('#203040')
        expect(themeStore.emitChange).toHaveBeenCalledTimes(1)
        expect(hasUnkeptTheme()).toBe(true)
        expect(sentColors().at(-1)).toMatchObject({
            theme: 'tunable',
            values: { raw: { NEUTRAL_86: '#203040' } },
        })

        await revertTheme()
        expect(background()).toBe('#101820')
        expect(themesStore.getState().values).toEqual({})

        await setThemeValues(Tunable, { background: '#203040' })
        await keepTheme()
        expect(saved().settings).toEqual({ tunable: { background: '#203040' } })

        const restarted = await start()
        expect(restarted.themesStore.getState().values).toEqual({
            tunable: { background: '#203040' },
        })
        expect(background()).toBe('#203040')
    })

    test('a change that leaves the colors as they are does not make the styles again', async () => {
        const {
            installTheme,
            chooseTheme,
            keepTheme,
            setThemeValues,
            hasUnkeptTheme,
            themesStore,
        } = await start()
        await installTheme(Tunable, FromClipboard)
        await chooseTheme(Tunable)
        await keepTheme()

        themeStore.emitChange.mockClear()
        await setThemeValues(Tunable, { rounded: false })
        expect(themeStore.emitChange).not.toHaveBeenCalled()
        expect(hasUnkeptTheme()).toBe(true)

        // Back to what was kept, so there is nothing to ask
        await setThemeValues(Tunable, { rounded: true })
        expect(hasUnkeptTheme()).toBe(false)
        expect(themesStore.getState().revertAt).toBeNull()
    })

    test('only values that differ from the defaults are saved', async () => {
        const {
            installTheme,
            chooseTheme,
            keepTheme,
            setThemeValues,
            resetThemeValues,
            themesStore,
        } = await start()
        await installTheme(Tunable, FromClipboard)
        await chooseTheme(Tunable)
        await setThemeValues(Tunable, { background: '#101820', rounded: false })
        expect(themesStore.getState().values).toEqual({
            tunable: { rounded: false },
        })

        await resetThemeValues(Tunable)
        await keepTheme()
        expect(saved().settings).toBeUndefined()
    })

    test('values that a setting can not hold are its default', async () => {
        const { installTheme, chooseTheme, setThemeValues, themesStore } =
            await start()
        await installTheme(Tunable, FromClipboard)
        await chooseTheme(Tunable)
        await setThemeValues(Tunable, {
            background: 'red',
            rounded: 'yes' as never,
            unknown: true,
        })

        expect(themesStore.getState().values).toEqual({})
    })

    test('only the theme that is on can change them', async () => {
        const { installTheme, setThemeValues } = await start()
        await installTheme(Tunable, FromClipboard)

        await expect(
            setThemeValues(Tunable, { rounded: false }),
        ).rejects.toThrow('Only the theme that is on')
    })

    test('values that a new version can not hold go', async () => {
        const {
            installTheme,
            chooseTheme,
            keepTheme,
            setThemeValues,
            themesStore,
        } = await start()
        await installTheme(Tunable, FromClipboard)
        await chooseTheme(Tunable)
        await setThemeValues(Tunable, { background: '#203040', rounded: false })
        await keepTheme()

        const updated: Theme = {
            ...Tunable,
            version: '2.0.0',
            settings: [Tunable.settings![0]!],
            styles: undefined,
        }
        await installTheme(updated, FromClipboard)
        expect(themesStore.getState().values).toEqual({
            tunable: { background: '#203040' },
        })
    })

    test('a broken value in the file is the default', async () => {
        files.set(
            Path,
            JSON.stringify({
                format: 1,
                active: 'tunable',
                installed: [Tunable],
                settings: {
                    tunable: { background: 5, rounded: false },
                    gone: { x: 1 },
                },
                sources: {
                    tunable: { kind: 'repository', url: 'javascript:x' },
                },
            }),
        )

        const { themesStore } = await start()
        expect(themesStore.getState()).toMatchObject({
            values: { tunable: { rounded: false } },
            sources: {},
        })
        expect(background()).toBe('#101820')
    })
})

describe('where added themes come from', () => {
    test('is kept with them, and goes when they go', async () => {
        const url = 'https://example.com/index.json'
        const { installTheme, removeTheme, themesStore, sourceOf } =
            await start()
        await installTheme(Custom, { kind: 'repository', url })

        expect(sourceOf('custom')).toEqual({ kind: 'repository', url })
        expect((await start()).sourceOf('custom')).toEqual({
            kind: 'repository',
            url,
        })

        const again = await start()
        await again.removeTheme('custom')
        expect(again.themesStore.getState().sources).toEqual({})
        expect(saved().sources).toBeUndefined()
        expect(removeTheme).toBeTypeOf('function')
        expect(themesStore).toBeDefined()
    })
})
