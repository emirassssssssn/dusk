import { cleanText } from '~/console/text'
import { describeType } from '~/inspector/fiber'

/** Kinds of values that the module browser tells apart. */
export type ValueKind =
    | 'function'
    | 'class'
    | 'component'
    | 'memo'
    | 'forwardRef'
    | 'context'
    | 'lazy'
    | 'element'
    | 'store'
    | 'object'
    | 'array'
    | 'map'
    | 'set'
    | 'promise'
    | 'string'
    | 'number'
    | 'boolean'
    | 'bigint'
    | 'symbol'
    | 'null'
    | 'undefined'
    | 'getter'
    | 'proxy'
    | 'unreadable'

export interface ValueInfo {
    kind: ValueKind
    /** Short text for the value, in the way code writes it. */
    summary: string
    /** Whether the value has members to show, or is a getter that can be read. */
    canOpen: boolean
}

export interface Entry extends ValueInfo {
    key: string
    /** `key: summary`, through the filter that hides secrets. */
    line: string
}

export interface Members {
    entries: Entry[]
    /** Names of methods that instances get from their prototypes, such as those of a store. */
    methods: string[]
    /** Members left out past {@link MaxEntries}. */
    more: number
}

/** Most members shown of one value. */
export const MaxEntries = 500

/** Most method names shown of one value. */
export const MaxMethods = 300

/** Longest line of a member, past which it is cut. */
export const MaxLineLength = 300

/** Longest text shown of a string. */
const MaxStringLength = 160

/** Deepest prototype read for methods. */
const MaxPrototypes = 8

const Missing = Symbol('missing')
const Probe = Symbol('duskcord.probe')

/** Members every function has, which say nothing about it. */
const FunctionBuiltins = new Set([
    'length',
    'name',
    'prototype',
    'arguments',
    'caller',
])

const Unreadable: ValueInfo = {
    kind: 'unreadable',
    summary: '?',
    canOpen: false,
}

const NoMembers: Members = { entries: [], methods: [], more: 0 }

const isObjectLike = (value: unknown): value is object =>
    (typeof value === 'object' && value !== null) || typeof value === 'function'

/**
 * Reads a member that holds a value, without running a getter. Returns {@link Missing} for a getter, a
 * member that isn't there, and anything that throws.
 */
function readData(target: object, key: PropertyKey): unknown {
    try {
        const descriptor = Object.getOwnPropertyDescriptor(target, key)
        return descriptor && 'value' in descriptor ? descriptor.value : Missing
    } catch {
        return Missing
    }
}

const readString = (target: object, key: PropertyKey) => {
    const value = readData(target, key)
    return typeof value === 'string' && value ? value : undefined
}

/**
 * Whether an object answers for members it doesn't have, as a proxy does. Such an object is never read
 * further, as each read can run code. The same test as the finders use.
 */
export function isProxyLike(value: object): boolean {
    try {
        return (
            (value as Record<symbol, unknown>)[Probe] !== undefined ||
            Probe in value
        )
    } catch {
        return true
    }
}

function getPrototype(value: object): object | null {
    try {
        return Object.getPrototypeOf(value)
    } catch {
        return null
    }
}

/** Name of the class of an object, unless it is a plain object. */
export function getClassName(value: object): string | undefined {
    const prototype = getPrototype(value)
    if (!prototype || prototype === Object.prototype) return

    const maker = readData(prototype, 'constructor')
    if (typeof maker !== 'function') return

    return readString(maker, 'displayName') ?? readString(maker, 'name')
}

/** Name of a function, from `displayName` or its own name. */
export function getFunctionName(fn: object): string | undefined {
    return readString(fn, 'displayName') ?? readString(fn, 'name')
}

function ownNames(value: object): string[] {
    try {
        return Object.getOwnPropertyNames(value)
    } catch {
        return []
    }
}

function countKeys(value: object): number {
    try {
        return Object.keys(value).length
    } catch {
        return 0
    }
}

const quote = (text: string) =>
    JSON.stringify(
        text.length > MaxStringLength
            ? `${text.slice(0, MaxStringLength)}...`
            : text,
    )

function describeFunction(fn: object): ValueInfo {
    const name = getFunctionName(fn) ?? 'anonymous'
    const prototype = readData(fn, 'prototype')

    if (isObjectLike(prototype)) {
        let isComponent = false
        try {
            isComponent = 'isReactComponent' in prototype
        } catch {}
        if (isComponent)
            return {
                kind: 'component',
                summary: `class ${name}`,
                canOpen: true,
            }

        if (ownNames(prototype).some(key => key !== 'constructor'))
            return { kind: 'class', summary: `class ${name}`, canOpen: true }
    }

    const length = readData(fn, 'length')
    const members = ownNames(fn).filter(key => !FunctionBuiltins.has(key))

    return {
        kind: 'function',
        summary: `ƒ ${name}(${typeof length === 'number' ? length : ''})`,
        canOpen: members.length > 0,
    }
}

const ReactTypes: Record<symbol, ValueKind> = {
    [Symbol.for('react.memo')]: 'memo',
    [Symbol.for('react.forward_ref')]: 'forwardRef',
    [Symbol.for('react.context')]: 'context',
    [Symbol.for('react.provider')]: 'context',
    [Symbol.for('react.consumer')]: 'context',
    [Symbol.for('react.lazy')]: 'lazy',
    [Symbol.for('react.element')]: 'element',
    [Symbol.for('react.transitional.element')]: 'element',
}

function describeReact(value: object, kind: ValueKind): ValueInfo {
    switch (kind) {
        case 'memo':
            return {
                kind,
                summary: `memo(${describeType(readData(value, 'type')) ?? '?'})`,
                canOpen: true,
            }
        case 'forwardRef':
            return {
                kind,
                summary: `forwardRef(${describeType(readData(value, 'render')) ?? '?'})`,
                canOpen: true,
            }
        case 'context': {
            const name = readString(value, 'displayName')
            return {
                kind,
                summary: name ? `Context ${name}` : 'Context',
                canOpen: true,
            }
        }
        case 'element':
            return {
                kind,
                summary: `<${describeType(readData(value, 'type')) ?? 'Element'}>`,
                canOpen: true,
            }
        default:
            return { kind, summary: 'lazy', canOpen: true }
    }
}

/** The built-in getters, as `value.size` runs the getter of a subclass. They throw for an object that is no map or set. */
const readMapSize = Object.getOwnPropertyDescriptor(Map.prototype, 'size')!
    .get as (this: Map<unknown, unknown>) => number
const readSetSize = Object.getOwnPropertyDescriptor(Set.prototype, 'size')!
    .get as (this: Set<unknown>) => number

function describeObject(value: object): ValueInfo {
    if (isProxyLike(value))
        return { kind: 'proxy', summary: 'Proxy', canOpen: false }

    const type = readData(value, '$$typeof')
    if (typeof type === 'symbol' && ReactTypes[type])
        return describeReact(value, ReactTypes[type])

    if (Array.isArray(value)) {
        const { length } = value
        return {
            kind: 'array',
            summary: `Array(${length})`,
            canOpen: length > 0,
        }
    }
    if (value instanceof Map)
        return {
            kind: 'map',
            summary: `Map(${readMapSize.call(value)})`,
            canOpen: false,
        }
    if (value instanceof Set)
        return {
            kind: 'set',
            summary: `Set(${readSetSize.call(value)})`,
            canOpen: false,
        }
    if (value instanceof Promise)
        return { kind: 'promise', summary: 'Promise', canOpen: false }

    const className = getClassName(value)
    if (typeof readData(value, '_dispatchToken') === 'string')
        return { kind: 'store', summary: className ?? 'Store', canOpen: true }

    const keys = countKeys(value)
    return {
        kind: 'object',
        summary: `${className ?? 'Object'} {${keys}}`,
        canOpen: keys > 0 || readMethods(value).length > 0,
    }
}

/** Describes a value in a few words. Runs no getter and calls no function. */
export function describeValue(value: unknown): ValueInfo {
    try {
        switch (typeof value) {
            case 'string':
                return { kind: 'string', summary: quote(value), canOpen: false }
            case 'number':
            case 'boolean':
            case 'bigint':
                return {
                    kind: typeof value as ValueKind,
                    summary: String(value),
                    canOpen: false,
                }
            case 'undefined':
                return {
                    kind: 'undefined',
                    summary: 'undefined',
                    canOpen: false,
                }
            case 'symbol':
                return {
                    kind: 'symbol',
                    summary: value.toString(),
                    canOpen: false,
                }
            case 'function':
                return describeFunction(value)
        }

        if (value === null)
            return { kind: 'null', summary: 'null', canOpen: false }
        return describeObject(value as object)
    } catch {
        return Unreadable
    }
}

function describeMember(target: object, key: string): Entry {
    let info: ValueInfo = Unreadable

    try {
        const descriptor = Object.getOwnPropertyDescriptor(target, key)
        if (descriptor && 'value' in descriptor)
            info = describeValue(descriptor.value)
        else if (descriptor?.get)
            info = { kind: 'getter', summary: 'get', canOpen: true }
    } catch {}

    return {
        key,
        ...info,
        line: cleanText(`${key}: ${info.summary}`, MaxLineLength),
    }
}

/**
 * Names of the methods that a value gets from its prototypes, up to `Object.prototype`. For a class, the
 * methods of its instances. Getters on prototypes are left out, as reading them runs code.
 */
export function readMethods(value: object): string[] {
    const found = new Set<string>()
    let prototype =
        typeof value === 'function'
            ? readData(value, 'prototype')
            : getPrototype(value)

    for (
        let depth = 0;
        isObjectLike(prototype) &&
        prototype !== Object.prototype &&
        prototype !== Function.prototype &&
        depth < MaxPrototypes &&
        found.size < MaxMethods;
        depth++
    ) {
        for (const name of ownNames(prototype)) {
            if (name === 'constructor' || found.size >= MaxMethods) continue
            if (typeof readData(prototype, name) === 'function') found.add(name)
        }
        prototype = getPrototype(prototype)
    }

    return [...found].sort()
}

/**
 * The members of a value, in their order, and the methods of its prototypes. Runs no getter: a getter
 * shows as one, to read when the user asks.
 */
export function readMembers(value: unknown): Members {
    if (!isObjectLike(value)) return NoMembers
    if (typeof value === 'object' && isProxyLike(value)) return NoMembers

    const isFunction = typeof value === 'function'
    const isArray = Array.isArray(value)
    const names = ownNames(value).filter(key =>
        isFunction
            ? !FunctionBuiltins.has(key)
            : isArray
              ? key !== 'length'
              : key !== '__esModule',
    )
    const shown = names.slice(0, MaxEntries)

    return {
        entries: shown.map(key => describeMember(value, key)),
        methods: isArray ? [] : readMethods(value),
        more: names.length - shown.length,
    }
}

export type Resolved = { found: true; value: unknown } | { found: false }

/**
 * Goes down from a value along member names that the user chose. A getter on the way runs, as the user
 * asked to read it.
 */
export function resolveMember(root: unknown, at: readonly string[]): Resolved {
    let current = root

    for (const key of at) {
        if (!isObjectLike(current)) return { found: false }
        if (typeof current === 'object' && isProxyLike(current))
            return { found: false }

        try {
            const descriptor = Object.getOwnPropertyDescriptor(current, key)
            if (!descriptor) return { found: false }

            current =
                'value' in descriptor
                    ? descriptor.value
                    : descriptor.get
                      ? descriptor.get.call(current)
                      : undefined
        } catch {
            return { found: false }
        }
    }

    return { found: true, value: current }
}

/** Reads a member that holds a value, or `undefined`, without running a getter. */
export function readDataMember(target: unknown, key: string): unknown {
    if (!isObjectLike(target)) return
    const value = readData(target, key)
    return value === Missing ? undefined : value
}
