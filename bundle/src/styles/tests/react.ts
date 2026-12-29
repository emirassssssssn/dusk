/**
 * A small stand-in for React's renderer in persistent mode and for React Native's tree of nodes, for tests.
 *
 * Nodes are plain objects. A clone merges props as the native side does: a key that a payload doesn't hold keeps
 * its value, and `null` clears it.
 */

import { FiberTag } from '~/inspector/fiber'
import type { Fiber } from '~/inspector/fiber'
import type { FabricCalls, FabricInterceptor } from '../fabric'

export interface TestNode {
    family: number
    props: Record<string, unknown>
    children: TestNode[]
}

export const AllAttributes = {
    validAttributes: new Proxy({} as Record<string, unknown>, {
        has: () => true,
        get: () => true,
    }),
}

/** Payload of props as React Native makes it: style keys flat, functions and children left out. */
export function createPayload(
    props: Record<string, unknown>,
): Record<string, unknown> | null {
    const payload: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(props)) {
        if (key === 'children' || typeof value === 'function') continue
        if (key === 'style') {
            const styles = (
                Array.isArray(value) ? value.flat(Infinity) : [value]
            ) as unknown[]
            for (const style of styles)
                if (style && typeof style === 'object')
                    Object.assign(payload, style)
            continue
        }
        payload[key] = value
    }
    return Object.keys(payload).length ? payload : null
}

function merge(props: Record<string, unknown>, payload: unknown) {
    const next = { ...props }
    if (payload && typeof payload === 'object')
        for (const [key, value] of Object.entries(payload)) {
            if (value === null) delete next[key]
            else next[key] = value
        }
    return next
}

/** React Native's calls on plain objects, with each call counted and screens by root. */
export function createNative() {
    const screens = new Map<number, TestNode[]>()
    const log: string[] = []

    const calls: FabricCalls = {
        createNode: (tag, _name, _root, payload) => {
            log.push('createNode')
            return {
                family: tag as number,
                props: merge({}, payload),
                children: [],
            }
        },
        cloneNodeWithNewProps: (node, payload) => {
            log.push('cloneNodeWithNewProps')
            const old = node as TestNode
            return {
                family: old.family,
                props: merge(old.props, payload),
                children: [...old.children],
            }
        },
        cloneNodeWithNewChildren: node => {
            log.push('cloneNodeWithNewChildren')
            const old = node as TestNode
            return { family: old.family, props: { ...old.props }, children: [] }
        },
        cloneNodeWithNewChildrenAndProps: (node, payload) => {
            log.push('cloneNodeWithNewChildrenAndProps')
            const old = node as TestNode
            return {
                family: old.family,
                props: merge(old.props, payload),
                children: [],
            }
        },
        createChildSet: () => [],
        appendChild: (parent, child) => {
            ;(parent as TestNode).children.push(child as TestNode)
        },
        appendChildToSet: (set, child) => {
            ;(set as TestNode[]).push(child as TestNode)
        },
        completeRoot: (tag, set) => {
            log.push('completeRoot')
            screens.set(tag as number, set as TestNode[])
        },
    }

    return { calls, screens, log }
}

let nextTag = 2

export interface HostInstance {
    node: TestNode
    canonical: {
        currentProps: Record<string, unknown>
        viewConfig: typeof AllAttributes
    }
}

export type Element =
    | {
          kind: 'host'
          type: string
          props: Record<string, unknown>
          children: Element[]
      }
    | {
          kind: 'component'
          type: unknown
          props: Record<string, unknown>
          children: Element[]
      }
    | { kind: 'text'; text: string }
    | { kind: 'hidden'; children: Element[] }

export const h = (
    type: string,
    props: Record<string, unknown> = {},
    ...children: Element[]
): Element => ({ kind: 'host', type, props, children })

export const c = (
    type: unknown,
    props: Record<string, unknown> = {},
    ...children: Element[]
): Element => ({ kind: 'component', type, props, children })

export const text = (value: string): Element => ({ kind: 'text', text: value })

/** Children that a suspended boundary hides */
export const hidden = (...children: Element[]): Element => ({
    kind: 'hidden',
    children,
})

function makeFiber(tag: number, type: unknown, props: unknown): Fiber {
    return {
        tag,
        type,
        elementType: type,
        memoizedProps: props,
        memoizedState: null,
        stateNode: null,
        return: null,
        child: null,
        sibling: null,
        alternate: null,
    }
}

/**
 * Mounts elements into a root as React does: each host part is made after the parts inside it, then gets them
 * as children. Returns the fibers by `testID`.
 */
export function mount(
    element: Element,
    intercept: () => FabricInterceptor | null,
    native: ReturnType<typeof createNative>,
    rootTag = 1,
) {
    const byId = new Map<string, Fiber>()
    const rootFiber = makeFiber(FiberTag.HostRoot, null, {})
    const fiberRoot = {
        current: rootFiber,
        containerInfo: { containerTag: rootTag },
    }
    rootFiber.stateNode = fiberRoot

    const { calls } = native
    const createNode = (args: unknown[]) => {
        const interceptor = intercept()
        return (
            interceptor
                ? interceptor.createNode(calls, args)
                : calls.createNode(...args)
        ) as TestNode
    }

    function build(parent: Fiber, elements: Element[]) {
        let previous: Fiber | null = null
        for (const item of elements) {
            const fiber = buildOne(item, parent)
            if (previous) previous.sibling = fiber
            else parent.child = fiber
            previous = fiber
        }
    }

    /** Builds a fiber with its parent set first, as React's parts know their parent when they are made. */
    function buildOne(item: Element, parent: Fiber): Fiber {
        switch (item.kind) {
            case 'text': {
                const fiber = makeFiber(FiberTag.HostText, null, item.text)
                fiber.return = parent
                const node = createNode([
                    nextTag++,
                    'RCTRawText',
                    rootTag,
                    { text: item.text },
                    fiber,
                ])
                fiber.stateNode = { node }
                return fiber
            }
            case 'hidden': {
                const boundary = makeFiber(FiberTag.Offscreen, null, {})
                boundary.return = parent
                boundary.memoizedState = { hidden: true }
                build(boundary, item.children)
                return boundary
            }
            case 'component': {
                const tag =
                    typeof item.type === 'function'
                        ? FiberTag.Function
                        : FiberTag.ForwardRef
                const fiber = makeFiber(tag, item.type, item.props)
                fiber.return = parent
                build(fiber, item.children)
                return fiber
            }
            case 'host': {
                const fiber = makeFiber(FiberTag.Host, item.type, item.props)
                fiber.return = parent
                if (typeof item.props.testID === 'string')
                    byId.set(item.props.testID, fiber)
                build(fiber, item.children)

                const node = createNode([
                    nextTag++,
                    item.type,
                    rootTag,
                    createPayload(item.props),
                    fiber,
                ])
                const instance: HostInstance = {
                    node,
                    canonical: {
                        currentProps: item.props,
                        viewConfig: AllAttributes,
                    },
                }
                fiber.stateNode = instance
                for (const child of hostChildren(fiber, calls))
                    calls.appendChild(node, child)
                return fiber
            }
        }
    }

    build(rootFiber, [element])

    const set = calls.createChildSet()
    for (const child of hostChildren(rootFiber, calls))
        calls.appendChildToSet(set, child)
    calls.completeRoot(rootTag, set)
    intercept()?.afterCommit?.(rootTag)

    return { byId, rootFiber, fiberRoot }
}

/** Nodes that React puts in a parent, with hidden copies inside a hidden boundary. */
export function hostChildren(
    parent: Fiber,
    calls: FabricCalls,
    isHidden = false,
): TestNode[] {
    const nodes: TestNode[] = []
    for (let fiber = parent.child; fiber; fiber = fiber.sibling) {
        if (fiber.tag === FiberTag.Host) {
            const { node } = fiber.stateNode as HostInstance
            nodes.push(
                isHidden
                    ? (calls.cloneNodeWithNewProps(node, {
                          display: 'none',
                      }) as TestNode)
                    : node,
            )
        } else if (fiber.tag === FiberTag.HostText)
            nodes.push((fiber.stateNode as { node: TestNode }).node)
        else if (
            fiber.tag === FiberTag.Offscreen &&
            fiber.memoizedState !== null
        )
            nodes.push(...hostChildren(fiber, calls, true))
        else nodes.push(...hostChildren(fiber, calls, isHidden))
    }
    return nodes
}

/**
 * Updates the props of a host part as React does in persistent mode: the other fiber of the pair gets the props,
 * the canonical gets them first, then a clone gets the changed keys.
 */
export function updateProps(
    fiber: Fiber,
    props: Record<string, unknown>,
    interceptor: FabricInterceptor | null,
    calls: FabricCalls,
) {
    const instance = fiber.stateNode as HostInstance
    const old = createPayload(instance.canonical.currentProps) ?? {}
    const next = createPayload(props) ?? {}

    const diff: Record<string, unknown> = {}
    for (const key of new Set([...Object.keys(old), ...Object.keys(next)]))
        if (old[key] !== next[key]) diff[key] = key in next ? next[key] : null

    const working = fiber.alternate ?? { ...fiber, alternate: fiber }
    fiber.alternate = working
    working.memoizedProps = props
    instance.canonical.currentProps = props

    if (!Object.keys(diff).length) return instance.node
    const args = [instance.node, diff]
    const node = (
        interceptor
            ? interceptor.cloneNodeWithNewProps(calls, args)
            : calls.cloneNodeWithNewProps(...args)
    ) as TestNode
    // As after the commit, with the copy in the instance of the fiber in the tree
    instance.node = node
    return node
}

/** Flattens the screen of a root into the props of each node, in order, for comparing. */
export function screenProps(
    screen: TestNode[] | undefined,
    key: string,
): unknown[] {
    const values: unknown[] = []
    const walk = (nodes: TestNode[]) => {
        for (const node of nodes) {
            if (key in node.props) values.push(node.props[key])
            walk(node.children)
        }
    }
    walk(screen ?? [])
    return values
}

/** Finds a node on a screen by its `testID`. */
export function findNode(
    screen: TestNode[] | undefined,
    id: string,
): TestNode | undefined {
    for (const node of screen ?? []) {
        if (node.props.testID === id) return node
        const found = findNode(node.children, id)
        if (found) return found
    }
}
