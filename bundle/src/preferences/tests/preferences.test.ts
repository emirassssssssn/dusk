import { beforeEach, describe, expect, test, vi } from 'vitest'

const { files } = vi.hoisted(() => ({ files: new Map<string, string>() }))

vi.mock('@duskcord/modules/native/fs', () => ({
    getConstants: () => ({ files: '/files' }),
    exists: async (path: string) => files.has(path),
    readFile: async (path: string) => files.get(path),
    writeFile: async (path: string, text: string) => {
        files.set(path, text)
    },
}))

const Path = '/files/duskcord/preferences.json'

/** Starts over, like a new start of the app. */
async function start() {
    vi.resetModules()
    const intl = await import('@duskcord/utils/intl')
    const { preferences, PreferencesSchema } = await import('../index')
    await preferences.whenLoaded()

    return { ...intl, preferences, PreferencesSchema }
}

beforeEach(() => {
    files.clear()
})

describe('preferences', () => {
    test('start with safe values on a new phone', async () => {
        const { preferences } = await start()

        expect(preferences.getAll()).toEqual({
            checkForUpdates: true,
            pluginCards: true,
            themeCards: true,
            // Leaving voice is the choice of the user
            leaveVoiceOnClose: false,
            turnOffBrokenPlugins: true,
            // Writing logs to the phone is the choice of the user
            saveLogs: false,
        })
    })

    test('read what was saved', async () => {
        files.set(
            Path,
            JSON.stringify({ leaveVoiceOnClose: true, pluginCards: false }),
        )
        const { preferences } = await start()

        expect(preferences.get('leaveVoiceOnClose')).toBe(true)
        expect(preferences.get('pluginCards')).toBe(false)
        expect(preferences.get('checkForUpdates')).toBe(true)
    })

    test('save a change to the file of Duskcord', async () => {
        const { preferences } = await start()

        preferences.set('leaveVoiceOnClose', true)
        preferences.flush()
        await Promise.resolve()

        expect(JSON.parse(files.get(Path)!)).toEqual({
            leaveVoiceOnClose: true,
        })
    })

    test('tell listeners about a change', async () => {
        const { preferences } = await start()
        const heard = vi.fn()
        preferences.onChange('leaveVoiceOnClose', heard)

        preferences.set('pluginCards', false)
        expect(heard).not.toHaveBeenCalled()

        preferences.set('leaveVoiceOnClose', true)
        expect(heard).toHaveBeenCalledTimes(1)
        expect(heard.mock.calls[0]![0]).toBe(true)
    })

    test.each([
        ['a broken file', '{'],
        ['another kind of file', '[true]'],
        ['values of the wrong kind', '{"leaveVoiceOnClose": "yes"}'],
    ])('keep the safe values with %s', async (_, text) => {
        files.set(Path, text)
        const { preferences } = await start()

        expect(preferences.isLoaded).toBe(true)
        expect(preferences.get('leaveVoiceOnClose')).toBe(false)
        expect(preferences.get('checkForUpdates')).toBe(true)
    })

    test('name every switch in English and Turkish', async () => {
        const { PreferencesSchema, chooseLanguage } = await start()
        const { textOf } = await import('@duskcord/settings')

        const texts = () =>
            Object.values(PreferencesSchema).flatMap(setting => [
                textOf(setting.label),
                textOf(setting.description),
            ])

        const english = texts()
        chooseLanguage('tr')
        const turkish = texts()

        for (const text of [...english, ...turkish]) expect(text).toBeTruthy()
        english.forEach((text, i) => {
            expect(turkish[i]).not.toBe(text)
        })
    })
})
