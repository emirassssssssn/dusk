import { beforeEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({
    os: 'android',
    /** Whether the switch is on when the app starts. */
    isOn: false,
    appends: [] as string[],
    listeners: [] as ((enabled: boolean) => void)[],
    appState: [] as ((state: string) => void)[],
}))

vi.mock('react-native', () => ({
    Platform: {
        get OS() {
            return state.os
        },
        constants: { Release: '14', Version: 34 },
    },
    AppState: {
        addEventListener(_: string, listener: (next: string) => void) {
            state.appState.push(listener)
        },
    },
}))

vi.mock('@duskcord/modules/native', () => ({
    callNativeMethod: vi.fn(),
    callNativeMethodSync(name: string, [text]: [string]) {
        if (name === 'duskcord.logs.append') state.appends.push(text)
        return true
    },
}))

vi.mock('@duskcord/modules/native/fs', () => ({
    existsSync: () => false,
    readFileSync: vi.fn(),
}))

vi.mock('@duskcord/discord/native', () => ({
    ClientInfoModule: {
        getConstants: () => ({ Version: '360.9', Build: '360209' }),
    },
}))

// The tests have no `~` paths
vi.mock('~/constants', () => ({
    FullVersion: '1.16.0-abc1234',
    BuildEnvironment: 'release',
}))

vi.mock('~/preferences/path', () => ({
    getPreferencesPath: () => '/data/files/duskcord/preferences.json',
}))

vi.mock('~/preferences', () => ({
    preferences: {
        whenLoaded: () => Promise.resolve(),
        get: () => state.isOn,
        onChange(_: string, listener: (enabled: boolean) => void) {
            state.listeners.push(listener)
        },
    },
}))

const settle = () => new Promise(done => setTimeout(done))

/** Starts over, like a new start of the app, with the logs from before the start stage. */
async function start(...early: string[]) {
    vi.resetModules()
    const console = await import('../state')
    for (const text of early) console.recordHookLog(text, 1)
    await import('../index')
    await settle()
    return console
}

async function change(enabled: boolean) {
    for (const listener of state.listeners) listener(enabled)
    await settle()
}

beforeEach(() => {
    Object.assign(state, { os: 'android', isOn: false })
    state.appends.length = 0
    state.listeners.length = 0
    state.appState.length = 0
})

describe('the log file', () => {
    test('writes nothing while the switch is off', async () => {
        await start('early')
        expect(state.appends).toEqual([])
    })

    test('starts with a header and the logs since the app started', async () => {
        state.isOn = true
        await start('first', 'second')

        expect(state.appends).toHaveLength(1)
        const [header, first, second] = state.appends[0]!.split('\n')
        expect(header).toMatch(
            /^--- Duskcord 1\.16\.0-abc1234 \(release\), Discord 360\.9 \(360209\), Android 14 \(SDK 34\)\. Log started \d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3} ---$/,
        )
        expect(first).toMatch(/ I first$/)
        expect(second).toMatch(/ I second$/)
    })

    test('leaves private lines out of the first write', async () => {
        state.isOn = true
        vi.resetModules()
        const console = await import('../state')
        console.recordPluginLog('a.plugin', 'info', ['private line'], true)
        console.recordHookLog('public line', 1)
        await import('../index')
        await settle()

        expect(state.appends.join('')).toContain('public line')
        expect(state.appends.join('')).not.toContain('private line')
        await change(false)
    })

    test('a stop writes what waits, and a new start writes only lines it has not written', async () => {
        state.isOn = true
        const { logFile, recordHookLog } = await start('before')

        recordHookLog('while on', 1)
        await change(false)
        expect(logFile.state.kind).toBe('off')
        expect(state.appends.join('')).toMatch(/ I while on\n$/)

        recordHookLog('while off', 1)
        await change(true)
        const last = state.appends[state.appends.length - 1]!
        expect(last).toMatch(/^--- Duskcord .*\n.* I while off\n$/)
        expect(last).not.toContain('before')
        expect(last).not.toContain('while on')
        await change(false)
    })

    test('leaving the screen writes at once', async () => {
        state.isOn = true
        const { recordHookLog } = await start()
        const written = state.appends.length

        recordHookLog('not yet written', 1)
        for (const listener of state.appState) listener('background')
        await settle()

        expect(state.appends).toHaveLength(written + 1)
        expect(state.appends[written]).toMatch(/ I not yet written\n$/)
        await change(false)
    })

    test('stays off on iOS', async () => {
        state.os = 'ios'
        state.isOn = true
        await start('early')

        expect(state.appends).toEqual([])
        expect(state.listeners).toEqual([])
        expect(state.appState).toEqual([])
    })
})
