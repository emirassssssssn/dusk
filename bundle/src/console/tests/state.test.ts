import { beforeEach, describe, expect, test, vi } from 'vitest'

const calls = vi.hoisted(() => ({
    appends: [] as string[],
    /** The file of the preferences, or `null` when there is none. */
    preferences: null as string | null,
    reads: 0,
}))

vi.mock('@duskcord/modules/native', () => ({
    callNativeMethod: vi.fn(),
    callNativeMethodSync(name: string, [text]: [string]) {
        if (name === 'duskcord.logs.append') calls.appends.push(text)
        return true
    },
}))

vi.mock('@duskcord/modules/native/fs', () => ({
    existsSync: () => calls.preferences !== null,
    readFileSync() {
        calls.reads++
        return calls.preferences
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

/** A fresh console, like a new start of the app. */
async function load() {
    vi.resetModules()
    return import('../state')
}

beforeEach(() => {
    calls.appends.length = 0
    calls.preferences = null
    calls.reads = 0
})

describe('the console', () => {
    test('keeps logs of the app clean, with their level', async () => {
        const { consoleLog, recordHookLog } = await load()
        recordHookLog(
            '\u001b[31mtoken=abc123 for someone@example.com\u001b[0m',
            2,
        )

        expect(consoleLog.list()[0]).toMatchObject({
            level: 'warn',
            source: 'app',
            text: 'token=[hidden] for [email]',
        })
        expect(consoleLog.list()[0]!.tag).toBeUndefined()
    })

    test('keeps logs of a plugin with the plugin', async () => {
        const { consoleLog, recordPluginLog } = await load()
        recordPluginLog('emirassn.quick-delete', 'error', [
            'Failed',
            { code: 5, password: 'x' },
        ])

        expect(consoleLog.list()[0]).toMatchObject({
            level: 'error',
            source: 'plugin',
            tag: 'emirassn.quick-delete',
            text: 'Failed { code: 5, password: "[hidden]" }',
        })
        expect(consoleLog.list()[0]!.isPrivate).toBeUndefined()
    })

    test('shows private lines of a plugin, but never writes them', async () => {
        const { consoleLog, logFile, recordPluginLog } = await load()
        logFile.start('head\n', [])
        recordPluginLog('a.plugin', 'info', ['shown here only'], true)
        recordPluginLog('a.plugin', 'info', ['written'])
        logFile.flush()

        expect(consoleLog.list()[0]).toMatchObject({
            text: 'shown here only',
            isPrivate: true,
        })
        expect(calls.appends.join('')).not.toContain('shown here only')
        expect(calls.appends.join('')).toContain('written')
    })
})

describe('a fatal error', () => {
    test('goes to the file with the lines before it', async () => {
        const { consoleLog, logFile, recordFatalError, recordHookLog } =
            await load()
        logFile.start('head\n', [])
        recordHookLog('last log', 1)
        recordFatalError(new TypeError('x is undefined'))

        expect(calls.appends[0]).toBe('head\n')
        expect(calls.appends[1]).toMatch(
            / I last log\n.* E \[crash\] TypeError: x is undefined/,
        )
        expect(consoleLog.list().at(-1)).toMatchObject({
            level: 'error',
            source: 'crash',
        })
    })

    test('writes nothing once the start stage found the switch off', async () => {
        const { recordFatalError, recordHookLog, setLogSwitchRead } =
            await load()
        calls.preferences = '{"saveLogs":true}'
        setLogSwitchRead()
        recordHookLog('hello', 1)
        recordFatalError(new Error('boom'))

        expect(calls.appends).toEqual([])
        expect(calls.reads).toBe(0)
    })

    test('before the start stage, starts the file if the saved switch is on', async () => {
        const { recordFatalError, recordHookLog, recordPluginLog } =
            await load()
        calls.preferences = '{"checkForUpdates":true,"saveLogs":true}'
        recordHookLog('a plugin at preinit', 1)
        recordPluginLog('a.plugin', 'info', ['private'], true)
        recordFatalError(new Error('boom'))

        expect(calls.appends).toHaveLength(1)
        const [header, first, crash] = calls.appends[0]!.split('\n')
        expect(header).toMatch(
            /^--- Duskcord 1\.16\.0-abc1234 \(release\)\. Log started .*, at an error while the app started ---$/,
        )
        expect(first).toMatch(/ I a plugin at preinit$/)
        expect(crash).toMatch(/ E \[crash\] Error: boom$/)
        expect(calls.appends[0]).not.toContain('private')
    })

    test('before the start stage, writes nothing if the saved switch is off or missing', async () => {
        const { recordFatalError } = await load()
        calls.preferences = '{"saveLogs":false}'
        recordFatalError(new Error('boom'))
        calls.preferences = '{"checkForUpdates":true}'
        recordFatalError(new Error('boom'))
        calls.preferences = '{"saveLogs":"yes"}'
        recordFatalError(new Error('boom'))
        calls.preferences = 'null'
        recordFatalError(new Error('boom'))
        calls.preferences = 'not json'
        recordFatalError(new Error('boom'))
        calls.preferences = null
        recordFatalError(new Error('boom'))

        expect(calls.appends).toEqual([])
    })

    test('is written even when it can not be read', async () => {
        const { consoleLog, logFile, recordFatalError } = await load()
        logFile.start('head\n', [])
        const unreadable = new Proxy(
            {},
            {
                get() {
                    throw new Error('no')
                },
                getPrototypeOf() {
                    throw new Error('no')
                },
            },
        )

        recordFatalError(unreadable)
        expect(consoleLog.list().at(-1)).toMatchObject({ source: 'crash' })
        expect(calls.appends[1]).toMatch(/ E \[crash\] /)
    })
})
