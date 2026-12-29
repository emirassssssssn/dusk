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
import { liveNode, Surface, ViewNode } from './nodes'
import type { Handler, Props, PropValue, SurfaceKind } from './nodes'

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

    getRootHostContext: () => null,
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
    resetAfterCommit: (surface: Surface) => surface.flush(),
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

let nextSurface = 1

export interface Root {
    readonly surface: Surface
    render(element: React.ReactNode): void
    unmount(): void
}

/** Makes a place for a React tree. The app puts its views where the kind says. */
export function createRoot(kind: SurfaceKind): Root {
    const surface = new Surface(nextSurface++, kind)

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
 * An event of a view from Phoenix. It goes to the view, or to the nearest view around it that listens to it.
 * Returns whether a view took it.
 */
export function dispatchViewEvent(
    id: number,
    name: string,
    payload: unknown,
): boolean {
    for (
        let node = liveNode(id);
        node;
        node = node.parent instanceof ViewNode ? node.parent : undefined
    ) {
        const handler = node.handlers[name]
        if (!handler) continue

        discrete(() => handler(payload))
        return true
    }

    return false
}

export const flushSync = <T>(run: () => T): T => discrete(run)
export const batchedUpdates = renderer.batchedUpdates
