import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Theme } from '../types'

const calls = vi.hoisted(() => ({
    set: [] as unknown[][],
    reset: [] as unknown[],
    fails: false,
}))

vi.mock('../store', async () => {
    const { createStore } = await import('zustand/vanilla')
    return {
        themesStore: createStore(() => ({
            values: {} as Record<string, Record<string, unknown>>,
        })),
        setThemeValues: async (theme: Theme, changes: object) => {
            calls.set.push([theme.id, changes])
            if (calls.fails) throw new Error('Only the theme that is on')
        },
        resetThemeValues: async (theme: Theme) => {
            calls.reset.push(theme.id)
        },
    }
})

const Tuned: Theme = {
    format: 2,
    id: 'tuned',
    name: 'Tuned',
    version: '1.0.0',
    base: 'dark',
    styles: 'Avatar { border-radius: var(--corners) }',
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
}

async function start() {
    vi.resetModules()
    const { themesStore } = await import('../store')
    const { createThemeSettingsStore } = await import('../ui/settingsStore')
    const errors: unknown[] = []
    const settings = createThemeSettingsStore(Tuned, e => errors.push(e))
    const setValues = (values: Record<string, unknown>) =>
        themesStore.setState({
            values: { ...themesStore.getState().values, tuned: values },
        })
    return { settings, errors, themesStore, setValues }
}

const flush = () => new Promise(done => setTimeout(done))

beforeEach(() => {
    calls.set = []
    calls.reset = []
    calls.fails = false
})

describe('the settings of a theme as a store', () => {
    test('has every value, with the defaults', async () => {
        const { settings, setValues } = await start()
        expect(settings.isLoaded).toBe(true)
        await settings.whenLoaded()

        const first = settings.getAll()
        expect(first).toEqual({ corners: 8, round: true })
        expect(settings.getAll()).toBe(first)

        setValues({ corners: 12 })
        expect(settings.getAll()).toEqual({ corners: 12, round: true })
        expect(settings.get('corners')).toBe(12)
    })

    test('changes go through the themes store', async () => {
        const { settings, errors } = await start()
        settings.set('corners', 16)
        settings.setAll({ round: false })
        settings.reset('corners')
        settings.reset()
        await flush()

        expect(calls.set).toEqual([
            ['tuned', { corners: 16 }],
            ['tuned', { round: false }],
            ['tuned', { corners: undefined }],
        ])
        expect(calls.reset).toEqual(['tuned'])
        expect(errors).toEqual([])
    })

    test('says why a change did not happen', async () => {
        const { settings, errors } = await start()
        calls.fails = true
        settings.set('round', false)
        await flush()

        expect(errors).toMatchObject([{ message: 'Only the theme that is on' }])
    })

    test('listeners hear which values changed', async () => {
        const { settings, setValues, themesStore } = await start()
        const all = vi.fn()
        const corners = vi.fn()
        const stop = settings.subscribe(all)
        settings.onChange('corners', corners)

        setValues({ corners: 4 })
        expect(all).toHaveBeenLastCalledWith({ corners: 4, round: true }, [
            'corners',
        ])
        expect(corners).toHaveBeenLastCalledWith(4, {
            corners: 4,
            round: true,
        })

        setValues({ corners: 4, round: false })
        expect(all).toHaveBeenLastCalledWith({ corners: 4, round: false }, [
            'round',
        ])
        expect(corners).toHaveBeenCalledTimes(1)

        // Values of another theme
        themesStore.setState({
            values: { ...themesStore.getState().values, other: { x: 1 } },
        })
        expect(all).toHaveBeenCalledTimes(2)

        stop()
        setValues({})
        expect(all).toHaveBeenCalledTimes(2)
    })
})
