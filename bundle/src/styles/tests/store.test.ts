import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const files = new Map<string, string>()
/** Writes that wait to be ended by hand, while `slow.writes` is on */
const slow = { writes: false, waiting: [] as (() => void)[] }

vi.mock('@duskcord/modules/native/fs', () => ({
    getConstants: () => ({ files: '/files' }),
    existsSync: (path: string) => files.has(path),
    readFileSync: (path: string) => files.get(path),
    writeFile: (path: string, text: string) => {
        if (!slow.writes) {
            files.set(path, text)
            return Promise.resolve()
        }
        return new Promise<void>(resolve =>
            slow.waiting.push(() => {
                files.set(path, text)
                resolve()
            }),
        )
    },
}))

const Path = '/files/duskcord/styles.json'

const { MaxRules } = await import('../sheet/parse')
const { compileSheet } = await import('../sheet/compile')

const load = async () => {
    vi.resetModules()
    return await import('../store')
}

const saved = () => JSON.parse(files.get(Path)!)

/** Lets queued writes finish */
const flush = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve()
}

beforeEach(() => {
    files.clear()
    slow.writes = false
    slow.waiting.length = 0
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
})

afterEach(() => {
    vi.useRealTimers()
})

describe('loading', () => {
    test('nothing without a file', async () => {
        const store = await load()
        store.loadStyles()
        expect(store.stylesStore.getState()).toMatchObject({
            enabled: true,
            sheet: '',
            kept: { enabled: true, sheet: '' },
            revertAt: null,
        })
    })

    test('the kept styles, compiled', async () => {
        files.set(
            Path,
            JSON.stringify({
                format: 1,
                enabled: false,
                sheet: 'View { margin: 4 }',
            }),
        )
        const store = await load()
        store.loadStyles()

        const state = store.stylesStore.getState()
        expect(state).toMatchObject({
            enabled: false,
            sheet: 'View { margin: 4 }',
            kept: { enabled: false, sheet: 'View { margin: 4 }' },
        })
        expect(state.compiled.rules).toHaveLength(1)
        expect(store.hasUnkeptStyles()).toBe(false)
    })

    test('a broken file changes nothing', async () => {
        files.set(Path, '{ not json')
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        const store = await load()
        store.loadStyles()

        expect(store.stylesStore.getState().sheet).toBe('')
        expect(error).toHaveBeenCalledOnce()
        error.mockRestore()
    })

    test('odd values read as defaults', async () => {
        files.set(Path, JSON.stringify({ format: 1, enabled: 'no', sheet: 5 }))
        const store = await load()
        store.loadStyles()
        expect(store.stylesStore.getState()).toMatchObject({
            enabled: true,
            sheet: '',
        })
    })
})

describe('keeping', () => {
    test('shown styles stay out of the file until kept', async () => {
        const store = await load()
        store.setStyles({ sheet: 'View { margin: 4 }' })

        expect(store.stylesStore.getState().compiled.rules).toHaveLength(1)
        expect(store.hasUnkeptStyles()).toBe(true)
        expect(files.has(Path)).toBe(false)

        await store.keepStyles()
        expect(saved()).toStrictEqual({
            format: 1,
            enabled: true,
            sheet: 'View { margin: 4 }',
        })
        expect(store.hasUnkeptStyles()).toBe(false)
    })

    test('the countdown takes the styles back', async () => {
        const store = await load()
        const onRevert = vi.fn()
        store.setStyles({ sheet: 'View { opacity: 0 }' })
        store.startKeepCountdown(onRevert)

        expect(store.stylesStore.getState().revertAt).toBe(
            1_000_000 + store.KeepSeconds * 1000,
        )

        vi.advanceTimersByTime(store.KeepSeconds * 1000 - 1)
        expect(store.stylesStore.getState().sheet).toBe('View { opacity: 0 }')
        expect(onRevert).not.toHaveBeenCalled()

        vi.advanceTimersByTime(1)
        expect(onRevert).toHaveBeenCalledOnce()
        expect(store.stylesStore.getState()).toMatchObject({
            sheet: '',
            revertAt: null,
        })
        expect(store.stylesStore.getState().compiled.rules).toStrictEqual([])
        expect(files.has(Path)).toBe(false)
    })

    test('keeping in time stops the countdown', async () => {
        const store = await load()
        const onRevert = vi.fn()
        store.setStyles({ sheet: 'View { margin: 4 }' })
        store.startKeepCountdown(onRevert)
        await store.keepStyles()

        vi.advanceTimersByTime(60_000)
        expect(onRevert).not.toHaveBeenCalled()
        expect(store.stylesStore.getState()).toMatchObject({
            sheet: 'View { margin: 4 }',
            revertAt: null,
        })
        expect(saved().sheet).toBe('View { margin: 4 }')
    })

    test('a change stops the countdown, and no countdown runs without changes', async () => {
        const store = await load()
        store.startKeepCountdown()
        expect(store.stylesStore.getState().revertAt).toBeNull()

        store.setStyles({ sheet: 'View { margin: 4 }' })
        store.startKeepCountdown()
        store.setStyles({ sheet: 'View { margin: 8 }' })
        expect(store.stylesStore.getState().revertAt).toBeNull()

        vi.advanceTimersByTime(60_000)
        expect(store.stylesStore.getState().sheet).toBe('View { margin: 8 }')
    })

    test('going back to the kept styles', async () => {
        files.set(
            Path,
            JSON.stringify({
                format: 1,
                enabled: true,
                sheet: 'A { margin: 1 }',
            }),
        )
        const store = await load()
        store.loadStyles()
        store.setStyles({ sheet: 'B { margin: 2 }', enabled: false })
        store.revertStyles()

        expect(store.stylesStore.getState()).toMatchObject({
            enabled: true,
            sheet: 'A { margin: 1 }',
        })
        expect(store.hasUnkeptStyles()).toBe(false)
    })

    test('styles turned off without keeping count as a change', async () => {
        const store = await load()
        store.setStyles({ enabled: false })
        expect(store.hasUnkeptStyles()).toBe(true)

        store.revertStyles()
        expect(store.stylesStore.getState().enabled).toBe(true)
        expect(store.hasUnkeptStyles()).toBe(false)
    })

    test('turning styles off keeps only that', async () => {
        files.set(
            Path,
            JSON.stringify({
                format: 1,
                enabled: true,
                sheet: 'A { margin: 1 }',
            }),
        )
        const store = await load()
        store.loadStyles()
        store.setStyles({ sheet: 'B { margin: 2 }' })
        await store.setStylesEnabled(false)

        expect(saved()).toStrictEqual({
            format: 1,
            enabled: false,
            sheet: 'A { margin: 1 }',
        })
        expect(store.stylesStore.getState()).toMatchObject({
            enabled: false,
            sheet: 'B { margin: 2 }',
        })
        expect(store.hasUnkeptStyles()).toBe(true)
    })

    test('turning styles on only shows them, and they are kept like any change', async () => {
        files.set(
            Path,
            JSON.stringify({
                format: 1,
                enabled: false,
                sheet: 'A { margin: 1 }',
            }),
        )
        const store = await load()
        store.loadStyles()
        await store.setStylesEnabled(true)

        expect(store.stylesStore.getState()).toMatchObject({
            enabled: true,
            kept: { enabled: false, sheet: 'A { margin: 1 }' },
        })
        expect(saved().enabled).toBe(false)
        expect(store.hasUnkeptStyles()).toBe(true)

        store.startKeepCountdown()
        vi.advanceTimersByTime(store.KeepSeconds * 1000)
        expect(store.stylesStore.getState().enabled).toBe(false)
    })

    test('turning styles on while they show keeps the countdown going', async () => {
        const store = await load()
        store.setStyles({ sheet: 'A { margin: 1 }' })
        store.startKeepCountdown()
        await store.setStylesEnabled(true)
        expect(store.stylesStore.getState().revertAt).not.toBeNull()
    })

    test('turning styles off stops the countdown', async () => {
        const store = await load()
        store.setStyles({ sheet: 'A { margin: 1 }' })
        const onRevert = vi.fn()
        store.startKeepCountdown(onRevert)
        await store.setStylesEnabled(false)

        vi.advanceTimersByTime(store.KeepSeconds * 1000)
        expect(onRevert).not.toHaveBeenCalled()
        expect(store.stylesStore.getState()).toMatchObject({
            enabled: false,
            sheet: 'A { margin: 1 }',
            revertAt: null,
        })
        expect(saved()).toStrictEqual({ format: 1, enabled: false, sheet: '' })
    })

    test('keeping with styles off keeps the rules, and styles stay off', async () => {
        const store = await load()
        store.setStyles({ sheet: 'B { margin: 2 }' })
        const onRevert = vi.fn()
        store.startKeepCountdown(onRevert)
        await store.keepStylesOff()

        expect(saved()).toStrictEqual({
            format: 1,
            enabled: false,
            sheet: 'B { margin: 2 }',
        })
        expect(store.stylesStore.getState()).toMatchObject({
            enabled: false,
            sheet: 'B { margin: 2 }',
            kept: { enabled: false, sheet: 'B { margin: 2 }' },
            revertAt: null,
        })
        expect(store.hasUnkeptStyles()).toBe(false)

        // The countdown is gone with the question it asked
        vi.advanceTimersByTime(store.KeepSeconds * 1000)
        expect(onRevert).not.toHaveBeenCalled()
        expect(store.stylesStore.getState().sheet).toBe('B { margin: 2 }')
    })

    test('the last write stays', async () => {
        const store = await load()
        store.setStyles({ sheet: 'A { margin: 1 }' })
        const first = store.keepStyles()
        store.setStyles({ sheet: 'B { margin: 2 }' })
        const second = store.keepStyles()
        await Promise.all([first, second])
        await flush()

        expect(saved().sheet).toBe('B { margin: 2 }')
    })

    test('a write starts after the one before it ended', async () => {
        const store = await load()
        slow.writes = true
        store.setStyles({ sheet: 'A { margin: 1 }' })
        const first = store.keepStyles()
        store.setStyles({ sheet: 'B { margin: 2 }' })
        const second = store.keepStyles()

        await flush()
        expect(slow.waiting).toHaveLength(1)
        slow.waiting.shift()!()
        await flush()
        expect(saved().sheet).toBe('A { margin: 1 }')
        expect(slow.waiting).toHaveLength(1)
        slow.waiting.shift()!()
        await Promise.all([first, second])

        expect(saved().sheet).toBe('B { margin: 2 }')
    })
})

describe('rules', () => {
    test('sheets of plugins first, then the user, numbered across all', async () => {
        const store = await load()
        store.setStyles({ sheet: 'A { margin: 1 } B { margin: 2 }' })
        const { remove } = store.addStyleSheet(
            'plugin',
            'Plugin',
            'C { margin: 3 }',
        )

        const rules = store.getActiveRules()
        expect(
            rules.map(rule => [rule.selector.text, rule.order]),
        ).toStrictEqual([
            ['C', 0],
            ['A', 1],
            ['B', 2],
        ])

        remove()
        expect(
            store.getActiveRules().map(rule => rule.selector.text),
        ).toStrictEqual(['A', 'B'])
    })

    test("the theme's rules come between those of plugins and the user's", async () => {
        const store = await load()
        store.setStyles({ sheet: 'A { margin: 1 }' })
        store.addStyleSheet('plugin', 'Plugin', 'C { margin: 3 }')
        const sheet = {
            id: 'theme',
            name: 'Theme',
            compiled: compileSheet('T { margin: 4 } U { margin: 5 }'),
        }
        store.setThemeSheet(sheet)

        expect(
            store
                .getActiveRules()
                .map(rule => [rule.selector.text, rule.order]),
        ).toStrictEqual([
            ['C', 0],
            ['T', 1],
            ['U', 2],
            ['A', 3],
        ])

        // The same sheet again changes nothing
        const before = store.stylesStore.getState()
        store.setThemeSheet(sheet)
        expect(store.stylesStore.getState()).toBe(before)

        store.setThemeSheet(null)
        expect(
            store.getActiveRules().map(rule => rule.selector.text),
        ).toStrictEqual(['C', 'A'])

        store.setThemeSheet(sheet)
        store.setStyles({ enabled: false })
        expect(store.getActiveRules()).toStrictEqual([])
    })

    test("the theme's rules take room before those of plugins", async () => {
        const store = await load()
        store.setStyles({ sheet: 'A { margin: 1 }\n'.repeat(MaxRules - 2) })
        store.addStyleSheet('one', 'One', 'P { margin: 2 }')
        store.setThemeSheet({
            id: 'theme',
            name: 'Theme',
            compiled: compileSheet(
                'T { margin: 4 } U { margin: 5 } V { margin: 6 }',
            ),
        })

        const rules = store.getActiveRules()
        expect(rules).toHaveLength(MaxRules)
        expect(rules.slice(0, 3).map(rule => rule.selector.text)).toStrictEqual(
            ['T', 'U', 'A'],
        )
        expect(store.countLeftOutRules()).toBe(2)
    })

    test('removing a sheet leaves the one that replaced it', async () => {
        const store = await load()
        const old = store.addStyleSheet('plugin', 'Plugin', 'C { margin: 3 }')
        const current = store.addStyleSheet(
            'plugin',
            'Plugin',
            'D { margin: 4 }',
        )
        expect(current.sheet.compiled.rules).toHaveLength(1)

        old.remove()
        expect(store.stylesStore.getState().extra).toStrictEqual([
            current.sheet,
        ])

        store.removeStyleSheet('plugin')
        expect(store.stylesStore.getState().extra).toStrictEqual([])
    })

    test('a sheet with the same ID replaces the old one', async () => {
        const store = await load()
        store.addStyleSheet('plugin', 'Plugin', 'C { margin: 3 }')
        store.addStyleSheet('plugin', 'Plugin', 'D { margin: 4 }')

        expect(store.stylesStore.getState().extra).toHaveLength(1)
        expect(
            store.getActiveRules().map(rule => rule.selector.text),
        ).toStrictEqual(['D'])
    })

    test('none while styles are off', async () => {
        const store = await load()
        store.setStyles({ sheet: 'A { margin: 1 }' })
        store.addStyleSheet('plugin', 'Plugin', 'C { margin: 3 }')
        store.setStyles({ enabled: false })
        expect(store.getActiveRules()).toStrictEqual([])
    })

    test('removing a sheet that is not there changes nothing', async () => {
        const store = await load()
        const before = store.stylesStore.getState()
        store.removeStyleSheet('missing')
        expect(store.stylesStore.getState()).toBe(before)
    })

    test("plugins' rules fill only the room that the user's rules leave", async () => {
        const store = await load()
        store.setStyles({ sheet: 'A { margin: 1 }\n'.repeat(MaxRules - 2) })
        store.addStyleSheet('one', 'One', 'P { margin: 2 } Q { margin: 3 }')
        store.addStyleSheet('two', 'Two', 'R { margin: 4 } S { margin: 5 }')

        const rules = store.getActiveRules()
        expect(rules).toHaveLength(MaxRules)
        expect(rules.slice(0, 3).map(rule => rule.selector.text)).toStrictEqual(
            ['P', 'Q', 'A'],
        )
        expect(rules.map(rule => rule.order)).toStrictEqual(
            Array.from({ length: MaxRules }, (_, at) => at),
        )
        expect(store.countLeftOutRules()).toBe(2)

        store.setStyles({ enabled: false })
        expect(store.countLeftOutRules()).toBe(0)
    })

    test('a full sheet of the user leaves plugins no room', async () => {
        const store = await load()
        store.setStyles({ sheet: 'A { margin: 1 }\n'.repeat(MaxRules + 1) })
        store.addStyleSheet('one', 'One', 'P { margin: 2 }')

        const rules = store.getActiveRules()
        expect(rules).toHaveLength(MaxRules)
        expect(rules.some(rule => rule.selector.text === 'P')).toBe(false)
        expect(store.countLeftOutRules()).toBe(1)
    })

    test('sheets go by their IDs', async () => {
        const store = await load()
        store.addStyleSheet('a/x', 'A', 'A { margin: 1 }')
        store.addStyleSheet('a/b/', 'B', 'B { margin: 2 }')
        store.addStyleSheet('c', 'C', 'C { margin: 3 }')

        store.removeStyleSheets(new Set(['a/x', 'c', 'missing']))
        expect(
            store.stylesStore.getState().extra.map(sheet => sheet.id),
        ).toStrictEqual(['a/b/'])
    })

    test('the same text keeps its compiled sheet', async () => {
        const store = await load()
        store.setStyles({ sheet: 'A { margin: 1 }' })
        const compiled = store.stylesStore.getState().compiled
        store.setStyles({ enabled: false })
        expect(store.stylesStore.getState().compiled).toBe(compiled)
    })
})
