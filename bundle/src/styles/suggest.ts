/**
 * Selectors for parts that the user picks with the element inspector, or from the names of Phoenix's views.
 */

import { FiberTag, getComponentName, HostNames } from '~/inspector/fiber'
import type { Fiber } from '~/inspector/fiber'

/** Names that a selector can hold as they are. Names such as `Connect(Foo)` can't be written. */
const PlainName = /^[A-Za-z_][\w-]*$/

/** Props that tell one part from others of its kind, best first */
const IdentifyingProps = ['testID', 'nativeID', 'accessibilityLabel'] as const

/** Longest prop value worth a selector. Longer ones are text of the app, such as a message. */
const MaxAttributeLength = 40

function nameOf(fiber: Fiber): string | undefined {
    let name: string | undefined
    if (fiber.tag === FiberTag.Host)
        name =
            typeof fiber.type === 'string'
                ? (HostNames[fiber.type] ?? fiber.type)
                : undefined
    else name = getComponentName(fiber)

    // `message` starts a message rule
    return name && name !== 'message' && PlainName.test(name) ? name : undefined
}

function attributeOf(fiber: Fiber): string {
    const props = fiber.memoizedProps
    if (typeof props !== 'object' || props === null) return ''

    for (const key of IdentifyingProps) {
        let value: unknown
        try {
            value = (props as Record<string, unknown>)[key]
        } catch {
            continue
        }
        if (
            typeof value === 'string' &&
            value.length &&
            value.length <= MaxAttributeLength &&
            !/["\\\n\r]/.test(value)
        )
            return `[${key}="${value}"]`
    }
    return ''
}

/**
 * Returns a selector for a part of the inspector's path, or `undefined` when nothing on the way up has a name a
 * selector can hold.
 *
 * A native part such as `View` alone takes every such part, so the nearest component above it narrows the
 * selector: `MessageContent View`.
 *
 * @param path Named fibers from the root down, as the inspector lists them.
 * @param index Place of the picked fiber in `path`.
 */
export function suggestSelector(
    path: readonly Fiber[],
    index: number,
): string | undefined {
    let at = Math.min(index, path.length - 1)
    while (at >= 0 && !nameOf(path[at]!)) at--
    if (at < 0) return

    const subject = path[at]!
    const name = nameOf(subject)!
    const selector = name + attributeOf(subject)
    if (subject.tag !== FiberTag.Host) return selector

    // A component that only wraps the part, such as `View` around the native view, would name the part again
    const own = new Set<unknown>([name, subject.type])
    for (let i = at - 1; i >= 0; i--) {
        const fiber = path[i]!
        if (fiber.tag === FiberTag.Host) continue
        const owner = nameOf(fiber)
        if (owner && !own.has(owner)) return `${owner} ${selector}`
    }
    return selector
}

/**
 * Returns a selector for the views of Phoenix with a name.
 *
 * The app puts `#` for a long number in a name, such as the ID of a message. So the selector takes every view whose
 * name is the same around the numbers: `[accessibilityId^="message.content:"]`.
 */
export function suggestNameSelector(name: string): string {
    const pieces = name.split('#')
    if (pieces.length === 1) return `[accessibilityId="${name}"]`

    const start = pieces[0]!
    const end = pieces.at(-1)!
    const selector =
        (start && `[accessibilityId^="${start}"]`) +
        (end && `[accessibilityId$="${end}"]`)
    // A number at both ends leaves the text between them
    return selector || `[accessibilityId*="${pieces.find(Boolean) ?? name}"]`
}

/**
 * Returns the sheet with a rule for a selector at its end, ready for properties.
 *
 * @param declarations What the rule does, without `{ }`. Empty when left out.
 * @param comment Text for the user above the rule.
 */
export function appendRule(
    sheet: string,
    selector: string,
    declarations = '',
    comment?: string,
): string {
    const rest = sheet.trimEnd()
    const note = comment ? `/* ${comment} */\n` : ''
    return `${rest ? `${rest}\n\n` : ''}${note}${selector} {\n    ${declarations}\n}\n`
}
