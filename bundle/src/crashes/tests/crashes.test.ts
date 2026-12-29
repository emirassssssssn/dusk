import { describe, expect, test, vi } from 'vitest'
import { entryText, reportText, stateOf, toEntries } from '../entries'
import { describeError, installCrashRecorder } from '../recorder'
import type { CrashList, CrashRecord, ExitRecord } from '../native'
import type { ErrorUtilsLike, GlobalHandler } from '../recorder'

vi.mock('@duskcord/modules/native', () => ({
    callNativeMethod: vi.fn(),
    callNativeMethodSync: vi.fn(),
}))

/** Like React Native's error-guard. */
function createErrorUtils(initial?: GlobalHandler) {
    let handler = initial
    const utils: ErrorUtilsLike = {
        getGlobalHandler: () => handler,
        setGlobalHandler(next) {
            handler = next
        },
    }
    const reportFatal = (error: unknown) => handler?.(error, true)
    const report = (error: unknown) => handler?.(error, false)
    return { utils, reportFatal, report }
}

describe('installCrashRecorder', () => {
    test('records fatal errors, then calls the handler before it', () => {
        const calls: string[] = []
        const { utils, reportFatal, report } = createErrorUtils(
            (error, isFatal) => calls.push(`default ${error} ${isFatal}`),
        )
        installCrashRecorder(utils, error => calls.push(`record ${error}`))

        report('soft')
        reportFatal('hard')
        expect(calls).toEqual([
            'default soft false',
            'record hard',
            'default hard true',
        ])
    })

    test('wraps handlers set later, and records each error once', () => {
        const calls: string[] = []
        const { utils, reportFatal } = createErrorUtils(error =>
            calls.push(`default ${error}`),
        )
        installCrashRecorder(utils, error => calls.push(`record ${error}`))

        // Like Sentry, which calls the handler that was there before
        const previous = utils.getGlobalHandler()!
        utils.setGlobalHandler((error, isFatal) => {
            calls.push(`sentry ${error}`)
            previous(error, isFatal)
        })

        reportFatal('boom')
        expect(calls).toEqual(['record boom', 'sentry boom', 'default boom'])
    })

    test('records thrown undefined, and later errors too', () => {
        const recorded: unknown[] = []
        const { utils, reportFatal } = createErrorUtils(() => {})
        installCrashRecorder(utils, error => recorded.push(error))

        reportFatal(undefined)
        const error = new Error('second')
        reportFatal(error)
        expect(recorded).toEqual([undefined, error])
    })

    test('calls the handler before it when recording fails', () => {
        const handler = vi.fn()
        const { utils, reportFatal } = createErrorUtils(handler)
        installCrashRecorder(utils, () => {
            throw new Error('No such method')
        })

        reportFatal('boom')
        expect(handler).toHaveBeenCalledWith('boom', true)
    })

    test('works without a handler yet, and stops wrapping when undone', () => {
        const recorded: unknown[] = []
        const { utils, reportFatal } = createErrorUtils()
        const undo = installCrashRecorder(utils, error => recorded.push(error))

        utils.setGlobalHandler(() => {})
        reportFatal('first')
        undo()
        utils.setGlobalHandler(() => {})
        reportFatal('second')
        expect(recorded).toEqual(['first'])
    })
})

test('describeError', () => {
    expect(describeError(new TypeError('x is undefined'))).toEqual({
        type: 'TypeError',
        message: 'x is undefined',
    })
    expect(describeError('text')).toEqual({ type: 'string', message: 'text' })
})

const record = (changes: Partial<CrashRecord>): CrashRecord => ({
    kind: 'java',
    time: 10_000,
    pid: 100,
    thread: 'main',
    type: 'java.lang.IllegalStateException',
    message: 'Broken\nsecond line',
    stack: '\tat com.discord.Foo.bar(Foo.kt:1)',
    duskcord: '1.11.0',
    discord: '352.6',
    android: 'Android 14 (API 34), Google',
    plugins: [],
    ...changes,
})

const exit = (changes: Partial<ExitRecord>): ExitRecord => ({
    reason: 'crash',
    time: 11_000,
    pid: 100,
    importance: 100,
    status: 0,
    description: null,
    pssKb: 204_800,
    rssKb: 300_000,
    trace: null,
    ...changes,
})

const list = (changes: Partial<CrashList>): CrashList => ({
    records: [],
    exits: [],
    exitsSupported: true,
    clearedAt: null,
    ...changes,
})

describe('toEntries', () => {
    test('joins records to the exit of their process', () => {
        const java = record({ kind: 'java' })
        const js = record({ kind: 'js', type: 'TypeError', time: 9_000 })
        const [entry, ...rest] = toEntries(
            list({ records: [java, js], exits: [exit({})] }),
        )
        expect(rest).toEqual([])
        expect(entry).toMatchObject({
            title: 'Crashed, JavaScript error',
            summary: 'TypeError: Broken',
            open: true,
            problem: true,
            time: 11_000,
        })
        expect(entry!.records).toEqual([js, java])
    })

    test('keeps records of an older process with the same ID apart', () => {
        const old = record({ time: 1_000 })
        const entries = toEntries(
            list({ records: [old], exits: [exit({ time: 500_000 })] }),
        )
        expect(entries.map(entry => entry.records)).toEqual([[], [old]])
        expect(entries.map(entry => entry.title)).toEqual([
            'Crashed',
            'Crashed',
        ])
    })

    test('groups records without exits, as on Android 10', () => {
        const entries = toEntries(
            list({
                exitsSupported: false,
                records: [
                    record({ kind: 'js', time: 20_000 }),
                    record({ kind: 'java', time: 20_500 }),
                    record({ pid: 200, time: 5_000 }),
                ],
            }),
        )
        expect(entries).toHaveLength(2)
        expect(entries[0]).toMatchObject({
            title: 'Crashed, JavaScript error',
            open: null,
            time: 20_500,
        })
        expect(entries[1]).toMatchObject({
            title: 'Crashed',
            summary: 'IllegalStateException: Broken',
        })
        expect(stateOf(entries[0]!)).toBeNull()
    })

    test('tells who restarted the app', () => {
        const closedBy = (stack: string, importance = 100) =>
            toEntries(
                list({
                    records: [
                        record({
                            kind: 'exit',
                            type: 'Runtime.exit(0)',
                            message: '',
                            stack,
                        }),
                    ],
                    exits: [exit({ reason: 'exit-self', importance })],
                }),
            )[0]

        expect(
            closedBy(
                '\tat com.jakewharton.processphoenix.ProcessPhoenix.a(Unknown Source)',
            ),
        ).toMatchObject({
            title: 'Restarted by Discord',
            summary: 'Runtime.exit(0)',
            problem: false,
        })
        expect(
            closedBy('\tat app.duskcord.UtilsKt.reloadApp(Utils.kt:20)'),
        ).toMatchObject({ title: 'Restarted by Duskcord', problem: false })
        expect(
            closedBy('\tat com.discord.Other.close(Unknown Source)'),
        ).toMatchObject({
            title: 'Closed itself',
            problem: true,
        })
        expect(
            closedBy('\tat com.discord.Other.close(Unknown Source)', 400),
        ).toMatchObject({ problem: false })
    })

    test('labels exits from Android', () => {
        const only = (changes: Partial<ExitRecord>) =>
            toEntries(list({ exits: [exit(changes)] }))[0]!

        expect(
            only({ reason: 'other', description: 'remove task' }),
        ).toMatchObject({
            title: 'Swiped away from recent apps',
            problem: false,
        })
        expect(only({ reason: 'low-memory', importance: 400 })).toMatchObject({
            title: 'Closed by Android, low memory',
            open: false,
            problem: false,
        })
        expect(only({ reason: 'low-memory', importance: 100 })).toMatchObject({
            problem: true,
        })
        expect(only({ reason: 'signaled', status: 9 })).toMatchObject({
            title: 'Ended by the system',
            summary: 'Signal 9',
        })
        expect(
            only({ reason: 'anr', importance: 400, description: 'Input' }),
        ).toMatchObject({
            title: 'Stopped responding',
            summary: 'Input',
            problem: true,
        })
        expect(only({ reason: 'package-updated' })).toMatchObject({
            title: 'Closed for an update',
            problem: false,
        })
        expect(only({ reason: 'new' as never })).toMatchObject({
            title: 'Closed, reason unknown',
        })
    })

    test('lists the newest first', () => {
        const entries = toEntries(
            list({
                exits: [
                    exit({ time: 3_000, pid: 1 }),
                    exit({ time: 9_000, pid: 2 }),
                ],
                records: [record({ time: 6_000, pid: 3 })],
            }),
        )
        expect(entries.map(entry => entry.time)).toEqual([9_000, 6_000, 3_000])
    })
})

describe('report', () => {
    const format = (time: number) => `t${time}`

    test('entry text has every detail', () => {
        const [entry] = toEntries(
            list({
                records: [
                    record({
                        kind: 'js',
                        type: 'TypeError',
                        thread: null,
                        plugins: ['emirassn.quick-delete 1.0.0'],
                    }),
                ],
                exits: [exit({ reason: 'anr', trace: '"main" prio=5' })],
            }),
        )
        expect(entryText(entry!, format)).toBe(
            [
                'Crashed, JavaScript error, t11000, while open',
                'TypeError: Broken',
                'Android: anr, status 0, importance 100, 200 MB used',
                '',
                'JavaScript error',
                'Duskcord 1.11.0, Discord 352.6, Android 14 (API 34), Google',
                'TypeError: Broken\nsecond line',
                'Plugins: emirassn.quick-delete 1.0.0',
                '\tat com.discord.Foo.bar(Foo.kt:1)',
                '',
                'Main thread',
                '"main" prio=5',
            ].join('\n'),
        )
    })

    test('report shortens stacks and says when Android is old', () => {
        const stack = Array.from({ length: 20 }, (_, i) => `line ${i}`).join(
            '\n',
        )
        const crashes = list({
            exitsSupported: false,
            records: [record({ stack })],
        })
        const text = reportText(crashes, toEntries(crashes), format)
        expect(text).toContain('Android is older than 11')
        expect(text).toContain('line 11\n[8 more lines]')
        expect(text).not.toContain('line 12')
    })

    test('report of nothing', () => {
        expect(reportText(list({}), [], format)).toBe(
            'Duskcord crash log\nAndroid tells why the app closed.\n\nNothing listed.',
        )
    })

    test('report stays short enough for the clipboard', () => {
        const crashes = list({
            records: Array.from({ length: 20 }, (_, i) =>
                record({
                    pid: i,
                    message: 'x'.repeat(5_000),
                }),
            ),
        })
        const text = reportText(crashes, toEntries(crashes), format)
        expect(text.length).toBeLessThanOrEqual(60_000 + '\n[cut]'.length)
        expect(text.endsWith('\n[cut]')).toBe(true)
    })
})

describe('likely cause', () => {
    const format = (time: number) => `t${time}`

    const pluginStack = [
        "TypeError: Cannot read property 'id' of undefined",
        '    at onPress (Duskcord:Plugin:someone.notes:1:4821)',
        '    at apply (native)',
        '    at press (address at /data/app/base.apk/assets/index.android.bundle:1:9)',
    ].join('\n')

    test('names the plugin whose code is in the stack of a JavaScript error', () => {
        const [entry] = toEntries(
            list({
                records: [
                    record({
                        kind: 'js',
                        type: 'TypeError',
                        stack: pluginStack,
                    }),
                ],
                exits: [exit({})],
            }),
        )

        expect(entry!.cause).toBe('Likely cause: plugin someone.notes')
        expect(entryText(entry!, format).split('\n').slice(0, 3)).toEqual([
            'Crashed, JavaScript error, t11000, while open',
            'TypeError: Broken',
            'Likely cause: plugin someone.notes',
        ])
    })

    test('is careful about a plugin that only ran what failed', () => {
        const [entry] = toEntries(
            list({
                records: [
                    record({
                        kind: 'js',
                        type: 'TypeError',
                        message: 'x',
                        stack: [
                            'TypeError: x',
                            '    at getChannel (address at /x/index.android.bundle:1:2)',
                            '    at anonymous (Duskcord:Plugin:someone.tools:1:977)',
                        ].join('\n'),
                    }),
                ],
            }),
        )

        expect(entry!.cause).toBe(
            'Plugin someone.tools ran what failed. It may not be the cause.',
        )
    })

    test('does not read the text of the error as its stack', () => {
        // The error quotes the stack of another error, which names a plugin that has nothing to do with it
        const message = [
            'Could not load the page:',
            '    at old (Duskcord:Plugin:quoted.one:1:1)',
        ].join('\n')

        const [entry] = toEntries(
            list({
                records: [
                    record({
                        kind: 'js',
                        type: 'Error',
                        message,
                        stack: `Error: ${message}\n    at a (address at /x/index.android.bundle:1:2)`,
                    }),
                ],
            }),
        )

        expect(entry!.cause).toBeNull()
    })

    test('names no plugin for an error without one in its stack', () => {
        const [entry] = toEntries(
            list({
                records: [
                    record({
                        kind: 'js',
                        type: 'TypeError',
                        stack: 'TypeError: x\n    at a (address at /x/index.android.bundle:1:2)',
                    }),
                ],
            }),
        )

        expect(entry!.cause).toBeNull()
    })

    test('names no plugin for a crash of native code', () => {
        const [entry] = toEntries(
            list({ records: [record({ stack: pluginStack })] }),
        )

        expect(entry!.title).toBe('Crashed')
        expect(entry!.cause).toBeNull()
    })

    test('names no plugin for an exit without a record', () => {
        const [entry] = toEntries(list({ exits: [exit({ reason: 'anr' })] }))
        expect(entry!.cause).toBeNull()
    })
})
