import { cleanText, formatValue } from '~/console/text'
import {
    describeType,
    FiberTag,
    getFiberKind,
    getFiberName,
    getHostFibers,
    getNativeTag,
    getProps,
} from './fiber'
import type { Fiber, FiberKind } from './fiber'
import type { Frame } from './hit'

/** Longest line of a value, past which it is cut. */
export const MaxLineLength = 400

/** Most props shown of one part. */
export const MaxProps = 80

/** Most items of a list of children shown. */
const MaxChildren = 8

/** Props of a text field that hold what was typed in it. */
export const TypedProps: ReadonlySet<string> = new Set([
    'value',
    'defaultValue',
    'text',
    'children',
])

/** Whether a text field takes a password or a code, so that what was typed in it never shows. */
export function isSecretField(props: object): boolean {
    try {
        const { secureTextEntry, textContentType, autoComplete } =
            props as Record<string, unknown>
        return (
            secureTextEntry === true ||
            /password|oneTimeCode/i.test(String(textContentType ?? '')) ||
            /password|one-time-code|sms-otp/i.test(String(autoComplete ?? ''))
        )
    } catch {
        return true
    }
}

/** What the inspector shows of a part. Every line went through the filter that hides secrets. */
export interface ElementDetails {
    name: string
    kind: FiberKind
    /** Name of the native part, such as `RCTView`, for a host part. */
    hostType?: string
    nativeTag?: number
    /** Name of the host part inside that the style was read from, when the part has no style of its own. */
    styleFrom?: string
    style: string[]
    props: string[]
    frame: Frame | null
}

type ReactElement = { type: unknown }

const ElementTypes = new Set<unknown>([
    Symbol.for('react.element'),
    Symbol.for('react.transitional.element'),
])

function isElement(value: unknown): value is ReactElement {
    try {
        return (
            typeof value === 'object' &&
            value !== null &&
            ElementTypes.has((value as { $$typeof?: unknown }).$$typeof)
        )
    } catch {
        return false
    }
}

const describeElement = (element: ReactElement) =>
    `<${describeType(element.type) ?? 'Element'}>`

/** Value of a style key whose getter threw. */
export const GetterFailed = Symbol('getter failed')

/**
 * Merges a style, which can be a list of styles and holes, into one object. A key whose getter throws gets
 * `GetterFailed`, and the other keys of its object stay.
 */
export function flattenStyle(style: unknown): Record<string, unknown> {
    const flat: Record<string, unknown> = {}

    const add = (value: unknown, depth: number) => {
        if (depth > 32 || !value || typeof value !== 'object') return
        if (Array.isArray(value)) {
            for (const item of value) add(item, depth + 1)
            return
        }

        let keys: string[]
        try {
            keys = Object.keys(value)
        } catch {
            return
        }
        for (const key of keys)
            try {
                flat[key] = (value as Record<string, unknown>)[key]
            } catch {
                flat[key] = GetterFailed
            }
    }

    add(style, 0)
    return flat
}

/** Shows one value in a line: texts in quotes, elements by name, the rest as the console shows it. */
export function describeValue(value: unknown): string {
    if (typeof value === 'string')
        return JSON.stringify(
            value.length > MaxLineLength
                ? value.slice(0, MaxLineLength + 1)
                : value,
        )
    if (isElement(value)) return describeElement(value)

    return formatValue(value, { left: MaxLineLength * 2 })
}

function describeChildren(children: unknown): string {
    if (!Array.isArray(children)) return describeValue(children)

    const shown = children
        .filter(
            child => child !== null && child !== undefined && child !== false,
        )
        .slice(0, MaxChildren + 1)
        .map(describeValue)
    if (shown.length > MaxChildren) shown[MaxChildren] = '...'

    return `[${shown.join(', ')}]`
}

const line = (text: string) => cleanText(text, MaxLineLength)

/** Lines of a style, by name. */
export function describeStyle(style: unknown): string[] {
    const flat = flattenStyle(style)

    return Object.keys(flat)
        .sort()
        .map(key => {
            try {
                if (flat[key] !== GetterFailed)
                    return line(`${key}: ${describeValue(flat[key])}`)
            } catch {}
            return line(`${key}: [Getter failed]`)
        })
}

/** Lines of props, in their order. The style shows on its own, and the text of a password field never. */
export function describeProps(props: unknown): string[] {
    if (!props || typeof props !== 'object') return []

    let keys: string[]
    try {
        keys = Object.keys(props).filter(key => key !== 'style')
    } catch {
        return []
    }

    const isSecret = isSecretField(props)
    const lines = keys.slice(0, MaxProps).map(key => {
        if (isSecret && TypedProps.has(key)) return `${key}: [hidden]`
        try {
            const value = (props as Record<string, unknown>)[key]
            return line(
                `${key}: ${key === 'children' ? describeChildren(value) : describeValue(value)}`,
            )
        } catch {
            return line(`${key}: [Getter failed]`)
        }
    })
    if (keys.length > MaxProps) lines.push(`... ${keys.length - MaxProps}`)

    return lines
}

function styleOf(props: unknown): unknown {
    try {
        return (props as { style?: unknown } | null | undefined)?.style
    } catch {
        return undefined
    }
}

/** Reads what the inspector shows of a fiber. Pass the copy from `findCurrentFiber`. */
export function getDetails(fiber: Fiber, frame: Frame | null): ElementDetails {
    const kind = getFiberKind(fiber)
    const props = getProps(fiber)
    let style = styleOf(props)
    let styleFrom: string | undefined

    // A component without a style of its own shows the style of its first host part
    if (style === undefined && kind !== 'host') {
        const [host] = getHostFibers(fiber, 1)
        if (host && host !== fiber) {
            style = styleOf(getProps(host))
            styleFrom = getFiberName(host) ?? undefined
        }
    }

    return {
        name: getFiberName(fiber) ?? 'Anonymous',
        kind,
        hostType:
            fiber.tag === FiberTag.Host && typeof fiber.type === 'string'
                ? fiber.type
                : undefined,
        nativeTag: getNativeTag(fiber),
        styleFrom,
        style: describeStyle(style),
        props: describeProps(props),
        frame,
    }
}

const round = (value: number) => Math.round(value * 10) / 10

/** A frame as text, such as `x 12, y 88, width 320, height 48`. */
export function formatFrame(frame: Frame | null) {
    if (!frame) return 'not measured'

    return `x ${round(frame.x)}, y ${round(frame.y)}, width ${round(frame.width)}, height ${round(frame.height)}`
}

/** A size as text, such as `320 x 48`. */
export const formatSize = (frame: Frame) =>
    `${round(frame.width)} x ${round(frame.height)}`

/** Lines of the layout tab: where the part is, how big, and which native view draws it. */
export function describeLayout({
    frame,
    hostType,
    nativeTag,
}: ElementDetails): string[] {
    if (!frame) return []

    const lines = [
        `x: ${round(frame.x)}`,
        `y: ${round(frame.y)}`,
        `width: ${round(frame.width)}`,
        `height: ${round(frame.height)}`,
    ]
    if (hostType) lines.push(`native: ${hostType}`)
    if (nativeTag !== undefined) lines.push(`nativeTag: ${nativeTag}`)

    return lines
}

/** Names shown at the start of a long path, and at its end. */
const PathStart = 3
const PathEnd = 12

/**
 * The details as text to copy, for a bug report or a theme. In English, as code and reports are.
 *
 * @param path Names of the parts from the root down to this one.
 * @param module The module that exports the part, when it is known.
 */
export function formatDetails(
    details: ElementDetails,
    path: readonly string[],
    module?: string,
): string {
    const shownPath =
        path.length > PathStart + PathEnd
            ? [...path.slice(0, PathStart), '...', ...path.slice(-PathEnd)]
            : path
    const kind = details.hostType
        ? `${details.kind}, ${details.hostType}`
        : details.kind

    const lines = [
        `${details.name} (${kind})`,
        `Path: ${shownPath.join(' > ')}`,
        ...(module ? [`Module: ${module}`] : []),
        `Frame: ${formatFrame(details.frame)}`,
    ]
    if (details.nativeTag !== undefined)
        lines.push(`Native tag: ${details.nativeTag}`)

    lines.push(
        details.styleFrom ? `Style of ${details.styleFrom}:` : 'Style:',
        ...(details.style.length
            ? details.style.map(text => `  ${text}`)
            : ['  none']),
        'Props:',
        ...(details.props.length
            ? details.props.map(text => `  ${text}`)
            : ['  none']),
    )

    return lines.join('\n')
}
