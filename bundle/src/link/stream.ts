import type { LogEntry } from '~/console/buffer'
import type { LogLine } from './protocol'

export interface LogStreamOptions {
    /** Entries of the console, oldest first. */
    list(): readonly LogEntry[]
    subscribe(listener: () => void): () => void
    /** Sends lines to the computer. `false` when the link can't take them now. */
    send(lines: LogLine[]): boolean
    /** Time that new lines wait, so that several go in one message. */
    delayMs?: number
    /** Lines that went to the console before the link, sent first. */
    history?: number
    maxLines?: number
    maxChars?: number
}

const toLine = ({ time, level, tag, text }: LogEntry): LogLine =>
    tag === undefined ? { time, level, text } : { time, level, tag, text }

/**
 * Sends the console's lines to the computer, a few at a time: first the last ones before the link, then each new
 * one. Lines that a plugin marked as private stay on the phone. The console hid secrets in each line already.
 */
export function createLogStream({
    list,
    subscribe,
    send,
    delayMs = 250,
    history = 100,
    maxLines = 200,
    maxChars = 256_000,
}: LogStreamOptions) {
    let sentThrough = 0
    let dropped = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let unsubscribe: (() => void) | undefined

    function flush() {
        timer = undefined
        const entries = list().filter(
            entry => entry.id > sentThrough && !entry.isPrivate,
        )
        if (!entries.length) return
        sentThrough = entries.at(-1)!.id

        let index = 0
        while (index < entries.length) {
            const batch: LogLine[] = []
            if (dropped)
                batch.push({
                    time: Date.now(),
                    level: 'warn',
                    text: `(${dropped} lines left out, as the link was busy)`,
                })

            // At least one line, also one past the limit, so that each round moves on
            let taken = 0
            let chars = 0
            while (
                index < entries.length &&
                taken < maxLines &&
                (!taken || chars + entries[index]!.text.length <= maxChars)
            ) {
                chars += entries[index]!.text.length
                batch.push(toLine(entries[index++]!))
                taken++
            }

            if (send(batch)) dropped = 0
            else dropped += taken
        }
    }

    const schedule = () => {
        timer ??= setTimeout(flush, delayMs)
    }

    return {
        start() {
            const entries = list().filter(entry => !entry.isPrivate)
            const first = entries[Math.max(0, entries.length - history)]
            sentThrough = first ? first.id - 1 : (list().at(-1)?.id ?? 0)
            flush()
            unsubscribe = subscribe(schedule)
        },
        stop() {
            unsubscribe?.()
            unsubscribe = undefined
            if (timer) clearTimeout(timer)
            timer = undefined
        },
    }
}
