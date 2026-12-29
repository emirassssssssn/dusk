import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const files = new Map<string, string>()
const disk = { broken: false }
const toasts: { text: string; kind?: string }[] = []
const status = { running: true }

vi.mock('@duskcord/modules/native/fs', () => ({
    getConstants: () => ({ files: '/files' }),
    existsSync: (path: string) => files.has(path),
    readFileSync: (path: string) => files.get(path),
    writeFile: (path: string, text: string) => {
        if (disk.broken) return Promise.reject(new Error('disk full'))
        files.set(path, text)
        return Promise.resolve()
    },
}))
vi.mock('@duskcord/ui', () => ({
    showToast: (toast: { text: string; kind?: string }) =>
        void toasts.push(toast),
}))
vi.mock('../runtime', () => ({ getStylesStatus: () => status }))

const { askToKeep, keep, undo } = await import('../keep')
const store = await import('../store')
const { en } = await import('../messages')

const Path = '/files/duskcord/styles.json'
const saved = () => JSON.parse(files.get(Path)!)

beforeEach(() => {
    files.clear()
    toasts.length = 0
    disk.broken = false
    status.running = true
    vi.useFakeTimers()
    store.revertStyles()
    store.stylesStore.setState({
        enabled: true,
        sheet: '',
        kept: { enabled: true, sheet: '' },
        revertAt: null,
    })
})

afterEach(() => {
    vi.useRealTimers()
})

describe('keeping where rules show', () => {
    test('asks first, with a countdown', async () => {
        store.setStyles({ sheet: 'A { margin: 1 }' })
        await askToKeep()

        expect(store.stylesStore.getState().revertAt).not.toBeNull()
        expect(files.has(Path)).toBe(false)
        expect(toasts).toStrictEqual([])
    })

    test('the styles go back without an answer, and a toast says so', async () => {
        store.setStyles({ sheet: 'A { margin: 1 }' })
        await askToKeep()
        vi.advanceTimersByTime(store.KeepSeconds * 1000)

        expect(store.stylesStore.getState().sheet).toBe('')
        expect(toasts).toStrictEqual([{ text: en.reverted }])
    })

    test('keeping in time saves them', async () => {
        store.setStyles({ sheet: 'A { margin: 1 }' })
        await askToKeep()
        await keep()

        expect(saved()).toStrictEqual({
            format: 1,
            enabled: true,
            sheet: 'A { margin: 1 }',
        })
        expect(toasts).toStrictEqual([{ text: en.kept, kind: 'success' }])
    })
})

describe('keeping in recovery mode, where rules cannot show', () => {
    test('keeps the rules with styles off, and says so', async () => {
        status.running = false
        store.setStyles({ sheet: 'A { margin: 1 }' })
        await askToKeep()

        expect(saved()).toStrictEqual({
            format: 1,
            enabled: false,
            sheet: 'A { margin: 1 }',
        })
        expect(store.stylesStore.getState()).toMatchObject({
            enabled: false,
            revertAt: null,
        })
        expect(toasts).toStrictEqual([{ text: en.keptOff }])
    })
})

describe('problems', () => {
    test('a save that fails says so', async () => {
        disk.broken = true
        status.running = false
        store.setStyles({ sheet: 'A { margin: 1 }' })
        await askToKeep()
        await keep()

        expect(toasts).toStrictEqual([
            { text: en.saveFailed, kind: 'danger' },
            { text: en.saveFailed, kind: 'danger' },
        ])
    })
})

test('undo brings the kept styles back', () => {
    store.setStyles({ sheet: 'A { margin: 1 }' })
    undo()
    expect(store.stylesStore.getState().sheet).toBe('')
    expect(toasts).toStrictEqual([{ text: en.reverted }])
})
