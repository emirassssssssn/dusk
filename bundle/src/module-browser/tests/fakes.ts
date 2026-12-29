import type { ModuleRecord, ModuleSources } from '../registry'

export const Flags = { Initialized: 1, HasError: 2, Initializing: 8 }

export interface FakeModule {
    id: number
    exports?: unknown
    state?: 'loaded' | 'loading' | 'failed' | 'waiting'
    path?: string
    imports?: unknown[]
    error?: unknown
}

/** A module table like Metro's, from a list of modules. */
export function fakeSources(list: FakeModule[], skipped: number[] = []) {
    const modules = new Map<number, ModuleRecord>()
    const dependencies = new Map<number, unknown[]>()
    const paths = new Map<string, number>()
    const loaded = new Set<number>()

    for (const {
        id,
        exports,
        state = 'loaded',
        path,
        imports,
        error,
    } of list) {
        const flags =
            state === 'loaded'
                ? Flags.Initialized
                : state === 'failed'
                  ? Flags.HasError
                  : state === 'loading'
                    ? Flags.Initializing
                    : 0
        modules.set(id, {
            flags,
            ...(state === 'loaded' && { module: { exports } }),
            ...(state === 'failed' && { module: { exports: {} }, error }),
        })
        dependencies.set(id, imports ?? [])
        if (path) paths.set(path, id)
        if (state === 'loaded' && !skipped.includes(id)) loaded.add(id)
    }

    const sources: ModuleSources = {
        modules,
        dependencies,
        paths,
        loaded,
        getSkipped: () => skipped,
        flags: Flags,
    }
    return { sources, modules, dependencies, paths, loaded }
}
