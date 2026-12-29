import { beforeEach, describe, expect, test, vi } from 'vitest'

const { files, failWrites } = vi.hoisted(() => ({
    files: new Map<string, string>(),
    failWrites: { on: false },
}))

vi.mock('@duskcord/modules/native/fs', () => ({
    getConstants: () => ({ files: '/files' }),
    existsSync: (path: string) => files.has(path),
    readFileSync: (path: string) => files.get(path),
    writeFile: async (path: string, text: string) => {
        await Promise.resolve()
        if (failWrites.on) throw new Error('The disk is full')
        files.set(path, text)
    },
}))

const Path = '/files/duskcord/language.json'

/** Starts over, like a new start of the app. */
async function start() {
    vi.resetModules()
    return {
        ...(await import('@duskcord/utils/intl')),
        ...(await import('../store')),
    }
}

const save = (saved: object) => files.set(Path, JSON.stringify(saved))
const saved = () => JSON.parse(files.get(Path)!)
const settle = () => new Promise(done => setTimeout(done))

beforeEach(() => {
    files.clear()
    failWrites.on = false
})

describe('loadLanguage', () => {
    test('is English on a new phone', async () => {
        const { getChosenLanguage, getLanguage, loadLanguage } = await start()
        loadLanguage()

        expect(getLanguage()).toBe('en')
        expect(getChosenLanguage()).toBeNull()
    })

    test('uses the language Discord had at the last start', async () => {
        save({ format: 1, chosen: null, discord: 'tr' })
        const { getChosenLanguage, getLanguage, loadLanguage } = await start()
        loadLanguage()

        expect(getLanguage()).toBe('tr')
        expect(getChosenLanguage()).toBeNull()
    })

    test('uses the choice of the user', async () => {
        save({ format: 1, chosen: 'en', discord: 'tr' })
        const { getChosenLanguage, getLanguage, loadLanguage } = await start()
        loadLanguage()

        expect(getLanguage()).toBe('en')
        expect(getChosenLanguage()).toBe('en')
    })

    test.each([
        ['a broken file', '{'],
        ['another kind of file', '[1, 2]'],
        ['values of the wrong kind', '{"chosen": 5, "discord": {}}'],
        ['a language without texts', '{"chosen": "xx", "discord": "yy"}'],
        ['nothing', 'null'],
    ])('stays English with %s', async (_, text) => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        files.set(Path, text)
        const { getChosenLanguage, getLanguage, loadLanguage } = await start()

        expect(() => loadLanguage()).not.toThrow()
        expect(getLanguage()).toBe('en')
        expect(getChosenLanguage()).toBeNull()
        error.mockRestore()
    })
})

describe('setLanguage', () => {
    test('keeps the choice for the next start', async () => {
        const first = await start()
        await first.setLanguage('tr')

        expect(first.getLanguage()).toBe('tr')
        expect(saved()).toEqual({ format: 1, chosen: 'tr', discord: null })

        const second = await start()
        expect(second.getChosenLanguage()).toBeNull()
        second.loadLanguage()
        expect(second.getChosenLanguage()).toBe('tr')
        expect(second.getLanguage()).toBe('tr')
    })

    test('follows Discord again with null', async () => {
        const { followDiscordLocale, getLanguage, setLanguage } = await start()
        followDiscordLocale('tr')
        await setLanguage('en')
        expect(getLanguage()).toBe('en')

        await setLanguage(null)
        expect(getLanguage()).toBe('tr')
        expect(saved()).toEqual({ format: 1, chosen: null, discord: 'tr' })
    })

    test('the last of several changes is what stays', async () => {
        const { getChosenLanguage, setLanguage } = await start()
        await Promise.all([
            setLanguage('tr'),
            setLanguage('en'),
            setLanguage(null),
        ])

        expect(saved().chosen).toBeNull()
        expect(getChosenLanguage()).toBeNull()
    })

    test('says when the choice was not saved, and saves the next one', async () => {
        const { getLanguage, setLanguage } = await start()
        failWrites.on = true
        await expect(setLanguage('tr')).rejects.toThrow('The disk is full')
        // The texts changed all the same
        expect(getLanguage()).toBe('tr')

        failWrites.on = false
        await setLanguage('en')
        expect(saved().chosen).toBe('en')
    })
})

describe('followDiscordLocale', () => {
    test('follows Discord and remembers its locale', async () => {
        const { followDiscordLocale, getLanguage } = await start()
        followDiscordLocale('tr')
        await settle()

        expect(getLanguage()).toBe('tr')
        expect(saved()).toEqual({ format: 1, chosen: null, discord: 'tr' })
    })

    test('remembers a locale without texts too, so the next start is English', async () => {
        save({ format: 1, chosen: null, discord: 'tr' })
        const first = await start()
        first.loadLanguage()
        first.followDiscordLocale('de')
        await settle()

        expect(first.getLanguage()).toBe('en')
        expect(saved().discord).toBe('de')

        const second = await start()
        second.loadLanguage()
        expect(second.getLanguage()).toBe('en')
    })

    test('writes nothing while the locale stays the same', async () => {
        const { followDiscordLocale } = await start()
        followDiscordLocale('tr')
        await settle()
        files.clear()

        followDiscordLocale('tr')
        await settle()
        expect(files.has(Path)).toBe(false)
    })

    test('writes nothing for the locale that was loaded', async () => {
        save({ format: 1, chosen: null, discord: 'tr' })
        const { followDiscordLocale, loadLanguage } = await start()
        loadLanguage()
        files.clear()

        followDiscordLocale('tr')
        await settle()
        expect(files.has(Path)).toBe(false)
    })

    test('ignores what is no locale', async () => {
        const { followDiscordLocale, getLanguage } = await start()
        followDiscordLocale('tr')
        await settle()

        followDiscordLocale(undefined)
        followDiscordLocale(null)
        followDiscordLocale(5)
        await settle()
        expect(getLanguage()).toBe('tr')
        expect(saved().discord).toBe('tr')
    })

    test('keeps the choice of the user', async () => {
        const { followDiscordLocale, getLanguage, setLanguage } = await start()
        await setLanguage('en')
        followDiscordLocale('tr')
        await settle()

        expect(getLanguage()).toBe('en')
        expect(saved()).toEqual({ format: 1, chosen: 'en', discord: 'tr' })
    })

    test('a failed save stops nothing', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        const { followDiscordLocale, getLanguage } = await start()
        failWrites.on = true
        followDiscordLocale('tr')
        await settle()

        expect(getLanguage()).toBe('tr')
        expect(error).toHaveBeenCalled()
        error.mockRestore()
    })
})
