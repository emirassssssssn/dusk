/**
 * Puts the style of matched rules on React Native's parts.
 *
 * Takes React's calls that make and clone parts, and adds the rules' props to what React sends. React sends only
 * changed props when it clones, and the native side keeps the others, so the added props stay until React sends
 * the same key again. Then they go on top once more.
 *
 * When rules change, parts already on screen get new copies, built here the way React builds them: changed parts
 * first, then each part above them with its children, then the root. React keeps working with the new copies, as
 * they replace the old ones in its own records. `setNativeProps` can't do this: React puts its own copy back with
 * the next change near the part.
 *
 * A rebuild waits while React has work on a tree that it hasn't committed, as that work goes on from the copies of
 * before. Rules that read props of other nodes are checked again after React's commits, as React copies a part
 * only when its own native props change.
 */

import { FiberTag } from '~/inspector/fiber'
import { fiberTree } from './fibers'
import { cascade, indexRules, Matcher, matchHost } from './match'
import { resolveStyle } from './resolve'
import type { Fiber } from '~/inspector/fiber'
import type { FabricCalls, FabricInterceptor } from './fabric'
import type { MatchContext, RuleIndex } from './match'
import type { ResolveContext } from './resolve'
import type { CompiledRule } from './sheet/compile'

export type Payload = Record<string, unknown>

interface ViewConfig {
    validAttributes: Record<string, unknown>
}

interface HostInstance {
    node: unknown
    canonical?: { currentProps?: unknown; viewConfig?: ViewConfig }
}

interface FiberRoot {
    current: Fiber | null
    /** React's task for work on the tree, while there is some */
    callbackNode?: unknown
    /** Set while a commit waits, such as for images to load */
    cancelPendingCommit?: unknown
    /** Timer of a commit that waits, -1 for none */
    timeoutHandle?: unknown
}

export interface EngineHost extends ResolveContext {
    /** React Native's payload for props, as React makes it for a part */
    createPayload(
        props: Payload,
        attributes: Record<string, unknown>,
    ): Payload | null | undefined
    getViewConfig(type: string): ViewConfig | undefined
    getUserId(): string | undefined
    /** Original calls, to put parts on screen */
    getCalls(): FabricCalls | null
    /** Runs a function soon, or after a wait in milliseconds, outside of React's work */
    schedule(run: () => void, ms?: number): void
    now(): number
}

/** What the engine put on a part */
interface NodeRecord {
    /** Fiber that made the part, or its alternate */
    fiber: Fiber
    /** Keys and values put on top of React's, `null` for none */
    applied: Payload | null
    dynamic: boolean
    /** Whether the rules read props of other nodes */
    watch: boolean
    version: number
}

interface Desire {
    payload: Payload | null
    dynamic: boolean
    watch: boolean
}

/** `all` checks every part, `watched` only those whose rules read props of other nodes. */
type RebuildMode = 'all' | 'watched'

interface Child {
    fiber: Fiber
    node: unknown
    changed: boolean
    /** Inside a hidden boundary, which React shows with a hidden copy */
    hidden: boolean
}

export interface RebuildReport {
    /** Parts that got a new copy */
    changed: number
    /** Parts checked */
    checked: number
    roots: number
    ms: number
}

export interface EngineStatus {
    rules: number
    /** Parts that React made while the engine ran */
    made: number
    /** Parts made or copied with the rules' props */
    styled: number
    roots: number
    errors: number
    lastError?: string
    lastRebuild?: RebuildReport
    /** Whether the engine stopped after too many errors */
    stopped: boolean
    /** Parts whose matching ran out of steps, so rules may have missed them */
    slow: number
}

/** Errors before the engine stops, to keep the app usable. */
export const MaxErrors = 50

/** Host parts deep before a rebuild gives up, against a broken tree. */
const MaxHostDepth = 2000

/** Tries at finding the root of a tree, before giving up for it. */
export const MaxRootTries = 20

/** Wait between looks at whether React is done, before a rebuild. */
export const BusyRetryMs = 50

/** Longest wait for React to be done. Then the rebuild goes ahead, and React's next commit is checked. */
export const MaxBusyWaitMs = 1500

/** Wait after React's commit before parts whose rules read props of other nodes are checked again. */
export const WatchDelayMs = 400

const isSet = (value: unknown) => value !== null && value !== undefined

/** Whether React has work on a tree that it hasn't committed: a render that goes on later, or a commit that waits. */
function hasPendingWork(root: FiberRoot): boolean {
    try {
        return (
            isSet(root.callbackNode) ||
            isSet(root.cancelPendingCommit) ||
            (typeof root.timeoutHandle === 'number' &&
                root.timeoutHandle !== -1)
        )
    } catch {
        return false
    }
}

const isObject = (value: unknown): value is object =>
    (typeof value === 'object' && value !== null) || typeof value === 'function'

function sameValue(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) return true
    if (!isObject(a) || !isObject(b)) return false
    try {
        return JSON.stringify(a) === JSON.stringify(b)
    } catch {
        return false
    }
}

/**
 * Returns the payload for a copy of a part with the rules' props on top, or `undefined` when React's payload can
 * go as it is.
 *
 * @param applied Props that the rules put on the part before.
 * @param desired Props that the rules give now.
 * @param react Payload that React sends, `null` for none.
 * @param full Full payload of React's props, for keys that the rules no longer set.
 */
export function mergePatch(
    applied: Payload | null,
    desired: Payload | null,
    react: Payload | null,
    full: () => Payload | null | undefined,
): Payload | undefined {
    let patch: Payload | undefined
    const set = (key: string, value: unknown) => {
        patch ??= { ...react }
        patch[key] = value
    }

    let source: Payload | null | undefined
    let hasSource = false
    const getSource = () => {
        if (!hasSource) {
            source = full()
            hasSource = true
        }
        return source
    }

    if (desired)
        for (const key of Object.keys(desired)) {
            const value = desired[key]
            if (react && key in react) {
                // React hides parts this way, and hidden must stay hidden
                if (key === 'display' && react[key] === 'none') continue
                if (!sameValue(react[key], value)) set(key, value)
            } else if (
                !applied ||
                !(key in applied) ||
                !sameValue(applied[key], value)
            ) {
                if (key === 'display' && getSource()?.display === 'none')
                    continue
                set(key, value)
            }
        }

    if (applied)
        for (const key of Object.keys(applied)) {
            if ((desired && key in desired) || (react && key in react)) continue
            set(key, getSource()?.[key] ?? null)
        }

    return patch
}

/** React's payload for a new part with the rules' props on top. A part that React hides stays hidden. */
export function overlay(react: Payload | null, desired: Payload): Payload {
    const payload = { ...react, ...desired }
    if (react?.display === 'none') payload.display = 'none'
    return payload
}

function findFiberRoot(fiber: Fiber): FiberRoot | undefined {
    let node: Fiber | null = fiber
    for (let steps = 0; node && steps < 10_000; steps++) {
        if (node.tag === FiberTag.HostRoot) {
            const root = node.stateNode as FiberRoot | null
            return root && 'current' in root ? root : undefined
        }
        node = node.return
    }
}

/** The fiber of a pair that React works on now: the one with the props that React gave the part last. */
function workingFiber(fiber: Fiber): Fiber {
    const props = (fiber.stateNode as HostInstance | null)?.canonical
        ?.currentProps
    if (fiber.memoizedProps === props) return fiber

    const other = fiber.alternate
    return other && other.memoizedProps === props ? other : fiber
}

export class StyleEngine {
    private index: RuleIndex = indexRules([])
    private matcher: Matcher<Fiber>
    private version = 0
    private records = new WeakMap<object, NodeRecord>()
    private payloads = new Map<string, Payload | null>()
    private roots = new Map<number, FiberRoot>()
    private rootTries = new Map<number, number>()
    private verifyNext = false
    private isRebuilding = false
    /** Mode of the rebuild that runs now */
    private mode: RebuildMode = 'all'
    /** Whether any part may carry props of the rules, so a rebuild without rules still has work */
    private hasStyled = false
    /** Whether any part's rules may read props of other nodes, so commits need a check */
    private mayWatch = false
    private sawWatch = false

    private isQueued = false
    /** Whether the queued rebuild waits before it starts, as a check after a commit does */
    private isQueueDelayed = false
    private queueToken = 0
    private queuedAll = false
    private queuedVerify = false
    private busySince: number | undefined
    private slowParts = new WeakSet<object>()

    private made = 0
    private styled = 0
    private errors = 0
    private lastError: string | undefined
    private lastRebuild: RebuildReport | undefined
    private stopped = false
    private slow = 0

    constructor(private readonly host: EngineHost) {
        this.matcher = new Matcher(fiberTree, this.context())
    }

    private context(): MatchContext {
        let userId: string | undefined
        try {
            userId = this.host.getUserId()
        } catch {}
        return { userId }
    }

    status(): EngineStatus {
        return {
            rules: this.index.size,
            made: this.made,
            styled: this.styled,
            roots: this.roots.size,
            errors: this.errors,
            lastError: this.lastError,
            lastRebuild: this.lastRebuild,
            stopped: this.stopped,
            slow: this.slow,
        }
    }

    /** Takes new rules, and puts them on the parts on screen. */
    setRules(rules: readonly CompiledRule[]) {
        this.index = indexRules(this.stopped ? [] : rules)
        this.refresh()
    }

    /** Resolves the rules again, after a change of the theme or the account, and puts them on screen soon. */
    refresh() {
        this.version++
        this.payloads.clear()
        this.matcher = new Matcher(fiberTree, this.context())
        this.queue('all', true)
    }

    /** Rebuilds soon, or after a wait. A rebuild that waits less takes the place of one that waits more. */
    private queue(mode: RebuildMode, verify: boolean, delay = 0) {
        if (mode === 'all') this.queuedAll = true
        if (verify) this.queuedVerify = true
        if (this.isQueued && (delay > 0 || !this.isQueueDelayed)) return

        if (!this.isQueued) this.busySince = undefined
        this.isQueued = true
        this.isQueueDelayed = delay > 0
        const token = ++this.queueToken
        this.host.schedule(() => this.runQueue(token), delay)
    }

    private runQueue(token: number) {
        if (token !== this.queueToken) return

        if (this.isReactBusy()) {
            const now = this.host.now()
            this.busySince ??= now
            if (now - this.busySince < MaxBusyWaitMs) {
                this.isQueueDelayed = false
                this.host.schedule(() => this.runQueue(token), BusyRetryMs)
                return
            }
            // React's work goes on from the copies of before, so its commit gets checked
            this.queuedVerify = true
        }

        const mode: RebuildMode = this.queuedAll ? 'all' : 'watched'
        const verify = this.queuedVerify
        this.isQueued = false
        this.queuedAll = false
        this.queuedVerify = false
        this.rebuild(verify, mode)
    }

    private isReactBusy(): boolean {
        for (const root of this.roots.values())
            if (hasPendingWork(root)) return true
        return false
    }

    private fail(error: unknown) {
        this.errors++
        this.lastError = String(
            error instanceof Error ? error.message : error,
        ).slice(0, 300)
        if (this.errors >= MaxErrors && !this.stopped) {
            this.stopped = true
            this.index = indexRules([])
            this.mayWatch = false
            // Takes the rules' props off the parts on screen
            this.refresh()
        }
    }

    /// MATCHING

    private payloadFor(
        rules: readonly CompiledRule[],
        type: string,
    ): Payload | null {
        let key = type
        for (const rule of rules) key += `,${rule.order}`

        let payload = this.payloads.get(key)
        if (payload !== undefined) return payload

        payload = null
        const config = this.host.getViewConfig(type)
        if (config) {
            const style = resolveStyle(cascade(rules), this.host)
            const made = this.host.createPayload(
                { style },
                config.validAttributes,
            )
            if (made && Object.keys(made).length) payload = made
        }

        this.payloads.set(key, payload)
        return payload
    }

    private desire(fiber: Fiber): Desire {
        const { rules, dynamic, watch, truncated } = matchHost(
            this.matcher,
            this.index,
            fiber,
        )
        if (truncated && !this.slowParts.has(fiber)) {
            this.slowParts.add(fiber)
            if (!fiber.alternate || !this.slowParts.has(fiber.alternate))
                this.slow++
        }
        if (watch) this.sawWatch = this.mayWatch = true
        return {
            payload:
                rules.length && typeof fiber.type === 'string'
                    ? this.payloadFor(rules, fiber.type)
                    : null,
            dynamic,
            watch,
        }
    }

    /** Full payload of React's own props for a part. */
    private reactPayload(fiber: Fiber): Payload | null | undefined {
        const canonical = (fiber.stateNode as HostInstance | null)?.canonical
        const props = canonical?.currentProps
        const config = canonical?.viewConfig
        if (!isObject(props) || !config) return
        return this.host.createPayload(props as Payload, config.validAttributes)
    }

    private track(node: unknown, record: NodeRecord) {
        if (isObject(node)) this.records.set(node, record)
    }

    private noteRoot(rootTag: unknown, fiber: Fiber) {
        if (typeof rootTag !== 'number' || this.roots.has(rootTag)) return

        const tries = this.rootTries.get(rootTag) ?? 0
        if (tries >= MaxRootTries) return
        this.rootTries.set(rootTag, tries + 1)

        const root = findFiberRoot(fiber)
        if (root) this.roots.set(rootTag, root)
    }

    /// REACT'S CALLS

    readonly interceptor: FabricInterceptor = {
        createNode: (original, args) => {
            const fiber = args[4] as Fiber | undefined
            if (!fiber || fiber.tag !== FiberTag.Host)
                return original.createNode(...args)

            let desire: Desire
            try {
                this.made++
                this.noteRoot(args[2], fiber)
                if (!this.index.size) return original.createNode(...args)

                desire = this.desire(fiber)
            } catch (error) {
                this.fail(error)
                return original.createNode(...args)
            }

            if (!desire.payload && !desire.dynamic)
                return original.createNode(...args)

            const payload = desire.payload
                ? overlay(args[3] as Payload | null, desire.payload)
                : args[3]
            const node = original.createNode(
                args[0],
                args[1],
                args[2],
                payload,
                fiber,
            )

            if (desire.payload) {
                this.styled++
                this.hasStyled = true
            }
            this.track(node, {
                fiber,
                applied: desire.payload,
                dynamic: desire.dynamic,
                watch: desire.watch,
                version: this.version,
            })
            return node
        },

        cloneNodeWithNewProps: (original, args) =>
            this.clone(original, args, 'props'),
        cloneNodeWithNewChildren: (original, args) =>
            this.clone(original, args, 'children'),
        cloneNodeWithNewChildrenAndProps: (original, args) =>
            this.clone(original, args, 'both'),

        afterCommit: () => {
            if (this.verifyNext) {
                this.verifyNext = false
                // React may have made parts from old copies while the last rebuild ran
                this.queue('all', false)
            } else if (this.mayWatch) this.queue('watched', false, WatchDelayMs)
        },
    }

    private clone(
        original: FabricCalls,
        args: unknown[],
        mode: 'props' | 'children' | 'both',
    ): unknown {
        const call = () =>
            mode === 'props'
                ? original.cloneNodeWithNewProps(...args)
                : mode === 'children'
                  ? original.cloneNodeWithNewChildren(...args)
                  : original.cloneNodeWithNewChildrenAndProps(...args)

        const node = args[0]
        const record = isObject(node) ? this.records.get(node) : undefined
        if (!record) return call()

        let patch: Payload | undefined
        let next = record
        try {
            let desire: Desire = {
                payload: record.applied,
                dynamic: record.dynamic,
                watch: record.watch,
            }
            if (record.dynamic || record.version !== this.version)
                desire = this.desire(workingFiber(record.fiber))

            const react =
                mode === 'children'
                    ? null
                    : ((args[1] as Payload | null) ?? null)
            patch = mergePatch(record.applied, desire.payload, react, () =>
                this.reactPayload(record.fiber),
            )

            if (
                desire.payload !== record.applied ||
                desire.dynamic !== record.dynamic ||
                desire.watch !== record.watch ||
                record.version !== this.version
            )
                next = {
                    fiber: record.fiber,
                    applied: desire.payload,
                    dynamic: desire.dynamic,
                    watch: desire.watch,
                    version: this.version,
                }
        } catch (error) {
            this.fail(error)
            return call()
        }

        const copy =
            patch === undefined
                ? call()
                : mode === 'props'
                  ? original.cloneNodeWithNewProps(node, patch)
                  : original.cloneNodeWithNewChildrenAndProps(node, patch)

        if (patch !== undefined) this.styled++
        if (next.applied) this.hasStyled = true
        if (next.applied || next.dynamic) this.track(copy, next)
        return copy
    }

    /// REBUILDS

    /**
     * Puts the rules on every part on screen, with new copies of the parts that change and of every part above
     * them. Returns `undefined` when nothing could be checked.
     *
     * @param verify Whether to check again after React's next change, for parts React copied meanwhile.
     * @param mode Which parts to check: all, or only those whose rules read props of other nodes.
     */
    rebuild(
        verify = true,
        mode: RebuildMode = 'all',
    ): RebuildReport | undefined {
        const calls = this.host.getCalls()
        if (!calls || this.isRebuilding || !this.roots.size) return
        if (!this.index.size && !this.hasStyled) return
        if (mode === 'watched' && !this.mayWatch) return

        const start = this.host.now()
        const report: RebuildReport = {
            changed: 0,
            checked: 0,
            roots: 0,
            ms: 0,
        }
        this.isRebuilding = true
        this.mode = mode
        this.sawWatch = false

        try {
            for (const [rootTag, root] of this.roots) {
                const top = root.current
                if (!top) continue

                const children = this.collect(calls, top, false, report, 0)
                report.roots++
                if (!children.some(child => child.changed)) continue

                const set = calls.createChildSet()
                for (const child of children)
                    calls.appendChildToSet(set, this.place(calls, child))
                calls.completeRoot(rootTag, set)
            }
            if (!this.index.size) this.hasStyled = false
            // Every part on screen was seen. Parts of work that React hasn't committed were not.
            this.mayWatch = this.sawWatch || this.isReactBusy()
        } catch (error) {
            this.fail(error)
        } finally {
            this.isRebuilding = false
        }

        report.ms = Math.round(this.host.now() - start)
        if (mode === 'all' || report.changed) this.lastRebuild = report
        if (verify && report.changed) this.verifyNext = true
        return report
    }

    /** Host parts below a fiber in the order React puts them in their parent, each one rebuilt. */
    private collect(
        calls: FabricCalls,
        parent: Fiber,
        isHidden: boolean,
        report: RebuildReport,
        depth: number,
    ): Child[] {
        const children: Child[] = []
        const stack: [Fiber | null, boolean][] = [[parent.child, isHidden]]

        while (stack.length) {
            const level = stack[stack.length - 1]!
            const fiber = level[0]
            if (!fiber) {
                stack.pop()
                continue
            }
            level[0] = fiber.sibling
            const hidden = level[1]

            switch (fiber.tag) {
                case FiberTag.Host: {
                    const { node, changed } = this.rebuildHost(
                        calls,
                        fiber,
                        report,
                        depth + 1,
                    )
                    children.push({ fiber, node, changed, hidden })
                    break
                }
                case FiberTag.HostText:
                    children.push({
                        fiber,
                        node: (fiber.stateNode as HostInstance).node,
                        changed: false,
                        hidden: false,
                    })
                    break
                case FiberTag.HostPortal:
                    // Its children belong to another container
                    break
                default:
                    if (
                        fiber.tag === FiberTag.Offscreen &&
                        fiber.memoizedState !== null
                    )
                        stack.push([fiber.child, true])
                    else if (fiber.child) stack.push([fiber.child, hidden])
            }
        }

        return children
    }

    /** Node to put in a parent: the part's own, or a hidden copy as React makes it. */
    private place(calls: FabricCalls, child: Child): unknown {
        if (!child.hidden) return child.node

        const config = (child.fiber.stateNode as HostInstance).canonical
            ?.viewConfig
        const payload = config
            ? this.host.createPayload(
                  { style: { display: 'none' } },
                  config.validAttributes,
              )
            : undefined
        return calls.cloneNodeWithNewProps(
            child.node,
            payload ?? { display: 'none' },
        )
    }

    private rebuildHost(
        calls: FabricCalls,
        fiber: Fiber,
        report: RebuildReport,
        depth: number,
    ): { node: unknown; changed: boolean } {
        if (depth > MaxHostDepth) throw new Error('Tree too deep')

        const instance = fiber.stateNode as HostInstance
        const { node } = instance
        const children = this.collect(calls, fiber, false, report, depth)
        const childrenChanged = children.some(child => child.changed)

        const record = isObject(node) ? this.records.get(node) : undefined
        let patch: Payload | undefined
        let next = record

        if (this.mode === 'all' || record?.watch) {
            report.checked++
            const desire = this.desire(fiber)
            patch = mergePatch(
                record?.applied ?? null,
                desire.payload,
                null,
                () => this.reactPayload(fiber),
            )
            next = {
                fiber: record?.fiber ?? fiber,
                applied: desire.payload,
                dynamic: desire.dynamic,
                watch: desire.watch,
                version: this.version,
            }
        }

        if (!patch && !childrenChanged) {
            if (next !== record) {
                if (next && (next.applied || next.dynamic))
                    this.track(node, next)
                else if (record) this.records.delete(node as object)
            }
            return { node, changed: false }
        }

        let copy: unknown
        if (childrenChanged) {
            copy = patch
                ? calls.cloneNodeWithNewChildrenAndProps(node, patch)
                : calls.cloneNodeWithNewChildren(node)
            for (const child of children)
                calls.appendChild(copy, this.place(calls, child))
        } else copy = calls.cloneNodeWithNewProps(node, patch)

        instance.node = copy
        if (next && (next.applied || next.dynamic)) this.track(copy, next)
        report.changed++
        return { node: copy, changed: true }
    }
}
