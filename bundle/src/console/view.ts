import { formatLine, formatStamp } from './file'
import { shortError } from './text'
import type { LogEntry, LogLevel } from './buffer'

export type LevelFilter = 'all' | LogLevel

export const LevelFilters: readonly LevelFilter[] = [
    'all',
    'error',
    'warn',
    'info',
    'debug',
]

/** Entries of one level, whose text or plugin holds the query in any case. */
export function filterEntries(
    entries: readonly LogEntry[],
    level: LevelFilter,
    query: string,
) {
    const needle = query.trim().toLowerCase()
    if (level === 'all' && !needle) return entries

    return entries.filter(
        entry =>
            (level === 'all' || entry.level === level) &&
            (!needle ||
                entry.text.toLowerCase().includes(needle) ||
                (entry.tag?.toLowerCase().includes(needle) ?? false)),
    )
}

/** Entries of each level, and all of them. */
export function countLevels(entries: readonly LogEntry[]) {
    const counts: Record<LevelFilter, number> = {
        all: entries.length,
        error: 0,
        warn: 0,
        info: 0,
        debug: 0,
    }
    for (const entry of entries) counts[entry.level]++
    return counts
}

/** Most characters that a copy puts on the clipboard, which takes only so much. */
export const MaxCopyChars = 100_000

/** Lines for the clipboard: the newest entries that fit, oldest first. */
export function copyText(
    entries: readonly LogEntry[],
    maxChars = MaxCopyChars,
) {
    const lines: string[] = []
    let chars = 0

    for (let i = entries.length - 1; i >= 0; i--) {
        const line = formatLine(entries[i]!)
        if (chars + line.length > maxChars && lines.length) break
        lines.push(line)
        chars += line.length
    }

    lines.reverse()
    return {
        text: lines.join(''),
        count: lines.length,
        cut: lines.length < entries.length,
    }
}

/** Time of an entry, like `23:10:41.123`. */
export function formatClock(time: number) {
    return formatStamp(time).slice(11)
}

const FileName =
    /^duskcord-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-\d+(?:-(\d+))?\.log$/

/** When the run of a log file started, like `2026-12-25 23:10:41`, with its part after the first. */
export function describeFileName(name: string) {
    const match = FileName.exec(name)
    if (!match) return name
    const [, year, month, day, hour, minute, second, part] = match
    const start = `${year}-${month}-${day} ${hour}:${minute}:${second}`
    return part ? `${start} (${part})` : start
}

/** Size of a file, like `12 KB`. */
/** Error that native code sends when Android 9 or older has no storage permission, the same as in LogSupport.kt. */
export const StoragePermissionError = 'storage-permission'

/** One line about a failed action on log files, or the hint when the storage permission is missing. */
export function describeFileError(error: unknown, permissionHint: string) {
    const text = shortError(error)
    return text === StoragePermissionError ? permissionHint : text
}

export function formatSize(bytes: number) {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
