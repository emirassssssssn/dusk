import { prune, readEntries, readOptions } from './log'
import type { PluginApi } from '@duskcord/plugins/types'
import type { Entry, Options, Storage } from './log'

export type JsonStorage = PluginApi<{ jsonStorage: Storage }>['jsonStorage']

/** Saving a big log after every message would slow the phone down. */
const SaveDelay = 4000

export type LogStore = ReturnType<typeof createLogStore>

/** The log in the file of the plugin, with new entries saved together. */
export function createLogStore(storage: JsonStorage, now = () => Date.now()) {
    /** Oldest first. */
    let pending: Entry[] = []
    let timer: ReturnType<typeof setTimeout> | undefined

    const read = async () => storage.cache ?? (await storage.get())

    async function write(
        change: (cache: Partial<Storage>) => Partial<Storage>,
    ) {
        const cache = await read()
        const next = { ...cache, ...change(cache) }
        const options = readOptions(next)
        await storage.set(
            {
                ...next,
                ...options,
                entries: prune(readEntries(next), options, now()),
            },
            true,
        )
    }

    async function flush() {
        if (timer) clearTimeout(timer)
        timer = undefined
        if (!pending.length) return
        const added = pending.reverse()
        pending = []
        await write(cache => ({ entries: [...added, ...readEntries(cache)] }))
    }

    return {
        add(entry: Entry) {
            pending.push(entry)
            timer ??= setTimeout(flush, SaveDelay)
        },
        flush,
        /** Newest first, with the ones that aren't saved yet. */
        entries: () =>
            [...pending].reverse().concat(readEntries(storage.cache)),
        options: () => readOptions(storage.cache),
        setOptions: (changes: Partial<Options>) => write(() => changes),
        remove: async (entry: Entry) => {
            await flush()
            // The file holds copies, so entries are the same by what they say
            const key = keyOf(entry)
            await write(cache => ({
                entries: readEntries(cache).filter(
                    other => keyOf(other) !== key,
                ),
            }))
        },
        clear: async () => {
            pending = []
            await flush()
            await write(() => ({ entries: [] }))
        },
    }
}

export const keyOf = (entry: Entry) => `${entry.kind}:${entry.id}:${entry.at}`

/** The store of the running plugin, which the settings can use. */
export const running: { store?: LogStore } = {}
