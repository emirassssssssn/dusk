import { shortError } from './text'
import type { LogEntry, LogLevel } from './buffer'

const LevelLetters: Record<LogLevel, string> = {
    debug: 'D',
    info: 'I',
    warn: 'W',
    error: 'E',
}

function pad(value: number, length = 2) {
    return String(value).padStart(length, '0')
}

/** Local date and time to the millisecond, like `2026-12-25 23:10:41.123`. */
export function formatStamp(time: number) {
    const date = new Date(time)
    return (
        `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
        `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`
    )
}

/** One entry as lines of a log file. Lines after the first are indented. */
export function formatLine(entry: LogEntry) {
    const tag = entry.tag
        ? `[${entry.tag}] `
        : entry.source === 'crash'
          ? '[crash] '
          : ''
    const text = entry.text.replace(/\r?\n/g, '\n    ')
    return `${formatStamp(entry.time)} ${LevelLetters[entry.level]} ${tag}${text}\n`
}

export interface FileSinkTarget {
    /**
     * Appends text to the log file of this run before it returns, and throws when it can't.
     *
     * Sync, so lines keep their order and none is still on its way when the app closes after an error. Lines go
     * in batches, at most one every few seconds, so the app waits only a moment.
     */
    append(text: string): unknown
}

export interface FileSinkOptions {
    /** Time that lines wait, so several go in one write. */
    delayMs?: number
    /** Lines that wait this long go at once. */
    flushAtChars?: number
    /** Most characters that wait. Older lines go first when the file can't be written. */
    maxPendingChars?: number
    /** Failed writes in a row before the sink gives up. */
    maxFailures?: number
    setTimer?: (run: () => void, ms: number) => unknown
    clearTimer?: (handle: unknown) => void
}

export type FileSinkState =
    | { kind: 'off' }
    | { kind: 'on' }
    | { kind: 'failed'; error: string }

export interface FileSink {
    readonly state: FileSinkState
    /**
     * Starts to write, with the header and the lines at once, such as the entries since the app started.
     * The header stays when the lines are too many, and the oldest lines go.
     */
    start(header: string, lines: readonly string[]): void
    /** Writes what waits, then stops. */
    stop(): void
    /** Adds an entry. Private entries never go to the file. */
    push(entry: LogEntry): void
    /** Writes what waits, now. Never throws, so it can run while the app closes. */
    flush(): void
    subscribe(listener: () => void): () => void
}

/** Writes entries to the log file in batches. */
export function createFileSink(
    target: FileSinkTarget,
    {
        delayMs = 2000,
        flushAtChars = 64_000,
        maxPendingChars = 512_000,
        maxFailures = 3,
        setTimer = (run, ms) => setTimeout(run, ms),
        clearTimer = handle => clearTimeout(handle as number),
    }: FileSinkOptions = {},
): FileSink {
    let state: FileSinkState = { kind: 'off' }
    let pending: string[] = []
    let pendingChars = 0
    /** First line of the file until it is written. Kept apart, so that no limit drops it. */
    let header = ''
    let timer: unknown
    let failures = 0
    const listeners = new Set<() => void>()

    function setState(next: FileSinkState) {
        state = next
        for (const listener of [...listeners])
            try {
                listener()
            } catch {}
    }

    function add(line: string) {
        pending.push(line)
        pendingChars += line.length
        while (pendingChars > maxPendingChars && pending.length > 1)
            pendingChars -= pending.shift()!.length
    }

    function take() {
        const batch = pending
        pending = []
        pendingChars = 0
        return batch
    }

    function schedule(ms = delayMs) {
        if (timer !== undefined) return
        timer = setTimer(() => {
            timer = undefined
            write()
        }, ms)
    }

    function cancel() {
        if (timer === undefined) return
        clearTimer(timer)
        timer = undefined
    }

    /** Writes every line that waits. After a failed write the lines wait again, for a later try. */
    function write() {
        cancel()
        if (!pending.length && !header) return

        const batch = take()
        try {
            target.append(header + batch.join(''))
            header = ''
            failures = 0
        } catch (e) {
            // Nothing else runs during the write, so the batch is all there is
            for (const line of batch) add(line)

            if (++failures >= maxFailures) {
                take()
                header = ''
                setState({ kind: 'failed', error: shortError(e) })
            } else if (state.kind === 'on') schedule(delayMs * 2 ** failures)
        }
    }

    return {
        get state() {
            return state
        },
        start(firstLine, lines) {
            if (state.kind === 'on') return
            failures = 0
            header = firstLine
            for (const line of lines) add(line)
            setState({ kind: 'on' })
            write()
        },
        stop() {
            if (state.kind !== 'on') return
            write()
            // Lines that couldn't be written stay out, as the switch is off now
            take()
            header = ''
            cancel()
            setState({ kind: 'off' })
        },
        push(entry) {
            if (state.kind !== 'on' || entry.isPrivate) return
            add(formatLine(entry))
            if (pendingChars >= flushAtChars) write()
            else schedule()
        },
        flush() {
            try {
                write()
            } catch {}
        },
        subscribe(listener) {
            listeners.add(listener)
            return () => {
                listeners.delete(listener)
            }
        },
    }
}
