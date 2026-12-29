import {
    getClassName,
    getFunctionName,
    isProxyLike,
    readDataMember,
    readMethods,
} from './values'
import type { ModuleRegistry, ModuleState } from './registry'

/** Most words kept for one module. */
export const MaxWords = 300

/** Most modules shown for one search. */
export const MaxHits = 300

export type ModuleFilter = 'all' | 'loaded' | 'waiting' | 'failed'

export const ModuleFilters: readonly ModuleFilter[] = [
    'all',
    'loaded',
    'waiting',
    'failed',
]

export interface SearchRecord {
    id: number
    path: string | undefined
    /** Names in the exports: members, names of functions and classes, methods of stores. */
    words: readonly string[]
    /** Path and words in lower case, each on its own line, for a quick search. */
    text: string
}

export interface SearchHit {
    id: number
    path: string | undefined
    state: ModuleState
    /** The word that matched, when the path didn't. */
    matched?: string
}

export interface SearchResult {
    hits: SearchHit[]
    /** Every match, also those past {@link MaxHits}. */
    total: number
    counts: Record<ModuleFilter, number>
}

const isObjectLike = (value: unknown): value is object =>
    ((typeof value === 'object' && value !== null) ||
        typeof value === 'function') &&
    !(typeof value === 'object' && isProxyLike(value))

function addKeys(words: Set<string>, value: object) {
    let keys: string[]
    try {
        keys = Object.keys(value)
    } catch {
        return
    }
    for (const key of keys)
        if (key !== 'default' && key !== '__esModule') words.add(key)
}

function addNames(words: Set<string>, value: object) {
    const name =
        typeof value === 'function'
            ? getFunctionName(value)
            : getClassName(value)
    if (name) words.add(name)
}

/**
 * Names that a module can be found by: the members of its exports and of their default export, names of
 * functions and classes, and the methods of instances, such as those of a store. Runs no getter.
 */
export function wordsOf(exports: unknown): string[] {
    const words = new Set<string>()
    if (!isObjectLike(exports)) return []

    addKeys(words, exports)
    addNames(words, exports)

    const fallback = readDataMember(exports, 'default')
    if (isObjectLike(fallback)) {
        addKeys(words, fallback)
        addNames(words, fallback)
        if (typeof fallback === 'object')
            for (const method of readMethods(fallback)) words.add(method)
    }

    return [...words].slice(0, MaxWords)
}

/** Reads every module once, so that a search needs no more reading. */
export function buildSearchIndex(registry: ModuleRegistry): SearchRecord[] {
    return registry.list().map(({ id, path }) => {
        const words = wordsOf(registry.exportsOf(id))
        return {
            id,
            path,
            words,
            text: `\n${[path ?? '', ...words].join('\n').toLowerCase()}\n`,
        }
    })
}

const matchesFilter = (filter: ModuleFilter, state: ModuleState) =>
    filter === 'all' ||
    (filter === 'loaded'
        ? state === 'loaded'
        : filter === 'failed'
          ? state === 'failed'
          : state === 'waiting' || state === 'loading')

/** How well a module matches, lower first: its ID, a whole word, its path, part of a word. */
function rank(record: SearchRecord, needle: string, isId: boolean) {
    if (isId) return record.id === Number(needle) ? 0 : -1
    if (!record.text.includes(needle)) return -1

    if (
        record.text.includes(`\n${needle}\n`) &&
        record.path?.toLowerCase() !== needle
    )
        return 1
    if (record.path?.toLowerCase().includes(needle)) return 2
    return 3
}

function findWord(record: SearchRecord, needle: string) {
    return (
        record.words.find(word => word.toLowerCase() === needle) ??
        record.words.find(word => word.toLowerCase().includes(needle))
    )
}

/**
 * Finds modules by ID, by part of their path, or by a name in their exports, in any case. Counts every
 * filter for the same text.
 */
export function searchModules(
    records: readonly SearchRecord[],
    query: string,
    filter: ModuleFilter,
    stateOf: (id: number) => ModuleState,
): SearchResult {
    const needle = query.trim().toLowerCase()
    const isId = /^\d+$/.test(needle)
    const counts: Record<ModuleFilter, number> = {
        all: 0,
        loaded: 0,
        waiting: 0,
        failed: 0,
    }
    const found: { record: SearchRecord; state: ModuleState; rank: number }[] =
        []

    for (const record of records) {
        const level = needle ? rank(record, needle, isId) : 3
        if (level < 0) continue

        const state = stateOf(record.id)
        for (const name of ModuleFilters)
            if (matchesFilter(name, state)) counts[name]++
        if (matchesFilter(filter, state))
            found.push({ record, state, rank: level })
    }

    // Stable, so modules of one rank keep the order of the index
    found.sort((a, b) => a.rank - b.rank)

    return {
        hits: found.slice(0, MaxHits).map(({ record, state, rank }) => ({
            id: record.id,
            path: record.path,
            state,
            ...(needle && !isId && rank !== 2
                ? { matched: findWord(record, needle) }
                : {}),
        })),
        total: found.length,
        counts,
    }
}
