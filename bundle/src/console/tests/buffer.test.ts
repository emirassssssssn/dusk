import { describe, expect, test, vi } from 'vitest'
import { createLogBuffer } from '../buffer'
import type { NewLogEntry } from '../buffer'

const entry = (text: string): NewLogEntry => ({
    time: 1,
    level: 'info',
    source: 'app',
    text,
})

describe('createLogBuffer', () => {
    test('keeps the newest entries within the count', () => {
        const buffer = createLogBuffer({ maxEntries: 3, maxChars: 1000 })
        for (const text of ['a', 'b', 'c', 'd', 'e']) buffer.add(entry(text))

        expect(buffer.list().map(e => [e.id, e.text])).toEqual([
            [3, 'c'],
            [4, 'd'],
            [5, 'e'],
        ])
    })

    test('keeps the newest entries within the characters, and always the last one', () => {
        const buffer = createLogBuffer({ maxEntries: 10, maxChars: 10 })
        for (const text of ['aaaa', 'bbbb', 'cccc']) buffer.add(entry(text))
        expect(buffer.list().map(e => e.text)).toEqual(['bbbb', 'cccc'])

        buffer.add(entry('x'.repeat(50)))
        expect(buffer.list().map(e => e.text)).toEqual(['x'.repeat(50)])
    })

    test('stays right over many entries', () => {
        const buffer = createLogBuffer({ maxEntries: 100, maxChars: 1e9 })
        for (let i = 1; i <= 10_000; i++) buffer.add(entry(String(i)))

        const list = buffer.list()
        expect(list).toHaveLength(100)
        expect(list[0]!.id).toBe(9901)
        expect(list[99]!.text).toBe('10000')
    })

    test('gives the same frozen list until a change', () => {
        const buffer = createLogBuffer({ maxEntries: 10, maxChars: 100 })
        buffer.add(entry('a'))
        const list = buffer.list()

        expect(buffer.list()).toBe(list)
        expect(Object.isFrozen(list)).toBe(true)
        buffer.add(entry('b'))
        expect(buffer.list()).not.toBe(list)
    })

    test('IDs keep growing after a clear', () => {
        const buffer = createLogBuffer({ maxEntries: 10, maxChars: 100 })
        buffer.add(entry('a'))
        buffer.clear()
        expect(buffer.list()).toEqual([])
        expect(buffer.add(entry('b')).id).toBe(2)
    })

    test('a clear tells the listeners', () => {
        const buffer = createLogBuffer({ maxEntries: 10, maxChars: 100 })
        buffer.add(entry('a'))
        const listener = vi.fn()
        buffer.subscribe(listener)

        buffer.clear()
        expect(listener).toHaveBeenCalledTimes(1)
    })

    test('runs listeners once for several changes', () => {
        const runs: (() => void)[] = []
        const buffer = createLogBuffer({
            maxEntries: 10,
            maxChars: 100,
            notify: run => runs.push(run),
        })
        const listener = vi.fn()
        buffer.subscribe(listener)

        buffer.add(entry('a'))
        buffer.add(entry('b'))
        buffer.clear()
        expect(runs).toHaveLength(1)

        runs[0]!()
        expect(listener).toHaveBeenCalledTimes(1)

        buffer.add(entry('c'))
        expect(runs).toHaveLength(2)
    })

    test('asks for no run without listeners', () => {
        const notify = vi.fn()
        const buffer = createLogBuffer({
            maxEntries: 10,
            maxChars: 100,
            notify,
        })
        buffer.add(entry('a'))
        expect(notify).not.toHaveBeenCalled()
    })

    test('a listener that throws stops no other, and one that left hears nothing', () => {
        const buffer = createLogBuffer({ maxEntries: 10, maxChars: 100 })
        const after = vi.fn()
        const gone = vi.fn()
        buffer.subscribe(() => {
            throw new Error('broken')
        })
        buffer.subscribe(after)
        buffer.subscribe(gone)()

        buffer.add(entry('a'))
        expect(after).toHaveBeenCalledTimes(1)
        expect(gone).not.toHaveBeenCalled()
    })
})
