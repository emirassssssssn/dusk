import { describe, expect, test, vi } from 'vitest'
import { createFileSink, formatLine, formatStamp } from '../file'
import type { LogEntry } from '../buffer'
import type { FileSinkOptions } from '../file'

const time = new Date(2026, 11, 25, 23, 10, 41, 7).getTime()

const entry = (text: string, extra: Partial<LogEntry> = {}): LogEntry => ({
    id: 1,
    time,
    level: 'info',
    source: 'app',
    text,
    ...extra,
})

describe('formatLine', () => {
    test('writes local time, level, tag and text', () => {
        expect(formatStamp(time)).toBe('2026-12-25 23:10:41.007')
        expect(formatLine(entry('hello'))).toBe(
            '2026-12-25 23:10:41.007 I hello\n',
        )
        expect(
            formatLine(
                entry('broke', {
                    level: 'error',
                    source: 'plugin',
                    tag: 'emirassn.quick-delete',
                }),
            ),
        ).toBe('2026-12-25 23:10:41.007 E [emirassn.quick-delete] broke\n')
        expect(
            formatLine(
                entry('TypeError: x', { level: 'error', source: 'crash' }),
            ),
        ).toBe('2026-12-25 23:10:41.007 E [crash] TypeError: x\n')
    })

    test('indents the lines after the first', () => {
        expect(formatLine(entry('a\nb\r\nc', { level: 'warn' }))).toBe(
            '2026-12-25 23:10:41.007 W a\n    b\n    c\n',
        )
    })
})

/** A sink with a file and timers that the test runs by hand. */
function setup(options: FileSinkOptions = {}) {
    const writes: string[] = []
    const timers: { run: () => void; ms: number; done: boolean }[] = []
    const state = { fail: null as Error | null }

    const sink = createFileSink(
        {
            append(text) {
                if (state.fail) throw state.fail
                writes.push(text)
                return true
            },
        },
        {
            setTimer: (run, ms) => {
                timers.push({ run, ms, done: false })
                return timers.length - 1
            },
            clearTimer: handle => {
                timers[handle as number]!.done = true
            },
            ...options,
        },
    )

    /** Runs the timers that are due, like time passing. */
    function tick() {
        for (const timer of timers.splice(0))
            if (!timer.done) {
                timer.done = true
                timer.run()
            }
    }

    const waiting = () => timers.filter(timer => !timer.done)

    return { sink, writes, state, tick, waiting }
}

const line = (text: string) => formatLine(entry(text))

describe('createFileSink', () => {
    test('writes nothing while it is off', () => {
        const { sink, writes, tick } = setup()
        sink.push(entry('ignored'))
        tick()
        sink.flush()

        expect(writes).toEqual([])
        expect(sink.state).toEqual({ kind: 'off' })
    })

    test('starts with the header and the lines in one write', () => {
        const { sink, writes } = setup()
        sink.start('head\n', ['a\n', 'b\n'])

        expect(writes).toEqual(['head\na\nb\n'])
        expect(sink.state).toEqual({ kind: 'on' })
    })

    test('keeps the header when the first lines are too many', () => {
        const { sink, writes } = setup({ maxPendingChars: 10 })
        sink.start('head\n', ['1234\n', '5678\n', 'abcd\n'])

        // The oldest lines go, the header stays
        expect(writes).toEqual(['head\n5678\nabcd\n'])
    })

    test('keeps the header when the first write fails and the lines are too many', () => {
        const { sink, writes, state, tick } = setup({ maxPendingChars: 10 })
        state.fail = new Error('busy')
        sink.start('head\n', ['1234\n'])
        sink.push(entry('x'.repeat(30)))
        sink.push(entry('last'))

        state.fail = null
        tick()
        expect(writes).toEqual([`head\n${line('last')}`])
    })

    test('lines wait for the timer and go in one write', () => {
        const { sink, writes, tick, waiting } = setup()
        sink.start('head\n', [])
        writes.length = 0

        sink.push(entry('a'))
        sink.push(entry('b'))
        expect(writes).toEqual([])
        expect(waiting()).toHaveLength(1)
        expect(waiting()[0]!.ms).toBe(2000)

        tick()
        expect(writes).toEqual([line('a') + line('b')])
    })

    test('many waiting characters go at once', () => {
        const { sink, writes } = setup({ flushAtChars: 50 })
        sink.start('head\n', [])
        writes.length = 0

        sink.push(entry('x'.repeat(60)))
        expect(writes).toEqual([line('x'.repeat(60))])
    })

    test('leaves private entries out', () => {
        const { sink, writes, tick } = setup()
        sink.start('head\n', [])
        writes.length = 0

        sink.push(entry('secret', { isPrivate: true }))
        sink.push(entry('shown'))
        tick()
        expect(writes).toEqual([line('shown')])
    })

    test('a failed write keeps its lines in order and tries again later', () => {
        const { sink, writes, state, tick, waiting } = setup()
        sink.start('head\n', [])
        writes.length = 0

        state.fail = new Error('busy')
        sink.push(entry('a'))
        tick()
        sink.push(entry('b'))
        expect(writes).toEqual([])
        // Waits twice as long after a failure
        expect(waiting()[0]!.ms).toBe(4000)

        state.fail = null
        tick()
        expect(writes).toEqual([line('a') + line('b')])
    })

    test('a good write starts the count of failures again', () => {
        const { sink, writes, state, tick } = setup({ maxFailures: 2 })
        sink.start('head\n', [])
        writes.length = 0

        state.fail = new Error('busy')
        sink.push(entry('a'))
        tick()
        state.fail = null
        tick()
        expect(writes).toEqual([line('a')])

        state.fail = new Error('busy')
        sink.push(entry('b'))
        tick()
        expect(sink.state).toEqual({ kind: 'on' })

        state.fail = null
        tick()
        expect(writes).toEqual([line('a'), line('b')])
    })

    test('gives up after failed writes in a row, and says why in one line', () => {
        const { sink, writes, state, tick } = setup({ maxFailures: 2 })
        const listener = vi.fn()
        sink.subscribe(listener)
        sink.start('head\n', [])
        listener.mockClear()
        writes.length = 0

        state.fail = new Error(
            'Call failed: java.io.IOException: No space left on device\n\tat app.duskcord.Logs.append',
        )
        sink.push(entry('a'))
        tick()
        tick()

        expect(sink.state).toEqual({
            kind: 'failed',
            error: 'No space left on device',
        })
        expect(listener).toHaveBeenCalledTimes(1)

        // Nothing waits anymore, not even for a crash
        state.fail = null
        sink.push(entry('later'))
        tick()
        sink.flush()
        expect(writes).toEqual([])

        // A new start tries again
        sink.start('again\n', [])
        expect(writes).toEqual(['again\n'])
    })

    test('a new start after giving up counts failures from zero', () => {
        const { sink, writes, state, tick } = setup({ maxFailures: 2 })
        state.fail = new Error('busy')
        sink.start('head\n', [])
        tick()
        expect(sink.state.kind).toBe('failed')

        // The header that was never written is gone too
        state.fail = null
        sink.flush()
        expect(writes).toEqual([])

        state.fail = new Error('busy')
        sink.start('again\n', [])
        expect(sink.state).toEqual({ kind: 'on' })
        state.fail = null
        tick()
        expect(writes).toEqual(['again\n'])
    })

    test("drops the oldest lines past its limit while it can't write", () => {
        const { sink, writes, state, tick } = setup({
            maxPendingChars: 100,
            maxFailures: 10,
        })
        sink.start('head\n', [])
        writes.length = 0

        state.fail = new Error('busy')
        for (const text of ['one', 'two', 'three', 'four'])
            sink.push(entry(text.padEnd(30, '.')))
        tick()

        state.fail = null
        tick()
        expect(writes).toHaveLength(1)
        expect(writes[0]).not.toContain('one')
        expect(writes[0]).toContain('four')
    })

    test('a second start changes nothing', () => {
        const { sink, writes } = setup()
        sink.start('head\n', [])
        sink.start('head again\n', [])
        expect(writes).toEqual(['head\n'])
    })

    test('a stop writes what waits, then nothing more', () => {
        const { sink, writes, tick, waiting } = setup()
        sink.start('head\n', [])
        writes.length = 0

        sink.push(entry('last'))
        sink.stop()
        expect(writes).toEqual([line('last')])
        expect(sink.state).toEqual({ kind: 'off' })
        expect(waiting()).toEqual([])

        sink.push(entry('after'))
        tick()
        expect(writes).toEqual([line('last')])
    })

    test('a stop and a new start keep every line in order', () => {
        const { sink, writes } = setup()
        sink.start('head\n', [])
        sink.push(entry('a1'))
        sink.push(entry('a2'))
        sink.stop()
        sink.start('head again\n', [line('b1')])

        expect(writes.join('')).toBe(
            `head\n${line('a1')}${line('a2')}head again\n${line('b1')}`,
        )
    })

    test('a stop drops the lines and the header it could not write', () => {
        const { sink, writes, state, waiting } = setup()
        state.fail = new Error('busy')
        sink.start('head\n', [])
        sink.push(entry('lost'))
        sink.stop()

        // Nothing is left to write while the switch is off, and no try waits
        expect(waiting()).toEqual([])
        state.fail = null
        sink.flush()
        expect(writes).toEqual([])

        sink.start('again\n', [])
        expect(writes).toEqual(['again\n'])
    })

    test('a flush writes at once, also a crash line that went over the size', () => {
        const { sink, writes, waiting } = setup({ flushAtChars: 40 })
        sink.start('head\n', [])
        writes.length = 0

        sink.push(entry('before'))
        sink.push(entry('crash'.repeat(10), { source: 'crash' }))
        sink.flush()

        // The crash line wrote both, at once, and nothing is left on its way
        expect(writes).toEqual([
            line('before') +
                formatLine(entry('crash'.repeat(10), { source: 'crash' })),
        ])
        expect(waiting()).toEqual([])
    })

    test('a flush never throws', () => {
        const { sink, state } = setup()
        sink.start('head\n', [])
        state.fail = new Error('closed')
        sink.push(entry('a'))
        expect(() => sink.flush()).not.toThrow()
    })
})
