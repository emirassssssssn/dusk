import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createLogStream } from '../stream'
import type { LogEntry } from '~/console/buffer'
import type { LogLine } from '../protocol'

function fakeConsole() {
    const entries: LogEntry[] = []
    const listeners = new Set<() => void>()
    let nextId = 1
    return {
        list: () => entries,
        subscribe(listener: () => void) {
            listeners.add(listener)
            return () => void listeners.delete(listener)
        },
        add(text: string, extra: Partial<LogEntry> = {}) {
            entries.push({
                id: nextId++,
                time: 1000 + nextId,
                level: 'info',
                source: 'app',
                text,
                ...extra,
            })
            for (const listener of listeners) listener()
        },
        listeners,
    }
}

const texts = (batch: LogLine[]) => batch.map(line => line.text)

beforeEach(() => {
    vi.useFakeTimers()
})

afterEach(() => {
    vi.useRealTimers()
})

describe('createLogStream', () => {
    test('sends the last lines before the link first, oldest first, a few at a time', () => {
        const log = fakeConsole()
        for (const text of ['one', 'two', 'three', 'four', 'five'])
            log.add(text)
        const send = vi.fn((_: LogLine[]) => true)

        createLogStream({ ...log, send, history: 3, maxLines: 2 }).start()

        expect(send.mock.calls.map(([batch]) => texts(batch))).toEqual([
            ['three', 'four'],
            ['five'],
        ])
    })

    test('sends new lines together, after a short wait', () => {
        const log = fakeConsole()
        const send = vi.fn((_: LogLine[]) => true)
        createLogStream({ ...log, send, delayMs: 250 }).start()
        expect(send).not.toHaveBeenCalled()

        log.add('first')
        log.add('second')
        vi.advanceTimersByTime(249)
        expect(send).not.toHaveBeenCalled()

        vi.advanceTimersByTime(1)
        expect(send).toHaveBeenCalledOnce()
        expect(texts(send.mock.calls[0]![0])).toEqual(['first', 'second'])

        log.add('third')
        vi.advanceTimersByTime(250)
        expect(send).toHaveBeenCalledTimes(2)
        expect(texts(send.mock.calls[1]![0])).toEqual(['third'])
    })

    test('keeps private lines on the phone', () => {
        const log = fakeConsole()
        log.add('before')
        log.add('private before', { isPrivate: true })
        const send = vi.fn((_: LogLine[]) => true)
        createLogStream({ ...log, send }).start()

        log.add('private after', { isPrivate: true })
        log.add('after')
        vi.runAllTimers()

        const sent = send.mock.calls.flatMap(([batch]) => texts(batch))
        expect(sent).toEqual(['before', 'after'])
    })

    test('sends the line with its level, time and plugin', () => {
        const log = fakeConsole()
        log.add('from a plugin', { level: 'warn', tag: 'my-plugin', time: 5 })
        log.add('from the app', { level: 'error', time: 6 })
        const send = vi.fn((_: LogLine[]) => true)
        createLogStream({ ...log, send }).start()

        // Strict, so that a line without a plugin has no tag at all
        expect(send.mock.calls[0]![0]).toStrictEqual([
            { time: 5, level: 'warn', tag: 'my-plugin', text: 'from a plugin' },
            { time: 6, level: 'error', text: 'from the app' },
        ])
    })

    test('says how many lines were left out while the link was busy', () => {
        const log = fakeConsole()
        const send = vi.fn((_: LogLine[]) => false)
        createLogStream({ ...log, send }).start()

        log.add('lost one')
        log.add('lost two')
        vi.runAllTimers()
        expect(send).toHaveBeenCalledOnce()

        send.mockImplementation(() => true)
        log.add('kept')
        vi.runAllTimers()

        const batch = send.mock.calls[1]![0]
        expect(batch[0]).toMatchObject({
            level: 'warn',
            text: '(2 lines left out, as the link was busy)',
        })
        expect(texts(batch).slice(1)).toEqual(['kept'])

        // Said once, after which the count starts again
        log.add('next')
        vi.runAllTimers()
        expect(texts(send.mock.calls[2]![0])).toEqual(['next'])
    })

    test('sends a line longer than the limit alone, and goes on', () => {
        const log = fakeConsole()
        const send = vi.fn((_: LogLine[]) => true)
        createLogStream({ ...log, send, maxChars: 10 }).start()

        log.add('short')
        log.add('a line far longer than ten')
        log.add('end')
        vi.runAllTimers()

        expect(send.mock.calls.map(([batch]) => texts(batch))).toEqual([
            ['short'],
            ['a line far longer than ten'],
            ['end'],
        ])
    })

    test('counts only lines that go, for the history', () => {
        const log = fakeConsole()
        log.add('one')
        log.add('two')
        log.add('private', { isPrivate: true })
        log.add('three')
        const send = vi.fn((_: LogLine[]) => true)
        createLogStream({ ...log, send, history: 2 }).start()

        expect(send.mock.calls.flatMap(([batch]) => texts(batch))).toEqual([
            'two',
            'three',
        ])
    })

    test('sends only new lines without history', () => {
        const log = fakeConsole()
        log.add('old')
        const send = vi.fn((_: LogLine[]) => true)
        createLogStream({ ...log, send, history: 0 }).start()
        expect(send).not.toHaveBeenCalled()

        log.add('new')
        vi.runAllTimers()
        expect(texts(send.mock.calls[0]![0])).toEqual(['new'])
    })

    test('starts after private lines, when there is nothing else', () => {
        const log = fakeConsole()
        log.add('private', { isPrivate: true })
        const send = vi.fn((_: LogLine[]) => true)
        createLogStream({ ...log, send }).start()
        expect(send).not.toHaveBeenCalled()

        log.add('new')
        vi.runAllTimers()
        expect(send.mock.calls.flatMap(([batch]) => texts(batch))).toEqual([
            'new',
        ])
    })

    test('sends nothing after it stops', () => {
        const log = fakeConsole()
        const send = vi.fn((_: LogLine[]) => true)
        const stream = createLogStream({ ...log, send })
        stream.start()

        log.add('waiting')
        stream.stop()
        vi.runAllTimers()
        log.add('after')
        vi.runAllTimers()

        expect(send).not.toHaveBeenCalled()
        expect(log.listeners.size).toBe(0)
    })
})
