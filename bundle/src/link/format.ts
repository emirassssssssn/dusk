import { getErrorStack } from '@duskcord/utils/error'
import { cleanText } from '~/console/text'
import {
    describeValue,
    getClassName,
    getFunctionName,
    isProxyLike,
    readMethods,
} from '~/module-browser/values'

/** Longest result that goes back to the computer, in characters. */
export const MaxResultChars = 64_000

/** Levels of objects in objects shown, like Node's console. */
const MaxDepth = 2
const MaxItems = 100
const MaxMethods = 60

/** Longest line before the members of an object go on lines of their own. */
const LineWidth = 72

const ReactKinds = new Set(['memo', 'forwardRef', 'context', 'lazy', 'element'])

interface Budget {
    left: number
}

const isIdentifier = (key: string) => /^[A-Za-z_$][\w$]*$/.test(key)

/** A member of an object, without running a getter. */
function describeMember(
    target: object,
    key: string | number,
    read: (value: unknown) => string,
) {
    let descriptor: PropertyDescriptor | undefined
    try {
        descriptor = Object.getOwnPropertyDescriptor(target, key)
    } catch {
        return '[Unreadable]'
    }
    if (!descriptor) return 'undefined'
    if ('value' in descriptor) return read(descriptor.value)
    if (descriptor.get && descriptor.set) return '[Getter/Setter]'
    return descriptor.get ? '[Getter]' : '[Setter]'
}

/** Puts members between brackets, on one line when they fit. */
function wrap(open: string, parts: string[], close: string) {
    if (!parts.length) return `${open}${close}`
    const line = `${open} ${parts.join(', ')} ${close}`
    if (line.length <= LineWidth && !line.includes('\n')) return line
    const body = parts.map(part => `  ${part.replace(/\n/g, '\n  ')}`)
    return `${open}\n${body.join(',\n')}\n${close}`
}

function formatFunction(fn: object) {
    const name = getFunctionName(fn) ?? 'anonymous'
    const { kind } = describeValue(fn)
    return kind === 'class' || kind === 'component'
        ? `[class ${name}]`
        : `[Function: ${name}]`
}

function format(
    value: unknown,
    depth: number,
    seen: Set<object>,
    budget: Budget,
): string {
    if (budget.left <= 0) return '...'
    const before = budget.left
    const text = formatAny(value, depth, seen, budget)
    // Once for the whole text, which holds what the children took
    budget.left = before - text.length
    return text
}

function formatAny(
    value: unknown,
    depth: number,
    seen: Set<object>,
    budget: Budget,
): string {
    switch (typeof value) {
        case 'string':
            return JSON.stringify(
                value.length > budget.left
                    ? `${value.slice(0, Math.max(budget.left, 0))}...`
                    : value,
            )
        case 'number':
            return Object.is(value, -0) ? '-0' : String(value)
        case 'boolean':
        case 'undefined':
            return String(value)
        case 'bigint':
            return `${value}n`
        case 'symbol':
            return value.toString()
        case 'function':
            return formatFunction(value)
    }
    if (value === null) return 'null'

    const object = value as object
    if (isProxyLike(object)) return 'Proxy {}'
    if (object instanceof Error)
        return depth
            ? `[${object.name}: ${object.message}]`
            : getErrorStack(object)
    if (object instanceof Date)
        return Number.isNaN(object.getTime())
            ? 'Invalid Date'
            : object.toISOString()
    if (object instanceof RegExp) return String(object)
    if (object instanceof Promise) return 'Promise {}'

    const info = describeValue(object)
    if (ReactKinds.has(info.kind)) return info.summary

    if (seen.has(object)) return '[Circular]'
    const className = getClassName(object)
    if (depth > MaxDepth)
        return Array.isArray(object) ? '[Array]' : `[${className ?? 'Object'}]`

    seen.add(object)
    try {
        const child = (item: unknown) => format(item, depth + 1, seen, budget)
        const parts: string[] = []
        const add = (count: number, each: (index: number) => string) => {
            for (let index = 0; index < Math.min(count, MaxItems); index++) {
                if (budget.left <= 0) {
                    parts.push('...')
                    return
                }
                parts.push(each(index))
            }
            if (count > MaxItems) parts.push(`... ${count - MaxItems} more`)
        }

        if (Array.isArray(object)) {
            add(object.length, index => describeMember(object, index, child))
            return wrap('[', parts, ']')
        }
        // Counted from the entries, as `size` can be a getter of a subclass
        if (object instanceof Map) {
            const entries = [...Map.prototype.entries.call(object)]
            add(entries.length, index => {
                const [key, item] = entries[index]!
                return `${child(key)} => ${child(item)}`
            })
            return wrap(`Map(${entries.length}) {`, parts, '}')
        }
        if (object instanceof Set) {
            const items = [...Set.prototype.values.call(object)]
            add(items.length, index => child(items[index]))
            return wrap(`Set(${items.length}) {`, parts, '}')
        }

        const keys = Object.keys(object)
        add(keys.length, index => {
            const key = keys[index]!
            const name = isIdentifier(key) ? key : JSON.stringify(key)
            return `${name}: ${describeMember(object, key, child)}`
        })
        return wrap(className ? `${className} {` : '{', parts, '}')
    } finally {
        seen.delete(object)
    }
}

/** Kinds of the language, whose methods everyone knows. */
const BuiltIns = [
    Date,
    RegExp,
    Promise,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Error,
    ArrayBuffer,
]

/** Methods of an object made from a class, such as those of a store, for a line under the value. */
function describeMethods(value: unknown) {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        return ''
    if (isProxyLike(value) || !getClassName(value)) return ''
    if (
        ArrayBuffer.isView(value) ||
        BuiltIns.some(kind => value instanceof kind)
    )
        return ''

    const methods = readMethods(value)
    if (!methods.length) return ''
    const more =
        methods.length > MaxMethods
            ? `, ... ${methods.length - MaxMethods} more`
            : ''
    return `\nMethods: ${methods.slice(0, MaxMethods).join(', ')}${more}`
}

/**
 * Turns the result of code from the computer into text, like a console does. Runs no getter: it shows as
 * `[Getter]`, so that showing a value never runs code of the app. Hides secrets, like every text of the
 * developer tools.
 */
export function formatResult(value: unknown): string {
    let text: string
    try {
        text =
            format(value, 0, new Set(), { left: MaxResultChars + 1024 }) +
            describeMethods(value)
    } catch {
        text = '[Value]'
    }
    return cleanText(text, MaxResultChars)
}

/** Turns an error of code from the computer into text, with its stack. */
export function formatError(error: unknown): string {
    if (error instanceof Error)
        return cleanText(getErrorStack(error), MaxResultChars)
    return `Uncaught ${formatResult(error)}`
}
