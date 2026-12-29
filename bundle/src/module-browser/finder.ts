import { isProxyLike, readMethods } from './values'

/** How a plugin can find a module: by its source path, or by names in its exports. */
export type Finder =
    | { kind: 'path'; path: string }
    | {
          kind: 'props'
          props: string[]
          /** What `lookupModule` gives: the exports, or their default export. */
          gives: 'exports' | 'default'
      }

export interface FinderSources {
    /** Loaded modules that the finders look through, in their order. */
    loaded: Iterable<number>
    exportsOf(id: number): unknown
}

/** Most names of one value tried for a finder. */
export const MaxCandidates = 32

/** Rarest names combined for a finder of two or three names. */
const MaxCombined = 16

const FunctionBuiltins = new Set([
    'length',
    'name',
    'prototype',
    'arguments',
    'caller',
])

/** Names that every object or function has, which find nothing. */
const Inherited = new Set([
    ...Object.getOwnPropertyNames(Object.prototype),
    ...Object.getOwnPropertyNames(Function.prototype),
    'default',
    '__esModule',
])

const isCandidate = (value: unknown): value is object =>
    (typeof value === 'function' ||
        (typeof value === 'object' && value !== null)) &&
    !(typeof value === 'object' && isProxyLike(value))

/** Whether `withProps(...props)` matches a value. The same test as the filter: names anywhere up its prototypes. */
export function hasAllProps(value: unknown, props: readonly string[]): boolean {
    if (!isCandidate(value)) return false
    try {
        for (const prop of props) if (!(prop in value)) return false
        return true
    } catch {
        return false
    }
}

/** Whether a value that is no proxy has a name, anywhere up its prototypes. */
function hasProp(value: object, name: string) {
    try {
        return name in value
    } catch {
        return false
    }
}

/**
 * What a finder tests of a module: its exports, and their default export. Reads the default export like
 * the finders do, which runs its getter if it has one.
 */
function valuesOf(exports: unknown): unknown[] {
    if (!isCandidate(exports)) return []
    if (typeof exports !== 'object') return [exports]

    try {
        if (!('default' in exports)) return [exports]
        return [exports, (exports as { default: unknown }).default]
    } catch {
        return [exports]
    }
}

function namesOf(value: object): string[] {
    let own: string[]
    try {
        own = Object.getOwnPropertyNames(value)
    } catch {
        return []
    }

    const names =
        typeof value === 'function'
            ? own.filter(name => !FunctionBuiltins.has(name))
            : [...own, ...readMethods(value)]
    return [...new Set(names)].filter(name => !Inherited.has(name))
}

/** Readable names first: no leading underscore, and not one or two letters. */
const isReadable = (name: string) => !name.startsWith('_') && name.length > 2

/** Each combination of `size` items of `list`, in the order of the list. */
function* combinations(
    list: readonly number[],
    size: number,
    start = 0,
): Generator<number[]> {
    if (size === 0) {
        yield []
        return
    }
    for (let index = start; index <= list.length - size; index++)
        for (const rest of combinations(list, size - 1, index + 1))
            yield [list[index]!, ...rest]
}

/**
 * Finds up to three names that only this module has among the modules loaded now, so that
 * `lookupModule(withProps(...))` finds it. Returns `undefined` when there are none, or when the finders
 * skip the module.
 */
export function suggestPropsFinder(
    id: number,
    sources: FinderSources,
): Finder | undefined {
    const order = [...sources.loaded]
    if (!order.includes(id)) return

    const own = valuesOf(sources.exportsOf(id))
    const others: object[] = []
    for (const other of order)
        if (other !== id)
            for (const value of valuesOf(sources.exportsOf(other)))
                if (isCandidate(value)) others.push(value)

    for (const target of own) {
        if (!isCandidate(target)) continue

        const candidates = namesOf(target).slice(0, MaxCandidates)
        if (!candidates.length) continue

        const counts = candidates.map(
            name => others.filter(value => hasProp(value, name)).length,
        )
        const ranked = candidates
            .map((_, index) => index)
            .sort(
                (a, b) =>
                    counts[a]! - counts[b]! ||
                    Number(isReadable(candidates[b]!)) -
                        Number(isReadable(candidates[a]!)) ||
                    candidates[a]!.length - candidates[b]!.length,
            )
            .slice(0, MaxCombined)

        // Which of the rarest names each other value has, one bit each
        const masks = others
            .map(value =>
                ranked.reduce(
                    (mask, index, bit) =>
                        hasProp(value, candidates[index]!)
                            ? mask | (1 << bit)
                            : mask,
                    0,
                ),
            )
            .filter(Boolean)

        for (let size = 1; size <= 3; size++)
            for (const bits of combinations(
                ranked.map((_, bit) => bit),
                size,
            )) {
                const mask = bits.reduce((all, bit) => all | (1 << bit), 0)
                if (masks.some(other => (other & mask) === mask)) continue

                const props = bits.map(bit => candidates[ranked[bit]!]!)
                return {
                    kind: 'props',
                    props,
                    // The finder tests the exports before their default export
                    gives: hasAllProps(own[0], props) ? 'exports' : 'default',
                }
            }
    }
}

const quoteCode = (text: string) =>
    /^[\w$./@ -]*$/.test(text) ? `'${text}'` : JSON.stringify(text)

const isIdentifier = (key: string) => /^[A-Za-z_$][\w$]*$/.test(key)

/** Code that reads a member of the exports, such as `exports.default.Colors`. */
export const formatMemberCode = (at: readonly string[]) =>
    `exports${at
        .map(key =>
            isIdentifier(key)
                ? `.${key}`
                : /^\d+$/.test(key)
                  ? `[${key}]`
                  : `[${quoteCode(key)}]`,
        )
        .join('')}`

/** Code for a plugin that finds the module, with its imports. */
export function formatFinderCode(finder: Finder): string {
    if (finder.kind === 'path')
        return [
            "import { lookupModuleWithImportedPath } from '@duskcord/discord/utils/modules/finders'",
            '',
            '// Only after Discord loaded the module. getModuleWithImportedPath waits for it.',
            `const [exports] = lookupModuleWithImportedPath(${quoteCode(finder.path)})`,
        ].join('\n')

    return [
        "import { lookupModule } from '@duskcord/modules/finders'",
        "import { withProps } from '@duskcord/modules/finders/filters'",
        '',
        finder.gives === 'default'
            ? '// Gives the default export of the module'
            : '// Gives the exports of the module',
        `const [found] = lookupModule(withProps(${finder.props.map(quoteCode).join(', ')}))`,
    ].join('\n')
}
