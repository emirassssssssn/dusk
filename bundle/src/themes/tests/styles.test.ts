import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createStore } from 'zustand/vanilla'
import type { Theme } from '../types'

const { shown, themes } = vi.hoisted(() => ({
    shown: { on: true },
    themes: {
        store: undefined as unknown as ReturnType<
            typeof createStore<{
                active: Theme | null
                values: Record<string, Record<string, unknown>>
            }>
        >,
    },
}))

vi.mock('@duskcord/modules/native/fs', () => ({
    getConstants: () => ({ files: '/files' }),
    existsSync: () => false,
    readFileSync: () => '',
    writeFile: () => Promise.resolve(),
}))
vi.mock('../store', () => ({
    get themesStore() {
        return themes.store
    },
    areThemesShown: () => shown.on,
}))

const Rounded: Theme = {
    format: 2,
    id: 'rounded',
    name: 'Rounded',
    version: '1.0.0',
    base: 'dark',
    palette: { accent: '#c9803a' },
    settings: [
        {
            id: 'corners',
            label: 'Corners',
            type: 'number',
            default: 8,
            min: 0,
            max: 24,
        },
        { id: 'round', label: 'Round', type: 'toggle', default: true },
    ],
    styles: '@if --round { Avatar { border-radius: var(--corners) } }',
}

const Plain: Theme = {
    format: 1,
    id: 'plain',
    name: 'Plain',
    version: '1.0.0',
    base: 'dark',
    palette: { accent: '#ffffff' },
}

async function start() {
    vi.resetModules()
    themes.store = createStore(() => ({
        active: null as Theme | null,
        values: {} as Record<string, Record<string, unknown>>,
    }))
    const styles = await import('../../styles/store')
    const { startThemeStyles, compileThemeStyles } = await import('../styles')
    const stop = startThemeStyles()
    const sheet = () => styles.stylesStore.getState().theme
    const rules = () =>
        styles
            .getActiveRules()
            .map(rule => [
                rule.selector.text,
                rule.declarations.map(({ key, value }) => [key, value]),
            ])
    return { stop, sheet, rules, compileThemeStyles }
}

beforeEach(() => {
    shown.on = true
})

afterEach(() => {
    vi.useRealTimers()
})

/** Lets the styles follow values that changed. */
const rest = () => vi.advanceTimersByTime(150)

describe('the styles of the theme', () => {
    test('show with the values of its settings', async () => {
        const { sheet, rules } = await start()
        vi.useFakeTimers()
        expect(sheet()).toBeNull()

        themes.store.setState({ active: Rounded })
        expect(sheet()).toMatchObject({ id: 'rounded', name: 'Rounded' })
        expect(rules()).toStrictEqual([['Avatar', [['borderRadius', 8]]]])

        themes.store.setState({ values: { rounded: { corners: 16 } } })
        rest()
        expect(rules()).toStrictEqual([['Avatar', [['borderRadius', 16]]]])

        themes.store.setState({ values: { rounded: { round: false } } })
        rest()
        expect(sheet()).not.toBeNull()
        expect(rules()).toStrictEqual([])
    })

    test('follow values once they rest, as a slider changes them many times a second', async () => {
        const { sheet, rules } = await start()
        vi.useFakeTimers()
        themes.store.setState({ active: Rounded })
        const first = sheet()

        for (const corners of [9, 10, 11, 12]) {
            themes.store.setState({ values: { rounded: { corners } } })
            vi.advanceTimersByTime(100)
        }
        expect(sheet()).toBe(first)

        vi.advanceTimersByTime(50)
        expect(rules()).toStrictEqual([['Avatar', [['borderRadius', 12]]]])
    })

    test('of another theme show at once, also while values wait', async () => {
        const { sheet } = await start()
        vi.useFakeTimers()
        themes.store.setState({ active: Rounded })
        themes.store.setState({ values: { rounded: { corners: 20 } } })
        themes.store.setState({ active: Plain })
        expect(sheet()).toBeNull()

        // The values that waited don't come back
        rest()
        expect(sheet()).toBeNull()
    })

    test('compile only when the theme or its values change', async () => {
        const { sheet } = await start()
        vi.useFakeTimers()
        themes.store.setState({ active: Rounded })
        const first = sheet()

        // Values of another theme
        themes.store.setState({ values: { other: { corners: 1 } } })
        rest()
        expect(sheet()).toBe(first)

        themes.store.setState({ values: { rounded: { corners: 2 } } })
        rest()
        expect(sheet()).not.toBe(first)
    })

    test('go with the theme', async () => {
        const { sheet } = await start()
        themes.store.setState({ active: Rounded })
        themes.store.setState({ active: Plain })
        expect(sheet()).toBeNull()

        themes.store.setState({ active: Rounded })
        themes.store.setState({ active: null })
        expect(sheet()).toBeNull()
    })

    test('show for the theme that is on when they start', async () => {
        vi.resetModules()
        themes.store = createStore(() => ({
            active: Rounded as Theme | null,
            values: { rounded: { corners: 4 } } as Record<
                string,
                Record<string, unknown>
            >,
        }))
        const styles = await import('../../styles/store')
        const { startThemeStyles } = await import('../styles')
        startThemeStyles()

        expect(
            styles.getActiveRules().map(rule => rule.declarations[0]?.value),
        ).toStrictEqual([4])
    })

    test('do not show in recovery mode', async () => {
        shown.on = false
        const { sheet } = await start()
        themes.store.setState({ active: Rounded })
        expect(sheet()).toBeNull()
    })

    test('stop following the theme when asked', async () => {
        const { sheet, stop } = await start()
        vi.useFakeTimers()
        themes.store.setState({ active: Rounded })
        themes.store.setState({ values: { rounded: { corners: 3 } } })
        stop()
        rest()
        expect(sheet()!.compiled.rules[0]!.declarations[0]!.value).toBe(8)

        themes.store.setState({ active: null })
        expect(sheet()).not.toBeNull()
    })

    test('with their problems, which the styles page lists', async () => {
        const { compileThemeStyles } = await start()
        const broken = compileThemeStyles({
            ...Rounded,
            styles: 'Avatar { border-radius: var(--gone) } Text { colour: red }',
        })

        expect(broken.rules).toStrictEqual([])
        expect(broken.errors.map(error => error.code)).toStrictEqual([
            'unknown-variable',
            'unknown-property',
        ])
        expect(compileThemeStyles(Plain)).toMatchObject({
            rules: [],
            errors: [],
        })
    })
})
