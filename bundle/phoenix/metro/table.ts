/**
 * The modules that stand in for Discord's.
 *
 * Duskcord finds what it needs from Discord by searching Discord's Metro modules: by what a module exports, by its
 * name, and by the numbers of the modules it depends on. Phoenix has no such modules, so Duskcord defines its own
 * here, with the same shape, through the bundle's own Metro runtime. The searches of the bundle then work unchanged.
 */

export type Dependencies = Array<number | null>

export interface ModuleOptions {
    /** The numbers of the modules it depends on, as the searches of the bundle expect them. */
    deps?: (id: number) => Dependencies
    /**
     * Runs before the index module, like the modules that React Native's own start requires.
     * The bundle only finds such a module by its name or exports when it already ran.
     */
    early?: boolean
    /** The path of Discord's source file. Discord's modules report it when they finish, and the bundle finds some by it. */
    path?: string
    /**
     * Modules that run before this one, the way a module of Discord requires what it imports.
     * The bundle waits for some modules to run, and they have to run when Discord's would.
     */
    requires?: () => number[]
    /**
     * Runs after the app started, like the modules of Discord's screens, which load when a screen is first shown.
     * The bundle waits for some of these in its last stage, and a wait only hears of modules that run after it began.
     */
    late?: boolean
    /**
     * Searches of the bundle that this module answers, by the key of the search: 3 if the search wants the exports,
     * 2 if it wants the default export. The bundle then takes the module without looking at what surrounds it. That
     * is for searches that describe dozens of surrounding modules of Discord.
     */
    finds?: Record<string, 2 | 3>
}

export interface HostModule extends ModuleOptions {
    id: number
    name: string
    dependencies: Dependencies
    /** Makes the exports. It runs once, when the module is first required. */
    make: (() => unknown) | null
}

const modules: HostModule[] = []
const byName = new Map<string, HostModule>()

/** The index module of Metro has the number 0. */
let nextId = 1
/** Modules that only exist for their dependency list get numbers far away, so they never sit between two others. */
let nextShapeId = 1_000_000

/** Defines a module and returns its number. Numbers go up by one in the order of the calls. */
export function define(
    name: string,
    make: () => unknown,
    options: ModuleOptions = {},
): number {
    if (byName.has(name)) throw new Error(`Module ${name} is defined twice`)

    const id = nextId++
    const module: HostModule = {
        ...options,
        id,
        name,
        dependencies: options.deps?.(id) ?? [],
        make,
    }
    modules.push(module)
    byName.set(name, module)

    return id
}

/** Defines a module without exports that only has a dependency list, for searches that look one level deeper. */
export function shape(deps: (id: number) => Dependencies): number {
    const id = nextShapeId++
    const dependencies = deps(id)

    // A list can name the numbers after its own. The next shape must not take one of them.
    for (const dependency of dependencies)
        if (dependency !== null && dependency >= nextShapeId)
            nextShapeId = dependency + 1

    modules.push({ id, name: `shape ${id}`, dependencies, make: null })
    return id
}

/** A module without exports and without dependencies. Some searches ask for one at a certain place. */
export const Empty = shape(() => [])

/** Marks exports as those of an ES module, the way Babel does it for Discord's modules. */
export function esModule<T extends object>(exports: T): T {
    return Object.defineProperty(exports, '__esModule', { value: true })
}

/** Defines modules without exports right after the last one, for searches that count on the numbers that follow. */
export function fillers(count: number) {
    for (let i = 0; i < count; i++) {
        const id = nextId++
        modules.push({ id, name: `filler ${id}`, dependencies: [], make: null })
    }
}

/** What the bundle remembers about its searches: for each key, the module that answers it. */
export function knownFinds(): Record<string, Record<number, number>> {
    const finds: Record<string, Record<number, number>> = {}
    for (const module of modules)
        for (const key in module.finds)
            finds[key] = { [module.id]: module.finds[key]! }
    return finds
}

/** The number of a defined module. */
export function idOf(name: string): number {
    const module = byName.get(name)
    if (!module) throw new Error(`Module ${name} is not defined`)
    return module.id
}

export function allModules(): readonly HostModule[] {
    return modules
}

/** The number a module defined later gets, for modules that the bundle defines itself while it runs. */
export function takeId(): number {
    return nextId++
}
