export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

/**
 * Where an entry comes from.
 * - `app`: the console of the app, which Duskcord, Discord and plugins write to.
 * - `plugin`: the logger of a plugin, with the plugin's ID as tag.
 * - `crash`: an error that closed the app.
 */
export type LogSource = 'app' | 'plugin' | 'crash'

export interface LogEntry {
    /** Grows by one for each entry, also across a clear. */
    id: number
    time: number
    level: LogLevel
    source: LogSource
    /** ID of the plugin, for `plugin`. */
    tag?: string
    text: string
    /**
     * Set for a line that a plugin marked as one that can hold personal data, with Discord's `logDangerously`.
     * It shows in the console but never goes to a file.
     */
    isPrivate?: boolean
}

export type NewLogEntry = Omit<LogEntry, 'id'>

export interface LogBuffer {
    add(entry: NewLogEntry): LogEntry
    /** Oldest first. The same array until the buffer changes. */
    list(): readonly LogEntry[]
    clear(): void
    /** Runs the listener after changes, as often as `notify` lets it. */
    subscribe(listener: () => void): () => void
}

export interface LogBufferOptions {
    maxEntries: number
    /** Most characters of all texts together. */
    maxChars: number
    /** Runs the listeners, now or later. Several changes may share one run. Defaults to now. */
    notify?: (run: () => void) => void
}

/** Keeps the newest entries within both limits. */
export function createLogBuffer({
    maxEntries,
    maxChars,
    notify = run => run(),
}: LogBufferOptions): LogBuffer {
    let entries: LogEntry[] = []
    // Index of the oldest kept entry, so dropping one doesn't move the others
    let start = 0
    let chars = 0
    let nextId = 1
    let snapshot: readonly LogEntry[] | undefined
    let pending = false
    const listeners = new Set<() => void>()

    function changed() {
        snapshot = undefined
        if (!listeners.size || pending) return

        pending = true
        notify(() => {
            pending = false
            for (const listener of [...listeners])
                try {
                    listener()
                } catch {}
        })
    }

    function trim() {
        while (
            entries.length - start > maxEntries ||
            (chars > maxChars && entries.length - start > 1)
        )
            chars -= entries[start++]!.text.length

        if (start > maxEntries / 2) {
            entries = entries.slice(start)
            start = 0
        }
    }

    return {
        add(entry) {
            const added: LogEntry = { ...entry, id: nextId++ }
            entries.push(added)
            chars += added.text.length
            trim()
            changed()
            return added
        },
        list() {
            if (!snapshot) snapshot = Object.freeze(entries.slice(start))
            return snapshot
        },
        clear() {
            entries = []
            start = 0
            chars = 0
            changed()
        },
        subscribe(listener) {
            listeners.add(listener)
            return () => {
                listeners.delete(listener)
            }
        },
    }
}
