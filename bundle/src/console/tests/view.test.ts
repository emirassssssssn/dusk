import { describe, expect, test } from 'vitest'
import { formatLine } from '../file'
import {
    copyText,
    countLevels,
    describeFileError,
    describeFileName,
    filterEntries,
    formatClock,
    formatSize,
} from '../view'
import type { LogEntry, LogLevel } from '../buffer'

let nextId = 1
const entry = (level: LogLevel, text: string, tag?: string): LogEntry => ({
    id: nextId++,
    time: new Date(2026, 11, 25, 9, 5, 7, 42).getTime(),
    level,
    source: tag ? 'plugin' : 'app',
    tag,
    text,
})

const entries = [
    entry('error', 'Failed lookup: Logger'),
    entry('warn', 'Slow start'),
    entry('info', 'Loaded 37 plugins'),
    entry('debug', 'trace line'),
    entry('error', 'Request failed', 'emirassn.quick-delete'),
]

describe('filterEntries', () => {
    test('gives the same list with no filter', () => {
        expect(filterEntries(entries, 'all', '  ')).toBe(entries)
    })

    test('keeps one level', () => {
        expect(filterEntries(entries, 'error', '').map(e => e.text)).toEqual([
            'Failed lookup: Logger',
            'Request failed',
        ])
    })

    test('finds a text or a plugin in any case', () => {
        expect(
            filterEntries(entries, 'all', 'FAILED').map(e => e.text),
        ).toEqual(['Failed lookup: Logger', 'Request failed'])
        expect(filterEntries(entries, 'all', 'quick-DELETE')).toHaveLength(1)
        expect(filterEntries(entries, 'warn', 'failed')).toEqual([])
    })
})

test('countLevels counts each level and all', () => {
    expect(countLevels(entries)).toEqual({
        all: 5,
        error: 2,
        warn: 1,
        info: 1,
        debug: 1,
    })
})

describe('copyText', () => {
    test('copies every line, oldest first', () => {
        const { text, count, cut } = copyText(entries)
        expect(text).toBe(entries.map(formatLine).join(''))
        expect(count).toBe(5)
        expect(cut).toBe(false)
    })

    test('keeps the newest lines that fit', () => {
        const line = formatLine(entries[4]!).length
        const { text, count, cut } = copyText(entries, line + 5)
        expect(text).toBe(formatLine(entries[4]!))
        expect(count).toBe(1)
        expect(cut).toBe(true)
    })

    test('copies one line even when it is too long', () => {
        expect(copyText([entries[0]!], 3).count).toBe(1)
    })
})

test('formatClock gives the time of day', () => {
    expect(formatClock(entries[0]!.time)).toBe('09:05:07.042')
})

describe('describeFileName', () => {
    test('reads the start of the run and the part', () => {
        expect(describeFileName('duskcord-20261225-231041-42.log')).toBe(
            '2026-12-25 23:10:41',
        )
        expect(describeFileName('duskcord-20261225-231041-42-3.log')).toBe(
            '2026-12-25 23:10:41 (3)',
        )
    })

    test('gives other names as they are', () => {
        expect(describeFileName('notes.txt')).toBe('notes.txt')
    })
})

test('formatSize uses the closest unit', () => {
    expect(
        [0, 1023, 1024, 50_000, 1_048_576, 10_485_760].map(formatSize),
    ).toEqual(['0 B', '1023 B', '1 KB', '49 KB', '1.0 MB', '10.0 MB'])
})

describe('describeFileError', () => {
    test('shows the first line of a native error, without the Java names', () => {
        expect(
            describeFileError(
                new Error(
                    'Call failed: java.io.FileNotFoundException: Downloads/Duskcord/a.txt (Read-only file system)\n\tat java.io.FileOutputStream.open0(Native Method)',
                ),
                'hint',
            ),
        ).toBe('Downloads/Duskcord/a.txt (Read-only file system)')
    })

    test('gives the hint when the storage permission is missing', () => {
        expect(
            describeFileError(
                new Error(
                    'Call failed: java.lang.SecurityException: storage-permission\n\tat app.duskcord.xposed.tweaks.LogSupportKt.exportToFolder(LogSupport.kt:120)',
                ),
                'hint',
            ),
        ).toBe('hint')
        expect(describeFileError('storage-permission', 'hint')).toBe('hint')
    })
})
