import { isProxyLike, readDataMember } from './values'

/**
 * State of a module:
 * - `loaded`: its code ran, and its exports can be read.
 * - `loading`: its code runs now.
 * - `failed`: its code threw.
 * - `waiting`: defined, but nothing needed it yet.
 */
export type ModuleState = 'loaded' | 'loading' | 'failed' | 'waiting'

export interface ModuleRecord {
    flags: number
    module?: { exports: unknown }
    error?: unknown
}

/** What the browser reads of Metro's module table. Nothing here loads a module. */
export interface ModuleSources {
    modules: ReadonlyMap<number, ModuleRecord>
    dependencies: ReadonlyMap<number, readonly unknown[]>
    /** Source paths that Discord's own modules report when they finish loading. */
    paths: ReadonlyMap<string, number>
    /** Loaded modules that the finders look through, in the order they loaded. */
    loaded: Iterable<number>
    /** Modules that the finders skip. */
    getSkipped(): readonly number[]
    flags: { Initialized: number; Initializing: number; HasError: number }
}

export interface ModuleInfo {
    id: number
    path: string | undefined
    state: ModuleState
}

/** Where a value is exported: the module, and the member that holds it. */
export interface ModuleOwner {
    id: number
    path: string | undefined
    /** Member of the exports, such as `default` or `default.Button`. Empty for the exports themselves. */
    key: string
}

export type ModuleCounts = Record<ModuleState | 'all', number>

/** Most dependents listed of one module, as some modules are used by thousands. */
export const MaxDependents = 400

/** Reads Metro's module table for the browser, with indexes that follow the table as it grows. */
export function createModuleRegistry(sources: ModuleSources) {
    let pathsById = new Map<number, string>()
    let pathsSize = -1
    let dependents = new Map<number, number[]>()
    let dependenciesSize = -1
    const owners = new WeakMap<object, ModuleOwner>()

    function pathOf(id: number): string | undefined {
        if (sources.paths.size !== pathsSize) {
            pathsById = new Map()
            for (const [path, moduleId] of sources.paths)
                pathsById.set(moduleId, path)
            pathsSize = sources.paths.size
        }
        return pathsById.get(id)
    }

    function stateOf(id: number): ModuleState {
        const flags = sources.modules.get(id)?.flags ?? 0
        const { Initialized, Initializing, HasError } = sources.flags

        if (flags & HasError) return 'failed'
        if (flags & Initialized) return 'loaded'
        if (flags & Initializing) return 'loading'
        return 'waiting'
    }

    function info(id: number): ModuleInfo | undefined {
        if (!sources.modules.has(id)) return
        return { id, path: pathOf(id), state: stateOf(id) }
    }

    /** Every module, Discord's own files by path first, then the rest by ID. */
    function list(): ModuleInfo[] {
        const all: ModuleInfo[] = []
        for (const id of sources.modules.keys())
            all.push({ id, path: pathOf(id), state: stateOf(id) })

        return all.sort((a, b) =>
            a.path !== undefined && b.path !== undefined
                ? a.path < b.path
                    ? -1
                    : a.path > b.path
                      ? 1
                      : a.id - b.id
                : a.path !== undefined
                  ? -1
                  : b.path !== undefined
                    ? 1
                    : a.id - b.id,
        )
    }

    function counts(): ModuleCounts {
        const found: ModuleCounts = {
            all: 0,
            loaded: 0,
            loading: 0,
            failed: 0,
            waiting: 0,
        }
        for (const id of sources.modules.keys()) {
            found.all++
            found[stateOf(id)]++
        }
        return found
    }

    /** Modules that a module imports, in its order, each once. */
    function dependenciesOf(id: number): number[] {
        const map = sources.dependencies.get(id)
        if (!map) return []

        const found = new Set<number>()
        for (const item of map)
            if (typeof item === 'number' && item !== id) found.add(item)
        return [...found]
    }

    /** Modules that import a module. */
    function dependentsOf(id: number): number[] {
        if (sources.dependencies.size !== dependenciesSize) {
            dependents = new Map()
            for (const [from] of sources.dependencies)
                for (const to of dependenciesOf(from)) {
                    const list = dependents.get(to)
                    if (list) list.push(from)
                    else dependents.set(to, [from])
                }
            dependenciesSize = sources.dependencies.size
        }
        return dependents.get(id) ?? []
    }

    function exportsOf(id: number): unknown {
        if (stateOf(id) !== 'loaded') return
        return sources.modules.get(id)?.module?.exports
    }

    function errorOf(id: number): unknown {
        return sources.modules.get(id)?.error
    }

    const isSkipped = (id: number) => sources.getSkipped().includes(id)

    /** Loaded modules that the finders look through, in their order. */
    const loadedIds = () => sources.loaded

    /**
     * Finds the module that exports a value, such as a component on screen: as its exports, as one of their
     * members, or as a member of their default export. Reads no getter.
     */
    function findOwner(value: unknown): ModuleOwner | undefined {
        if (
            typeof value !== 'function' &&
            (typeof value !== 'object' || !value)
        )
            return
        const known = owners.get(value)
        if (known) return known

        for (const id of sources.loaded) {
            const key = findIn(exportsOf(id), value)
            if (key === undefined) continue

            const owner = { id, path: pathOf(id), key }
            owners.set(value, owner)
            return owner
        }
    }

    return {
        pathOf,
        stateOf,
        info,
        list,
        counts,
        dependenciesOf,
        dependentsOf,
        exportsOf,
        errorOf,
        isSkipped,
        loadedIds,
        findOwner,
    }
}

export type ModuleRegistry = ReturnType<typeof createModuleRegistry>

function keysOf(value: object): string[] {
    try {
        return Object.keys(value)
    } catch {
        return []
    }
}

const isSearchable = (value: unknown): value is object =>
    ((typeof value === 'object' && value !== null) ||
        typeof value === 'function') &&
    !(typeof value === 'object' && isProxyLike(value))

/** Path of `value` inside `exports`, as `''`, `key` or `default.key`, or `undefined`. */
function findIn(exports: unknown, value: object): string | undefined {
    if (exports === value) return ''
    if (!isSearchable(exports)) return

    for (const key of keysOf(exports))
        if (readDataMember(exports, key) === value) return key

    const fallback = readDataMember(exports, 'default')
    if (!isSearchable(fallback) || typeof fallback === 'function') return

    for (const key of keysOf(fallback))
        if (readDataMember(fallback, key) === value) return `default.${key}`
}
