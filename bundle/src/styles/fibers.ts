/**
 * Reads React's fibers as the tree that style rules match.
 *
 * Names are the ones the element inspector shows, so a name read there works in a rule. Uses the same fields as
 * the inspector, checked in Discord 360.9 with React 19.2. Nothing here changes a fiber, and nothing throws.
 */

import { FiberTag, getComponentName, HostNames } from '~/inspector/fiber'
import type { Fiber } from '~/inspector/fiber'
import type { ElementKind, StyleTree } from './match'

/** Keys that a path in a selector may not walk through */
const UnsafeKeys = new Set(['__proto__', 'prototype', 'constructor'])

const ComponentTags = new Set<number>([
    FiberTag.Function,
    FiberTag.Class,
    FiberTag.ForwardRef,
    FiberTag.Memo,
    FiberTag.SimpleMemo,
    FiberTag.IncompleteClass,
    FiberTag.IncompleteFunction,
])

/** Steps up the tree before a walk gives up, against a broken tree */
const MaxDepth = 4000

/** Names by element type, as reading them through getters costs more than a lookup */
const typeNames = new WeakMap<object, string | null>()
const hostNames = new Map<string, readonly string[]>()

/**
 * Where styles apply:
 * - `exclude`: never to this component and what it draws, such as Duskcord's own screens.
 * - `app`: only inside this component, the root of the app. Parts above it hold everything, so they keep their
 *   style and no rule can hide Duskcord's layers next to the app.
 */
export type StyleScope = 'exclude' | 'app'

const scopes = new WeakMap<object, StyleScope>()
let hasAppScope = false

/** Answers by fiber, as the components above a fiber never change while it lives */
let excludedFibers = new WeakMap<Fiber, boolean>()

const isTypeObject = (type: unknown): type is object =>
    (typeof type === 'object' && type !== null) || typeof type === 'function'

/** Sets where styles apply for a component. Has to run before the component draws. */
export function setStyleScope(type: unknown, scope: StyleScope) {
    if (!isTypeObject(type)) return

    scopes.set(type, scope)
    if (scope === 'app') hasAppScope = true
    excludedFibers = new WeakMap()
}

function componentName(fiber: Fiber): string | undefined {
    const key = fiber.elementType
    if (!isTypeObject(key)) return getComponentName(fiber)

    let name = typeNames.get(key)
    if (name === undefined) {
        name = getComponentName(fiber) ?? null
        typeNames.set(key, name)
    }
    return name ?? undefined
}

function namesOfHost(type: unknown): readonly string[] {
    if (typeof type !== 'string') return []

    let names = hostNames.get(type)
    if (!names) {
        const short = HostNames[type]
        names = short && short !== type ? [short, type] : [type]
        hostNames.set(type, names)
    }
    return names
}

function scopeOf(fiber: Fiber): StyleScope | undefined {
    try {
        const { type, elementType } = fiber
        return (
            (isTypeObject(elementType) ? scopes.get(elementType) : undefined) ??
            (isTypeObject(type) ? scopes.get(type) : undefined)
        )
    } catch {}
}

function parentOf(fiber: Fiber): Fiber | null {
    try {
        return fiber.return ?? null
    } catch {
        return null
    }
}

/** Whether styles leave a part alone, from the scopes of the components above it. */
export function isFiberExcluded(host: Fiber): boolean {
    const path: Fiber[] = []
    let answer: boolean | undefined

    for (let fiber: Fiber | null = host; fiber; fiber = parentOf(fiber)) {
        const known = excludedFibers.get(fiber)
        if (known !== undefined) {
            answer = known
            break
        }

        const scope = scopeOf(fiber)
        if (scope) {
            answer = scope === 'exclude'
            break
        }

        path.push(fiber)
        if (path.length > MaxDepth) return true
    }

    // Top of the tree reached: only parts inside the app's root take styles, once that root is known
    answer ??= hasAppScope

    for (const fiber of path) excludedFibers.set(fiber, answer)
    return answer
}

export const fiberTree: StyleTree<Fiber> = {
    parent: parentOf,

    kind(fiber): ElementKind {
        const { tag } = fiber
        if (tag === FiberTag.Host) return 'host'
        if (tag === FiberTag.HostRoot) return 'boundary'
        if (ComponentTags.has(tag))
            return componentName(fiber) ? 'component' : 'skip'
        return 'skip'
    },

    names(fiber) {
        if (fiber.tag === FiberTag.Host) return namesOfHost(fiber.type)

        const name = componentName(fiber)
        return name ? [name] : []
    },

    prop(fiber, path) {
        let value: unknown
        try {
            value = fiber.memoizedProps
        } catch {
            return
        }

        for (const key of path) {
            if (UnsafeKeys.has(key) || !isTypeObject(value)) return
            try {
                value = (value as Record<string, unknown>)[key]
            } catch {
                return
            }
        }
        return value
    },

    isExcluded: isFiberExcluded,
}
