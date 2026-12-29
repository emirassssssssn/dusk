import { hideSecrets, isSecretName } from '~/console/text'
import { isSecretField, TypedProps } from '~/inspector/details'

/**
 * Hides secrets in what React DevTools sends to the computer, before it leaves the phone.
 *
 * DevTools sends what the app's parts hold: their props, state and hooks. Each text in them goes through the
 * console's filter, and the value of a key with a name like `token` or `password` is hidden, whatever it holds. A
 * text field for a password or a code shows nothing of what was typed in it: not the props that hold it, nor any
 * value of its state and hooks. What is typed in such a field now is also hidden in the values of other parts, as
 * the part that keeps it, see `./typed`. Names of parts come as numbers in the updates of the tree (`operations`),
 * which are read, filtered and written again. A message that can't be read that way can't be checked, so it never
 * goes.
 */

/** What a hidden value shows. */
export const Hidden = '[hidden]'

/** Deepest value that is read. A deeper one can't be checked, so it is hidden. */
export const MaxDepth = 64

/** Shortest text typed in a password field that is also hidden inside longer texts, not only as a whole one. */
export const MinTypedInside = 4

/**
 * Requests of the window of DevTools that the backend answers in the console: logging a part, and keeping a value
 * as a global. The console goes to the computer without this filter, so these never reach the backend.
 */
export const ConsoleRequests: ReadonlySet<string> = new Set([
    'logElementToConsole',
    'storeAsGlobal',
])

/** A message that the filter can't read, so it can't tell what it holds. */
export class UncheckedMessageError extends Error {
    constructor(event: string) {
        super(`Couldn't check the message "${event}" of React DevTools`)
        this.name = 'UncheckedMessageError'
    }
}

type Path = (string | number)[]

/** Values that DevTools turned into JSON, with the paths of those that it shortened or couldn't send. */
interface Dehydrated {
    data: unknown
    cleaned: Path[]
    unserializable: Path[]
}

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

function isDehydrated(value: unknown): value is Dehydrated {
    if (!isObject(value)) return false
    const keys = Object.keys(value)
    return (
        keys.length === 3 &&
        'data' in value &&
        Array.isArray(value.cleaned) &&
        Array.isArray(value.unserializable)
    )
}

/** Texts of the filter by what came in, as the same names come in every update of the tree. */
const known = new Map<string, string>()
const MaxKnown = 20_000

function filterText(text: string) {
    let result = known.get(text)
    if (result === undefined) {
        result = hideSecrets(text)
        if (known.size >= MaxKnown) known.clear()
        known.set(text, result)
    }
    return result
}

/** Texts typed in password fields now. */
type Typed = ReadonlySet<string>

interface WalkState {
    /** Hides every text and number, as in the state of a password field. */
    hideAll: boolean
    /** Paths of the values that were hidden whole, from the nearest `data`. */
    hidden: Path[]
    typed?: Typed
}

const stateOf = (hideAll: boolean, typed?: Typed): WalkState => ({
    hideAll,
    hidden: [],
    typed,
})

function holdsTyped(text: string, typed: Typed) {
    for (const secret of typed)
        if (
            text === secret ||
            (secret.length >= MinTypedInside && text.includes(secret))
        )
            return true
    return false
}

/** A copy of a value that DevTools sends, with its secrets hidden. */
function walk(
    value: unknown,
    depth: number,
    path: Path,
    state: WalkState,
): unknown {
    if (typeof value === 'string')
        return state.hideAll ||
            (state.typed?.size && holdsTyped(value, state.typed))
            ? Hidden
            : filterText(value)
    if (typeof value === 'number') return state.hideAll ? Hidden : value
    if (typeof value !== 'object' || value === null) return value

    if (depth >= MaxDepth) {
        state.hidden.push(path)
        return Hidden
    }
    if (isDehydrated(value))
        return walkDehydrated(
            value,
            depth,
            state.hideAll,
            undefined,
            state.typed,
        )
    if (Array.isArray(value))
        return value.map((item, index) =>
            walk(item, depth + 1, [...path, index], state),
        )

    const copy: Record<string, unknown> = {}
    for (const key of Object.keys(value)) {
        const name = filterText(key)
        const item = (value as Record<string, unknown>)[key]
        if (
            isSecretName(key) &&
            item !== null &&
            item !== undefined &&
            typeof item !== 'boolean'
        ) {
            copy[name] = Hidden
            state.hidden.push([...path, name])
        } else copy[name] = walk(item, depth + 1, [...path, name], state)
    }
    return copy
}

const startsWith = (path: Path, start: Path) =>
    start.length <= path.length &&
    start.every((part, index) => path[index] === part)

/** Paths that still point to something, written as the keys that they walk through now are. */
function filterPaths(paths: unknown[], hidden: Path[]): Path[] {
    const kept: Path[] = []
    for (const path of paths) {
        if (!Array.isArray(path)) continue
        const written = path.map(part =>
            typeof part === 'string' ? filterText(part) : part,
        ) as Path
        if (!hidden.some(start => startsWith(written, start)))
            kept.push(written)
    }
    return kept
}

function walkDehydrated(
    value: Dehydrated,
    depth: number,
    hideAll: boolean,
    hideAt: (data: unknown, hidden: Path[]) => unknown = data => data,
    typed?: Typed,
) {
    const state = stateOf(hideAll, typed)
    const data = walk(hideAt(value.data, state.hidden), depth + 1, [], state)
    return {
        data,
        cleaned: filterPaths(value.cleaned, state.hidden),
        unserializable: filterPaths(value.unserializable, state.hidden),
    }
}

const isWhole = (value: unknown): value is number =>
    Number.isSafeInteger(value) && (value as number) >= 0

const isCodePoint = (value: unknown) =>
    Number.isInteger(value) &&
    (value as number) >= 0 &&
    (value as number) <= 0x10ffff

function decode(codes: number[]) {
    let text = ''
    // Not all at once, as a long name would pass more arguments than a call takes
    for (let start = 0; start < codes.length; start += 4096)
        text += String.fromCodePoint(...codes.slice(start, start + 4096))
    return text
}

/** The same as `utfEncodeString` of DevTools: one number for each code point. */
function encode(text: string) {
    const codes: number[] = []
    for (const char of text) codes.push(char.codePointAt(0)!)
    return codes
}

/**
 * Hides secrets in the texts of an update of the tree. It starts with the renderer, the root and the length of a
 * table of texts, in which each text is its length and its code points. The rest refers to texts by their place in
 * the table, which stays the same.
 */
export function filterOperations(operations: unknown): unknown[] {
    if (!Array.isArray(operations) || operations.length < 3)
        throw new UncheckedMessageError('operations')

    const size = operations[2]
    if (!isWhole(size) || 3 + size > operations.length)
        throw new UncheckedMessageError('operations')

    const end = 3 + size
    const table: number[] = []
    let isChanged = false
    for (let index = 3; index < end; ) {
        const length = operations[index]
        if (!isWhole(length) || index + 1 + length > end)
            throw new UncheckedMessageError('operations')

        const codes = operations.slice(index + 1, index + 1 + length)
        if (!codes.every(isCodePoint))
            throw new UncheckedMessageError('operations')

        const text = decode(codes)
        const shown = filterText(text)
        const written = shown === text ? codes : encode(shown)
        if (written !== codes) isChanged = true
        table.push(written.length)
        for (const code of written) table.push(code)
        index += 1 + length
    }

    if (!isChanged) return operations
    return [operations[0], operations[1], table.length].concat(
        table,
        operations.slice(end),
    )
}

/** The value of each hook in a list of hooks, and of the hooks inside them, hidden. */
function hideHookValues(
    hooks: unknown,
    hidden: Path[],
    path: Path = [],
): unknown {
    if (!Array.isArray(hooks)) return hooks
    return hooks.map((hook, index) => {
        if (!isObject(hook)) return hook
        const copy: Record<string, unknown> = { ...hook }
        if (
            'value' in copy &&
            copy.value !== undefined &&
            copy.value !== null
        ) {
            copy.value = Hidden
            hidden.push([...path, index, 'value'])
        }
        if ('subHooks' in copy)
            copy.subHooks = hideHookValues(copy.subHooks, hidden, [
                ...path,
                index,
                'subHooks',
            ])
        return copy
    })
}

/** Props of a password field with what was typed in it hidden. */
function hideTypedProps(props: unknown, hidden: Path[]): unknown {
    if (!isObject(props)) return props
    const copy: Record<string, unknown> = { ...props }
    for (const key of TypedProps)
        if (copy[key] !== undefined && copy[key] !== null) {
            copy[key] = Hidden
            hidden.push([key])
        }
    return copy
}

function holdsSecretField(props: unknown) {
    return isDehydrated(props) && isObject(props.data)
        ? isSecretField(props.data)
        : false
}

export interface DevToolsFilterOptions {
    /**
     * Texts typed in password fields now, read for each message that holds values of parts, see `./typed`. A message
     * isn't sent when they can't be read.
     */
    typedSecrets?: () => Typed
}

/**
 * Filters what React DevTools sends, for one run of it. Remembers the parts that are password fields, as their values
 * also come later, one at a time, when they are opened on the computer.
 */
export function createDevToolsFilter({
    typedSecrets,
}: DevToolsFilterOptions = {}) {
    const secretFields = new Set<unknown>()

    function readTyped(event: string): Typed | undefined {
        if (!typedSecrets) return
        try {
            return typedSecrets()
        } catch {
            throw new UncheckedMessageError(event)
        }
    }

    function filterInspected(payload: Record<string, unknown>, typed?: Typed) {
        const { type, id, value, path } = payload

        if (type === 'full-data' && isObject(value)) {
            const isSecret = holdsSecretField(value.props)
            if (isSecret) secretFields.add(id)
            else secretFields.delete(id)

            const copy = walk(
                {
                    ...value,
                    props: undefined,
                    state: undefined,
                    hooks: undefined,
                },
                1,
                [],
                stateOf(false, typed),
            ) as Record<string, unknown>
            for (const key of ['props', 'state', 'hooks'] as const) {
                const part = value[key]
                if (!isDehydrated(part)) {
                    copy[key] = walk(part, 1, [], stateOf(false, typed))
                    continue
                }
                copy[key] = !isSecret
                    ? walkDehydrated(part, 1, false, undefined, typed)
                    : key === 'props'
                      ? walkDehydrated(part, 1, false, hideTypedProps, typed)
                      : key === 'hooks'
                        ? walkDehydrated(part, 1, false, hideHookValues, typed)
                        : walkDehydrated(part, 1, true)
            }
            return { ...payload, value: copy }
        }

        if (
            type === 'hydrated-path' &&
            secretFields.has(id) &&
            Array.isArray(path) &&
            isTyped(path)
        )
            return {
                ...(walk(
                    { ...payload, value: undefined },
                    0,
                    [],
                    stateOf(false, typed),
                ) as object),
                value: isDehydrated(value)
                    ? walkDehydrated(value, 1, true)
                    : walk(value, 1, [], stateOf(true)),
            }

        return walk(payload, 0, [], stateOf(false, typed))
    }

    return {
        /** A copy of a message's payload with its secrets hidden. Throws for one that it can't check. */
        filter(event: string, payload: unknown): unknown {
            if (event === 'operations') return filterOperations(payload)
            // A screen comes as a part does, with what its parts wait for
            if (
                (event === 'inspectedElement' || event === 'inspectedScreen') &&
                isObject(payload)
            )
                return filterInspected(payload, readTyped(event))
            if (event === 'profilingData' && isObject(payload))
                return filterProfilingData(payload)
            if (event === 'saveToClipboard')
                return filterClipboard(payload, readTyped(event))
            return walk(payload, 0, [], stateOf(false))
        },
    }
}

/**
 * A value that the computer copies, such as one of a part's hooks. DevTools writes it as JSON, whose escapes would
 * hide a typed text from the search, so the JSON is read and written again.
 */
function filterClipboard(payload: unknown, typed?: Typed) {
    if (typeof payload !== 'string')
        return walk(payload, 0, [], stateOf(false, typed))

    let value: unknown
    try {
        value = JSON.parse(payload)
    } catch {
        // No JSON, such as `undefined` or the code of a function
        return walk(payload, 0, [], stateOf(false, typed))
    }
    return JSON.stringify(walk(value, 0, [], stateOf(false, typed)), null, 2)
}

/** Whether a path inside a password field can lead to what was typed in it. */
function isTyped(path: unknown[]) {
    const [first, second] = path
    if (first === 'state' || first === 'hooks') return true
    return (
        first === 'props' &&
        (second === undefined ||
            (typeof second === 'string' && TypedProps.has(second)))
    )
}

/** Data of the profiler, which holds updates of the tree for each root. */
function filterProfilingData(payload: Record<string, unknown>) {
    const { dataForRoots, ...rest } = payload
    const copy = walk(rest, 0, [], stateOf(false)) as Record<string, unknown>
    if (dataForRoots === undefined) return copy
    if (!Array.isArray(dataForRoots))
        throw new UncheckedMessageError('profilingData')

    copy.dataForRoots = dataForRoots.map(root => {
        if (!isObject(root)) throw new UncheckedMessageError('profilingData')
        const { operations, ...fields } = root
        const filtered = walk(fields, 1, [], stateOf(false)) as Record<
            string,
            unknown
        >
        if (operations !== undefined) {
            if (!Array.isArray(operations))
                throw new UncheckedMessageError('profilingData')
            filtered.operations = operations.map(filterOperations)
        }
        return filtered
    })
    return copy
}

export type DevToolsFilter = ReturnType<typeof createDevToolsFilter>
