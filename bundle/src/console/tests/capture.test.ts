import { describe, expect, test, vi } from 'vitest'
import { installHookCapture, levelOfHook, wrapLogger } from '../capture'
import type { HookTarget, LoggingHook } from '../capture'

function setup(target: HookTarget = {}) {
    const native = vi.fn<LoggingHook>()
    if (!('nativeLoggingHook' in target)) target.nativeLoggingHook = native
    const records: [string, number][] = []
    const restore = installHookCapture(target, (message, level) => {
        records.push([message, level])
    })
    return { target, native, records, restore }
}

describe('installHookCapture', () => {
    test('records each log, then passes it on', () => {
        const { target, native, records } = setup()
        target.nativeLoggingHook!('hello', 2)

        expect(records).toEqual([['hello', 2]])
        expect(native).toHaveBeenCalledWith('hello', 2)
    })

    test('records the logs of a hook set later, and passes them to it', () => {
        const { target, native, records } = setup()
        const later = vi.fn<LoggingHook>()
        target.nativeLoggingHook = later
        target.nativeLoggingHook!('x', 1)

        expect(records).toEqual([['x', 1]])
        expect(later).toHaveBeenCalledWith('x', 1)
        expect(native).not.toHaveBeenCalled()
    })

    test('a later hook that calls the one before it makes no loop', () => {
        const { target, native, records } = setup()
        const before = target.nativeLoggingHook!
        const later = vi.fn<LoggingHook>((message, level) =>
            before(message, level),
        )
        target.nativeLoggingHook = later
        target.nativeLoggingHook!('x', 3)

        expect(records).toEqual([['x', 3]])
        expect(later).toHaveBeenCalledTimes(1)
        expect(native).toHaveBeenCalledTimes(1)
    })

    test('setting its own hook again changes nothing', () => {
        const { target, native, records } = setup()
        const own = target.nativeLoggingHook
        target.nativeLoggingHook = own
        target.nativeLoggingHook!('x', 1)

        expect(records).toHaveLength(1)
        expect(native).toHaveBeenCalledTimes(1)
    })

    test('a log made while recording goes to the first hook, without a record', () => {
        const target: HookTarget = {}
        const native = vi.fn<LoggingHook>()
        target.nativeLoggingHook = native
        const records: string[] = []
        installHookCapture(target, message => {
            records.push(message)
            target.nativeLoggingHook!('from inside', 2)
        })

        target.nativeLoggingHook!('outside', 1)
        expect(records).toEqual(['outside'])
        expect(native.mock.calls).toEqual([
            ['from inside', 2],
            ['outside', 1],
        ])
    })

    test('a record that throws still lets the log through', () => {
        const target: HookTarget = {}
        const native = vi.fn<LoggingHook>()
        target.nativeLoggingHook = native
        installHookCapture(target, () => {
            throw new Error('broken')
        })

        target.nativeLoggingHook!('x', 1)
        expect(native).toHaveBeenCalledWith('x', 1)
    })

    test('records without a hook', () => {
        const target: HookTarget = {}
        const records: string[] = []
        installHookCapture(target, message => records.push(message))

        target.nativeLoggingHook!('alone', 1)
        expect(records).toEqual(['alone'])
    })

    test('putting it back leaves the last hook', () => {
        const { target, records, restore } = setup()
        const later = vi.fn<LoggingHook>()
        target.nativeLoggingHook = later
        restore()

        expect(target.nativeLoggingHook).toBe(later)
        target.nativeLoggingHook!('x', 1)
        expect(records).toEqual([])
    })

    test('a property that can not be defined again is replaced once', () => {
        const native = vi.fn<LoggingHook>()
        const target: HookTarget = {}
        Object.defineProperty(target, 'nativeLoggingHook', {
            value: native,
            writable: true,
            configurable: false,
        })
        const records: string[] = []
        installHookCapture(target, message => records.push(message))

        target.nativeLoggingHook!('x', 1)
        expect(records).toEqual(['x'])
        expect(native).toHaveBeenCalledWith('x', 1)
    })
})

test('levelOfHook follows the levels of React Native', () => {
    expect([0, 1, 2, 3, 4, -1].map(levelOfHook)).toEqual([
        'debug',
        'info',
        'warn',
        'error',
        'error',
        'debug',
    ])
})

describe('wrapLogger', () => {
    function makeLogger() {
        const calls: [string, unknown, unknown[]][] = []
        const logger: Record<string, unknown> = { name: 'Test' }
        for (const method of [
            'log',
            'logDangerously',
            'info',
            'warn',
            'error',
            'verbose',
            'verboseDangerously',
            'trace',
            'time',
        ])
            logger[method] = function (this: unknown, ...args: unknown[]) {
                calls.push([method, this, args])
                return method
            }
        return { logger, calls }
    }

    test('records each call with its level, then calls the method', () => {
        const { logger, calls } = makeLogger()
        const records: [string, unknown[], boolean][] = []
        wrapLogger(logger, (level, args, isPrivate) =>
            records.push([level, args, isPrivate]),
        )

        for (const method of [
            'log',
            'logDangerously',
            'info',
            'warn',
            'error',
            'verbose',
            'verboseDangerously',
            'trace',
        ])
            expect(
                (logger[method] as (...args: unknown[]) => unknown)(1, 'a'),
            ).toBe(method)

        expect(records.map(([level]) => level)).toEqual([
            'info',
            'info',
            'info',
            'warn',
            'error',
            'debug',
            'debug',
            'debug',
        ])
        expect(records[0]![1]).toEqual([1, 'a'])
        // Discord's names for logs with personal data mark them private
        expect(records.map(([, , isPrivate]) => isPrivate)).toEqual([
            false,
            true,
            false,
            false,
            false,
            false,
            true,
            false,
        ])
        expect(calls.every(([, self]) => self === logger)).toBe(true)
    })

    test('leaves other methods alone', () => {
        const { logger } = makeLogger()
        const time = logger.time
        wrapLogger(logger, () => {})
        expect(logger.time).toBe(time)
    })

    test('a record that throws still calls the method', () => {
        const { logger, calls } = makeLogger()
        wrapLogger(logger, () => {
            throw new Error('broken')
        })
        const warn = logger.warn as (this: unknown) => void
        warn.call(logger)
        expect(calls).toHaveLength(1)
    })

    test('a frozen logger stays as it is', () => {
        const { logger } = makeLogger()
        Object.freeze(logger)
        expect(() => wrapLogger(logger, () => {})).not.toThrow()
    })
})
