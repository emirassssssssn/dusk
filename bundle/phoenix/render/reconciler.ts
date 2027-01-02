import React from 'react'
import Reconciler from 'react-reconciler'
import {
    ConcurrentRoot,
    DefaultEventPriority,
    DiscreteEventPriority,
    NoEventPriority,
} from 'react-reconciler/constants'
import { describe } from '../env/console'
import { hostLog, LogLevel } from '../host'
import {
    flushSurfaces,
    liveNode,
    Surface,
    takeSurfaceId,
    ViewNode,
} from './nodes'
import type { Handler, Props, PropValue, Size, SurfaceKind } from './nodes'

/**
 * React for Phoenix's views.
 *
 * React itself knows nothing about screens. A renderer tells it how to make, change and remove views. React Native
 * is such a renderer for the other client. This one makes Phoenix views, see `nodes.ts`.
 *
 * An element with a lowercase name is a Phoenix view of that kind, `<view>` or `<text>`. Its props are Phoenix's props
 * by name. A function in `onPress` listens to Phoenix's `press` event, and so on for every event.
 */

type ElementProps = Record<string, unknown>

function split(elementProps: ElementProps): [Props, Record<string, Handler>] {
    const props: Props = {}
    const handlers: Record<string, Handler> = {}

    for (const name in elementProps) {
        if (name === 'children' || name === 'key' || name === 'ref') continue

        const value = elementProps[name]
        if (value === undefined || value === null) continue

        if (typeof value === 'function') {
            // onPress listens to the event `press`
            if (name.length > 2 && name.startsWith('on'))
                handlers[name[2]!.toLowerCase() + name.slice(3)] =
                    value as Handler
            continue
        }

        props[name] = value as PropValue
    }

    return [props, handlers]
}

function surfaceOf(node: ViewNode | Surface): Surface | null {
    return node instanceof Surface ? node : node.surface
}

let updatePriority: number = NoEventPriority

function reportError(error: unknown) {
    hostLog(LogLevel.Error, `A view failed to render: ${describe(error)}`)
}

const renderer = Reconciler({
    rendererPackageName: 'duskcord-phoenix',
    rendererVersion: React.version,
    extraDevToolsConfig: null,

    supportsMutation: true,
    supportsPersistence: false,
    supportsHydration: false,
    supportsResources: false,
    supportsSingletons: false,
    supportsTestSelectors: false,
    isPrimaryRenderer: true,
    warnsIfNotActing: false,

    supportsMicrotasks: true,
    scheduleMicrotask: (run: () => void) => queueMicrotask(run),
    scheduleTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
    cancelTimeout: (id: number) => clearTimeout(id),
    noTimeout: -1,

    // Nothing to pass down. React takes null for a mistake.
    getRootHostContext: () => ({}),
    getChildHostContext: (parent: unknown) => parent,
    getPublicInstance: (instance: ViewNode) => instance,

    createInstance(type: string, elementProps: ElementProps): ViewNode {
        const [props, handlers] = split(elementProps)
        return new ViewNode(type, props, handlers)
    },
    // Text outside a text component. React Native forbids it. Here it shows as plain text.
    createTextInstance: (text: string): ViewNode =>
        new ViewNode('text', { text }, {}),
    shouldSetTextContent: () => false,
    finalizeInitialChildren: () => false,

    // Before the tree is on screen the views only know each other. Nothing is sent.
    appendInitialChild(parent: ViewNode, child: ViewNode) {
        parent.children.push(child)
        child.parent = parent
    },

    appendChild(parent: ViewNode, child: ViewNode) {
        const surface = surfaceOf(parent)
        if (surface) surface.insert(parent, child)
        else {
            const at = parent.children.indexOf(child)
            if (at !== -1) parent.children.splice(at, 1)
            parent.children.push(child)
            child.parent = parent
        }
    },
    appendChildToContainer: (surface: Surface, child: ViewNode) =>
        surface.insert(surface, child),
    insertBefore(parent: ViewNode, child: ViewNode, before: ViewNode) {
        const surface = surfaceOf(parent)
        if (surface) surface.insert(parent, child, before)
        else {
            const from = parent.children.indexOf(child)
            if (from !== -1) parent.children.splice(from, 1)
            parent.children.splice(parent.children.indexOf(before), 0, child)
            child.parent = parent
        }
    },
    insertInContainerBefore: (
        surface: Surface,
        child: ViewNode,
        before: ViewNode,
    ) => surface.insert(surface, child, before),
    removeChild(parent: ViewNode, child: ViewNode) {
        const surface = surfaceOf(parent)
        if (surface) surface.detach(parent, child)
        else {
            const at = parent.children.indexOf(child)
            if (at !== -1) parent.children.splice(at, 1)
            child.parent = null
        }
    },
    removeChildFromContainer: (surface: Surface, child: ViewNode) =>
        surface.detach(surface, child),
    clearContainer: (surface: Surface) => surface.clear(),

    commitUpdate(
        node: ViewNode,
        _type: string,
        _before: ElementProps,
        elementProps: ElementProps,
    ) {
        const [props, handlers] = split(elementProps)
        const surface = node.surface
        if (surface) surface.update(node, props, handlers)
        else {
            node.props = props
            node.handlers = handlers
        }
    },
    commitTextUpdate(node: ViewNode, _before: string, text: string) {
        const surface = node.surface
        if (surface)
            surface.update(node, { ...node.props, text }, node.handlers)
        else node.props = { ...node.props, text }
    },
    commitMount() {},
    resetTextContent() {},

    hideInstance: (node: ViewNode) => node.surface?.suspend(node, true),
    hideTextInstance: (node: ViewNode) => node.surface?.suspend(node, true),
    unhideInstance: (node: ViewNode) => node.surface?.suspend(node, false),
    unhideTextInstance: (node: ViewNode) => node.surface?.suspend(node, false),

    prepareForCommit: () => null,
    // A portal draws into another surface than the one of its tree
    resetAfterCommit: () => flushSurfaces(),
    preparePortalMount() {},
    detachDeletedInstance() {},

    getCurrentUpdatePriority: () => updatePriority,
    setCurrentUpdatePriority(priority: number) {
        updatePriority = priority
    },
    resolveUpdatePriority: () => updatePriority || DefaultEventPriority,
    resolveEventType: () => null,
    resolveEventTimeStamp: () => -1.1,
    trackSchedulerEvent() {},
    shouldAttemptEagerTransition: () => false,

    requestPostPaintCallback() {},
    maySuspendCommit: () => false,
    maySuspendCommitOnUpdate: () => false,
    maySuspendCommitInSyncRender: () => false,
    preloadInstance: () => true,
    startSuspendingCommit() {},
    suspendInstance() {},
    waitForCommitToBeReady: () => null,
    getSuspendedCommitReason: () => null,

    NotPendingTransition: null,
    HostTransitionContext: React.createContext(null),
    resetFormInstance() {},

    getInstanceFromNode: () => null,
    beforeActiveInstanceBlur() {},
    afterActiveInstanceBlur() {},
    prepareScopeUpdate() {},
    getInstanceFromScope: () => null,
} as never)

export interface Root {
    readonly surface: Surface
    render(element: React.ReactNode): void
    unmount(): void
}

/** Makes a place for a React tree. The app puts its views where the kind says. */
export function createRoot(kind: SurfaceKind): Root {
    const surface = new Surface(takeSurfaceId(), kind)

    const container = renderer.createContainer(
        surface,
        ConcurrentRoot,
        null,
        false,
        null,
        '',
        reportError,
        reportError,
        reportError,
        () => {},
    )

    return {
        surface,
        render(element) {
            renderer.updateContainerSync(element, container, null, null)
            renderer.flushSyncWork()
        },
        unmount() {
            renderer.updateContainerSync(null, container, null, null)
            renderer.flushSyncWork()
            surface.close()
        },
    }
}

/** Runs something the user did, so React shows its changes right away. */
export function discrete<T>(run: () => T): T {
    const before = updatePriority
    updatePriority = DiscreteEventPriority
    try {
        return run()
    } finally {
        updatePriority = before
        renderer.flushSyncWork()
    }
}

/**
 * Events that a view tells of itself, such as its place. If it doesn't listen to one, it is none of the business of
 * the views around it. Its size is such an event too, see {@link laidOut}.
 */
const OwnEvents = new Set([
    'scrollOffset',
    'scrollSettle',
    'load',
    'loaded',
    'loadProgress',
    'error',
    'selectionChange',
    'changeText',
    'revealEnd',
])

/**
 * Phoenix told the size of a view. The view keeps it, and hears of it if it listens. So does whoever asked for it.
 * Returns whether someone did.
 */
function laidOut(node: ViewNode, payload: unknown): boolean {
    const { width, height } = (payload ?? {}) as Partial<Size>
    if (typeof width !== 'number' || typeof height !== 'number') return false

    node.size = { width, height }
    const { layout } = node.handlers
    const asked = [...node.asked]
    if (!layout && !asked.length) return false

    discrete(() => {
        try {
            layout?.(payload)
        } finally {
            for (const answer of asked) answer()
        }
    })
    return true
}

/**
 * An event of a view from Phoenix. It goes to the view, or to the nearest view around it that listens to it.
 * Returns whether a view took it.
 */
export function dispatchViewEvent(
    id: number,
    name: string,
    payload: unknown,
): boolean {
    const target = liveNode(id)
    if (name === 'layout' && target) return laidOut(target, payload)

    for (
        let node = target;
        node;
        node = node.parent instanceof ViewNode ? node.parent : undefined
    ) {
        const handler = node.handlers[name]
        if (!handler) {
            if (OwnEvents.has(name)) return false
            continue
        }

        discrete(() => handler(payload))
        return true
    }

    return false
}

export const flushSync = <T>(run: () => T): T => discrete(run)

/**
 * A spot among the views of one of Phoenix's own screens, for a part of a React tree, see {@link createPortal}.
 * It shows nothing until it has a place, see `Surface.setPlace`.
 */
export function createGraft(): Surface {
    return new Surface(0, 'graft')
}

/** Draws a part of a React tree into another surface, as React DOM draws a part of a page into another element. */
export function createPortal(
    children: React.ReactNode,
    surface: Surface,
    key?: string | null,
): React.ReactNode {
    return renderer.createPortal(children, surface, null, key ?? null)
}
export const batchedUpdates = renderer.batchedUpdates
