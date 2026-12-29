/**
 * Reads React's fibers, the objects React keeps for each part of the screen.
 *
 * Uses only fields that React 18 and 19 both have. Checked in Discord 360.9, which has React 19.2 with React
 * Native's new architecture. Nothing here changes a fiber, and nothing throws: a fiber of an unknown shape
 * gives no name.
 */

export interface Fiber {
    tag: number
    type: unknown
    elementType: unknown
    memoizedProps: unknown
    memoizedState: unknown
    stateNode: unknown
    return: Fiber | null
    child: Fiber | null
    sibling: Fiber | null
    alternate: Fiber | null
}

/** React's numbers for kinds of fibers */
export const FiberTag = {
    Function: 0,
    Class: 1,
    HostRoot: 3,
    HostPortal: 4,
    Host: 5,
    HostText: 6,
    Fragment: 7,
    Mode: 8,
    ContextConsumer: 9,
    ContextProvider: 10,
    ForwardRef: 11,
    Profiler: 12,
    Suspense: 13,
    Memo: 14,
    SimpleMemo: 15,
    Lazy: 16,
    IncompleteClass: 17,
    SuspenseList: 19,
    Offscreen: 22,
    IncompleteFunction: 28,
    ViewTransition: 30,
    Activity: 31,
} as const

export type FiberKind =
    | 'host'
    | 'function'
    | 'class'
    | 'forwardRef'
    | 'memo'
    | 'context'
    | 'other'

/** Steps of a walk through the tree before it gives up, against a broken tree. */
const MaxSteps = 10_000

/** Shorter names of React Native's own parts */
export const HostNames: Readonly<Record<string, string>> = {
    RCTView: 'View',
    RCTText: 'Text',
    RCTVirtualText: 'Text',
    RCTImageView: 'Image',
    RCTScrollView: 'ScrollView',
    AndroidHorizontalScrollView: 'ScrollView',
    RCTScrollContentView: 'ScrollContentView',
    AndroidHorizontalScrollContentView: 'ScrollContentView',
    AndroidTextInput: 'TextInput',
    RCTSinglelineTextInputView: 'TextInput',
    RCTMultilineTextInputView: 'TextInput',
    AndroidSwitch: 'Switch',
    RCTSwitch: 'Switch',
    RCTModalHostView: 'Modal',
    AndroidProgressBar: 'ActivityIndicator',
    RCTActivityIndicatorView: 'ActivityIndicator',
    RCTSafeAreaView: 'SafeAreaView',
}

export function isFiber(value: unknown): value is Fiber {
    if (typeof value !== 'object' || value === null) return false

    try {
        const fiber = value as Partial<Fiber>
        return (
            typeof fiber.tag === 'number' &&
            'return' in fiber &&
            'child' in fiber
        )
    } catch {
        return false
    }
}

/** Fiber of a host part from its ref, where React Native keeps it on the instance. */
export function getInstanceFiber(instance: unknown): Fiber | null {
    try {
        const handle = (
            instance as { __internalInstanceHandle?: unknown } | null
        )?.__internalInstanceHandle
        return isFiber(handle) ? handle : null
    } catch {
        return null
    }
}

/**
 * Returns the copy of a fiber that is on screen now. React keeps two copies of each fiber, and the one that a
 * handle points to can be a render behind. Gives the fiber back as it is when the tree doesn't tell.
 *
 * The same walk as React's own `findCurrentFiberUsingSlowPath`, with no errors.
 */
export function findCurrentFiber(fiber: Fiber): Fiber {
    try {
        return findCurrent(fiber) ?? fiber
    } catch {
        return fiber
    }
}

function findCurrent(fiber: Fiber): Fiber | null {
    const alternate = fiber.alternate
    if (!alternate) return fiber

    let a: Fiber = fiber
    let b: Fiber = alternate

    for (let steps = 0; steps < MaxSteps; steps++) {
        const parentA: Fiber | null = a.return
        if (!parentA) break

        const parentB = parentA.alternate
        if (!parentB) {
            // A hidden Suspense puts a fiber without a copy between itself and its children
            const next = parentA.return
            if (!next) break

            a = b = next
            continue
        }

        // Both copies of the parent share their children after React skipped work on them
        if (parentA.child === parentB.child) {
            for (let child = parentA.child; child; child = child.sibling) {
                if (child === a) return fiber
                if (child === b) return alternate
            }
            return null
        }

        if (a.return !== b.return) {
            a = parentA
            b = parentB
        } else {
            const moved =
                moveUp(parentA, parentB, a, b) ?? moveUp(parentB, parentA, a, b)
            if (!moved) return null

            a = moved[0]
            b = moved[1]
        }

        if (a.alternate !== b) return null
    }

    if (a.tag !== FiberTag.HostRoot) return null

    const root = a.stateNode as { current?: unknown } | null
    return root?.current === a ? fiber : alternate
}

/** Finds which of two copies is a child of `parent`, and returns the parents in the same order. */
function moveUp(
    parent: Fiber,
    other: Fiber,
    a: Fiber,
    b: Fiber,
): [Fiber, Fiber] | null {
    for (let child = parent.child; child; child = child.sibling) {
        if (child === a) return [parent, other]
        if (child === b) return [other, parent]
    }
    return null
}

function ownName(type: unknown): string | undefined {
    if (typeof type !== 'function' && (typeof type !== 'object' || !type))
        return

    try {
        const { displayName, name } = type as {
            displayName?: unknown
            name?: unknown
        }
        if (typeof displayName === 'string' && displayName) return displayName
        if (typeof type === 'function' && typeof name === 'string' && name)
            return name
    } catch {}
}

/**
 * Name of a type of element: a host part, a function, a class, or what `forwardRef` and `memo` wrap.
 * Returns `undefined` for a type without a name.
 */
export function describeType(type: unknown, depth = 0): string | undefined {
    if (typeof type === 'string') return HostNames[type] ?? type

    const own = ownName(type)
    if (own || depth > 4 || typeof type !== 'object' || !type) return own

    try {
        const { render, type: inner } = type as {
            render?: unknown
            type?: unknown
        }
        return describeType(render ?? inner, depth + 1)
    } catch {}
}

function contextName(type: unknown) {
    try {
        // React 18 keeps the context on its provider, React 19 uses the context itself
        const context =
            (type as { _context?: unknown } | null)?._context ?? type
        return ownName(context) ?? 'Context'
    } catch {
        return 'Context'
    }
}

const FixedNames: Readonly<Partial<Record<number, string>>> = {
    [FiberTag.HostPortal]: 'Portal',
    [FiberTag.Profiler]: 'Profiler',
    [FiberTag.Suspense]: 'Suspense',
    [FiberTag.Lazy]: 'Lazy',
    [FiberTag.SuspenseList]: 'SuspenseList',
    [FiberTag.ViewTransition]: 'ViewTransition',
    [FiberTag.Activity]: 'Activity',
}

/** Name of a component's fiber, or `undefined` for one without a name. `memo` of a function keeps its own name. */
export function getComponentName(fiber: Fiber): string | undefined {
    try {
        if (fiber.tag === FiberTag.SimpleMemo)
            return ownName(fiber.elementType) ?? describeType(fiber.type)
        return describeType(fiber.type)
    } catch {}
}

/**
 * Name of a fiber as the inspector shows it, or `null` for a fiber that only React needs, such as a fragment.
 */
export function getFiberName(fiber: Fiber): string | null {
    try {
        switch (fiber.tag) {
            case FiberTag.Host:
                return describeType(fiber.type) ?? 'Host'
            case FiberTag.Function:
            case FiberTag.Class:
            case FiberTag.ForwardRef:
            case FiberTag.Memo:
            case FiberTag.SimpleMemo:
            case FiberTag.IncompleteClass:
            case FiberTag.IncompleteFunction:
                return getComponentName(fiber) ?? 'Anonymous'
            case FiberTag.ContextProvider:
                return `${contextName(fiber.type)}.Provider`
            case FiberTag.ContextConsumer:
                return `${contextName(fiber.type)}.Consumer`
            default:
                return FixedNames[fiber.tag] ?? null
        }
    } catch {
        return null
    }
}

export function getFiberKind(fiber: Fiber): FiberKind {
    switch (fiber.tag) {
        case FiberTag.Host:
            return 'host'
        case FiberTag.Function:
        case FiberTag.IncompleteFunction:
            return 'function'
        case FiberTag.Class:
        case FiberTag.IncompleteClass:
            return 'class'
        case FiberTag.ForwardRef:
            return 'forwardRef'
        case FiberTag.Memo:
        case FiberTag.SimpleMemo:
            return 'memo'
        case FiberTag.ContextConsumer:
        case FiberTag.ContextProvider:
            return 'context'
        default:
            return 'other'
    }
}

/** The named fibers from the root down to a fiber, with the fiber last when it has a name. */
export function getPath(fiber: Fiber): Fiber[] {
    const path: Fiber[] = []
    let node: Fiber | null = fiber

    for (let steps = 0; node && steps < MaxSteps; steps++) {
        if (getFiberName(node) !== null) path.push(node)
        node = node.return
    }

    return path.reverse()
}

/**
 * The host parts nearest to a fiber, the fiber itself if it is one, in the order they draw. Parts that React
 * keeps hidden, such as the children of a waiting Suspense, are left out.
 *
 * Children of the copy that is on screen are on screen too, so pass a fiber from {@link findCurrentFiber}.
 */
export function getHostFibers(fiber: Fiber, limit = 64): Fiber[] {
    const found: Fiber[] = []
    const stack: Fiber[] = [fiber]

    for (let steps = 0; stack.length && steps < MaxSteps; steps++) {
        const node = stack.pop()!

        if (node.tag === FiberTag.Host) {
            found.push(node)
            if (found.length >= limit) break
            continue
        }
        if (node.tag === FiberTag.Offscreen && node.memoizedState != null)
            continue

        const children: Fiber[] = []
        for (let child = node.child; child; child = child.sibling)
            children.push(child)
        for (let index = children.length - 1; index >= 0; index--)
            stack.push(children[index]!)
    }

    return found
}

/**
 * The fibers of the app in its root, found from a part that Duskcord draws over it: every fiber before the
 * part that holds Duskcord's layers.
 */
export function findAppFibers(
    inside: Fiber,
    isLayers: (fiber: Fiber) => boolean,
): Fiber[] {
    let layers: Fiber | null = inside
    for (let steps = 0; layers && !isLayers(layers); steps++) {
        if (steps >= MaxSteps) return []
        layers = layers.return
    }
    if (!layers?.return) return []

    const parent = findCurrentFiber(layers.return)
    const app: Fiber[] = []
    for (
        let child = parent.child;
        child && !isLayers(child) && app.length < MaxSteps;
        child = child.sibling
    )
        app.push(child)

    return app
}

/** Props as React Native last gave them to a host part, or as React keeps them for other fibers. */
export function getProps(fiber: Fiber): unknown {
    try {
        if (fiber.tag === FiberTag.Host) {
            const props = (
                fiber.stateNode as {
                    canonical?: { currentProps?: unknown }
                } | null
            )?.canonical?.currentProps
            if (props && typeof props === 'object') return props
        }
        return fiber.memoizedProps
    } catch {
        return undefined
    }
}

/** The node of a host part in React Native's tree, which its measuring calls take. */
export function getShadowNode(fiber: Fiber): unknown {
    try {
        return (fiber.stateNode as { node?: unknown } | null)?.node
    } catch {
        return undefined
    }
}

/** The number of a host part's native view. */
export function getNativeTag(fiber: Fiber): number | undefined {
    try {
        const tag = (
            fiber.stateNode as { canonical?: { nativeTag?: unknown } } | null
        )?.canonical?.nativeTag
        return typeof tag === 'number' ? tag : undefined
    } catch {
        return undefined
    }
}
