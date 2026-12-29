import { hostLog, LogLevel } from '../host'
import { allModules } from './table'
import type { Dependencies, HostModule } from './table'

type Factory = (
    global: unknown,
    require: (id: number) => unknown,
    importDefault: unknown,
    importAll: unknown,
    module: { exports: unknown },
) => void

type Define = (factory: Factory, id: number, deps: Dependencies) => void

interface MetroGlobals {
    __registerSegment?: unknown
    __d?: Define
    __r?: (id: number) => unknown
}

const metro = globalThis as unknown as MetroGlobals

/** The module that Discord's modules report their source file to. */
let trackerId = -1

export function setImportTracker(id: number) {
    trackerId = id
}

/** Defines a module in the bundle's Metro runtime. */
export function defineInBundle(module: HostModule) {
    const { make, path, requires } = module

    // The bundle swaps `__d` at the first call, so it is read again each time
    metro.__d!(
        (_global, require, _importDefault, _importAll, target) => {
            if (requires) for (const id of requires()) require(id)
            if (make) target.exports = make()

            // Through the exports, as the bundle patches this function to learn the paths
            if (path)
                (
                    require(trackerId) as {
                        fileFinishedImporting(path: string): void
                    }
                ).fileFinishedImporting(path)
        },
        module.id,
        module.dependencies,
    )
}

/** Requires a module of the bundle's Metro runtime. */
export function requireFromBundle<T = unknown>(id: number): T {
    return metro.__r!(id) as T
}

/**
 * Starts the bundle on the modules of this folder, the way Discord's own bundle starts it:
 *
 * 1. Metro sets `__registerSegment`. The bundle waits for exactly that, then puts its own Metro runtime in place.
 * 2. Every module is defined. Nothing runs yet.
 * 3. The early modules run, like those of React Native's own start.
 * 4. The index module is required. The bundle runs its first stage right before, then the index module requires the
 *    others in order, and the bundle runs its second stage right after.
 *
 * The third stage starts when the app is run, see `runApplication` of the React Native module.
 */
export function bootBundle() {
    metro.__registerSegment = () => {}

    if (!metro.__d || !metro.__r)
        throw new Error('The Duskcord bundle did not set up its module runtime')

    const modules = allModules()
    const first = modules.filter(module => module.make && !module.late)

    metro.__d(
        (_global, require, _importDefault, _importAll, module) => {
            for (const { id, name } of first) requireSafely(require, id, name)
            module.exports = { phoenix: true }
        },
        0,
        first.map(module => module.id),
    )

    for (const module of modules) defineInBundle(module)

    // Every number in a dependency list has to be a module, as it is in Discord. The bundle reads the lists of these too.
    const defined = new Set(modules.map(module => module.id))
    for (const module of modules)
        for (const id of module.dependencies)
            if (id !== null && id !== 0 && !defined.has(id)) {
                defined.add(id)
                metro.__d!(() => {}, id, [])
            }

    for (const module of first) if (module.early) requireFromBundle(module.id)

    requireFromBundle(0)
}

function requireSafely(
    require: (id: number) => unknown,
    id: number,
    name: string,
) {
    try {
        require(id)
    } catch (error) {
        hostLog(
            LogLevel.Error,
            `Module ${name} failed: ${(error as Error)?.stack ?? error}`,
        )
    }
}

/** Runs the modules that Discord would load after its start, see `late` in the module table. */
export function runLateModules() {
    for (const module of allModules())
        if (module.make && module.late)
            requireSafely(requireFromBundle, module.id, module.name)
}
