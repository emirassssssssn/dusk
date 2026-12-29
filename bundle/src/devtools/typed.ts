import { isSecretField, TypedProps } from '~/inspector/details'
import { FiberTag } from '~/inspector/fiber'
import type { Fiber } from '~/inspector/fiber'

/**
 * Texts typed in the password fields on screen, for the filter of React DevTools.
 *
 * DevTools shows the state of every part, and a part that draws a password field often keeps what was typed in it,
 * such as a page of the login. So the filter hides these texts wherever they come. They come from the props of a
 * field, and from the props and state of the components that draw it with the same props, such as React Native's
 * own text field, which keeps what was typed when nobody passes it a value. A field that keeps what was typed on
 * the native side only leaves no text here, and none in the state of a part either.
 */

/** Most fibers read, many more than Discord has on screen, so that a broken tree can't keep it going. */
export const MaxFibers = 300_000

/** Most parts read above one field, and most hooks read of one part. */
export const MaxOwners = 32
export const MaxHooks = 200

/** Most texts that one run of DevTools keeps. */
export const MaxRemembered = 100

/** Kinds of fibers that components make, each with props of its own. */
const ComponentTags: ReadonlySet<number> = new Set([
    FiberTag.Function,
    FiberTag.Class,
    FiberTag.ForwardRef,
    FiberTag.Memo,
    FiberTag.SimpleMemo,
])

const isSecretProps = (props: unknown): props is object =>
    !!props && typeof props === 'object' && isSecretField(props)

function collect(props: object, found: Set<string>) {
    for (const key of TypedProps) {
        const value = (props as Record<string, unknown>)[key]
        if (typeof value === 'string' && value) found.add(value)
    }
}

interface Hook {
    memoizedState?: unknown
    next?: Hook | null
}

/** Texts in the state of a part: its hooks, or the state of a class. */
function collectState(fiber: Fiber, found: Set<string>) {
    const state = fiber.memoizedState
    if (
        fiber.tag === FiberTag.Function ||
        fiber.tag === FiberTag.ForwardRef ||
        fiber.tag === FiberTag.SimpleMemo
    ) {
        let hook = state as Hook | null | undefined
        for (let count = 0; hook && count < MaxHooks; count++) {
            const value = hook.memoizedState
            if (typeof value === 'string' && value) found.add(value)
            hook = hook.next
        }
    } else if (
        fiber.tag === FiberTag.Class &&
        state &&
        typeof state === 'object'
    )
        for (const value of Object.values(state))
            if (typeof value === 'string' && value) found.add(value)
}

/**
 * What a password field holds: its own props, and the props and state of the components above it with the same
 * props, up to the first component without them. Other fibers between them are passed over, such as the provider
 * of a context that React Native's text field puts around the native field.
 */
function collectField(fiber: Fiber, found: Set<string>) {
    collect(fiber.memoizedProps as object, found)
    let owner = fiber.return
    for (let count = 0; owner && count < MaxOwners; count++) {
        if (ComponentTags.has(owner.tag)) {
            if (!isSecretProps(owner.memoizedProps)) break
            collect(owner.memoizedProps, found)
            collectState(owner, found)
        }
        owner = owner.return
    }
}

/** Reads the host parts of {@link roots}, React's roots on screen, for the texts in their password fields. */
export function findTypedSecrets(roots: Iterable<unknown>): Set<string> {
    const found = new Set<string>()
    let steps = 0

    for (const root of roots) {
        const start = (root as { current?: Fiber | null } | null)?.current
        if (!start) continue

        const stack: Fiber[] = [start]
        while (stack.length && steps++ < MaxFibers) {
            const fiber = stack.pop()!
            try {
                if (
                    fiber.tag === FiberTag.Host &&
                    isSecretProps(fiber.memoizedProps)
                )
                    collectField(fiber, found)
            } catch {}
            try {
                for (let child = fiber.child; child; child = child.sibling)
                    stack.push(child)
            } catch {}
        }
    }
    return found
}

/**
 * Keeps what {@link read} finds for one run of DevTools, also after its field went away, as the part that took a
 * text can still hold it, such as the next step of a login. Past {@link MaxRemembered}, the oldest texts that are
 * no longer on screen go. Those on screen always stay.
 */
export function createTypedMemory(read: () => Iterable<string>) {
    let texts = new Set<string>()
    return (): ReadonlySet<string> => {
        const now = new Set(read())
        const earlier = [...texts].filter(text => !now.has(text))
        const room = Math.max(0, MaxRemembered - now.size)
        texts = new Set([
            ...earlier.slice(Math.max(0, earlier.length - room)),
            ...now,
        ])
        return texts
    }
}
