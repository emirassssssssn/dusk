import { cleanText } from '~/console/text'
import { ConsoleRequests, createDevToolsFilter } from './filter'
import {
    getHookState,
    getRenderers,
    getRoots,
    HookKey,
    releaseGlobal,
    restoreGlobal,
    setForwarding,
} from './hook'
import { createTypedMemory, findTypedSecrets } from './typed'
import type { DevToolsEnvelope } from '~/link/protocol'
import type { LinkFeature, SendToComputer } from '~/link/state'
import type { HookTarget } from './hook'

/**
 * React DevTools over the computer link.
 *
 * The computer sends the code of the backend of the React DevTools that run there, so both are of one version. The
 * backend runs once in each run of the app: it installs the real hook of DevTools, which gets the renderers that
 * the stand-in of `./hook` kept, and the roots that are on screen. Then the messages of DevTools go over the link,
 * each one through the filter of `./filter`. Once stopped, the stand-in stops passing React's calls on, so that
 * DevTools costs nothing until it runs again.
 */

/** Messages that wait this long go to the computer together, as DevTools sends many small ones. */
export const FlushMs = 16

/**
 * Least time between two looks for typed texts as the screen changes. A change after a quiet time gets a look at
 * once, and changes that come faster get one together at the end of this time.
 */
export const TypedLookMs = 250

/** Settings of the hook, so that DevTools changes no line of the console unless it is told to. */
export const HookSettings = {
    appendComponentStack: false,
    breakOnConsoleErrors: false,
    showInlineWarningsAndErrors: false,
    hideConsoleLogsInStrictMode: false,
    disableSecondConsoleLogDimmingInStrictMode: true,
}

type Listener = (message: DevToolsEnvelope) => void

/** What the backend of React DevTools gives. */
interface Backend {
    initialize(
        settings?: unknown,
        shouldStartProfilingNow?: boolean,
        profilingSettings?: unknown,
        componentFilters?: unknown,
    ): void
    connectWithCustomMessagingProtocol(options: {
        onSubscribe(listener: Listener): void
        onUnsubscribe(listener: Listener): void
        onMessage(event: string, payload: unknown): void
        isProfiling?: boolean
        isReloadAndProfileSupported?: boolean
    }): (() => void) | undefined
}

interface Agent {
    addListener(event: string, listener: (...args: any[]) => void): void
    removeListener(event: string, listener: (...args: any[]) => void): void
}

/** The real hook, which the backend installs. */
interface RealHook extends HookTarget {
    inject(renderer: object): number
    getFiberRoots(id: number): Set<unknown>
    rendererInterfaces?: Map<number, unknown>
    renderers?: Map<number, unknown>
    reactDevtoolsAgent?: Agent | null
}

/** Why React DevTools couldn't start or stopped, in words for the computer. */
export class DevToolsError extends Error {
    override name = 'DevToolsError'
}

const Texts = {
    taken: "The app already has a hook of React DevTools, so Duskcord's stays out, and DevTools can't run here.",
    missing:
        'React DevTools can only see the app when Duskcord loads before it. Restart Discord, then try again.',
    noRenderer:
        "React hasn't given DevTools its calls in this run of the app. Restart Discord, then try again.",
    tooOld: 'This React DevTools is too old to run over the link. Update it: npx react-devtools@latest',
    otherVersion:
        'Another version of React DevTools already ran in this run of the app. Restart Discord to use this one.',
    noHook: "React DevTools didn't install its hook.",
    failed: (detail: string) => `React DevTools didn't start: ${detail}`,
    unchecked:
        "Duskcord couldn't check a message of this React DevTools for secrets, so it stopped DevTools. The message wasn't sent.",
    full: "The link couldn't keep up with React DevTools, so it stopped.",
}

/** The backend of this run of the app, with the code that it came from. */
let loaded: { source: string; backend: Backend; hook: RealHook } | undefined

type Scope = Record<string, unknown>

const isFunction = (value: unknown): value is (...args: any[]) => any =>
    typeof value === 'function'

function isRealHook(value: unknown): value is RealHook {
    const hook = value as Partial<RealHook> | null | undefined
    return (
        isFunction(hook?.inject) &&
        isFunction(hook.getFiberRoots) &&
        isFunction(hook.onCommitFiberRoot) &&
        isFunction(hook.onCommitFiberUnmount)
    )
}

/** A call that keeps its error, so that nothing of the backend throws in a timer of the app. */
function contain(callback: unknown) {
    return function (this: unknown, ...args: unknown[]) {
        try {
            if (typeof callback === 'function')
                return callback.apply(this, args)
        } catch {}
    }
}

/**
 * Timers for the backend. It throws in some of them on purpose, to show an error in a page's console, and some of its
 * own run after it stopped, as one that keeps the selected part a second later. An error in a timer of the app could
 * close it, so the backend's errors stay in its timers.
 */
const Timers = {
    setTimeout: (callback: unknown, ms?: number, ...args: unknown[]) =>
        setTimeout(contain(callback), ms, ...args),
    queueMicrotask: (callback: unknown) =>
        queueMicrotask(contain(callback) as () => void),
    requestAnimationFrame: (callback: unknown) =>
        requestAnimationFrame(contain(callback) as (time: number) => void),
}

/** Runs the code of the backend, which is a module that would rather be in a page: it gets the app's global as one. */
function evaluateBackend(source: string, scope: Scope): Backend {
    const module = { exports: {} as unknown }
    const run = new Function(
        'module',
        'exports',
        'define',
        'self',
        'window',
        ...Object.keys(Timers),
        `${source}\n//# sourceURL=Duskcord:ReactDevTools`,
    )
    run(
        module,
        module.exports,
        undefined,
        scope,
        scope,
        ...Object.values(Timers),
    )

    const backend = module.exports as Partial<Backend> | undefined
    if (
        !isFunction(backend?.initialize) ||
        !isFunction(backend.connectWithCustomMessagingProtocol)
    )
        throw new DevToolsError(Texts.tooOld)
    return backend as Backend
}

/** Loads the backend once, and installs its hook. A later start with the same code takes the same one. */
function load(source: string, filters: unknown[] | undefined, scope: Scope) {
    if (loaded) {
        if (loaded.source !== source)
            throw new DevToolsError(Texts.otherVersion)
        return loaded
    }

    const state = getHookState()
    if (state === 'taken') throw new DevToolsError(Texts.taken)
    if (state === 'missing') throw new DevToolsError(Texts.missing)
    if (!getRenderers().size) throw new DevToolsError(Texts.noRenderer)

    const backend = evaluateBackend(source, scope)

    releaseGlobal(scope)
    try {
        backend.initialize(HookSettings, false, undefined, filters)
    } catch (error) {
        restoreGlobal(scope)
        throw error
    }

    const hook = scope[HookKey]
    if (!isRealHook(hook)) {
        restoreGlobal(scope)
        throw new DevToolsError(Texts.noHook)
    }

    loaded = { source, backend, hook }
    return loaded
}

/**
 * Gives the real hook each renderer of the stand-in, with its roots on screen. Returns the IDs that it gave. A
 * renderer that the hook refuses stays out.
 */
function attach(hook: RealHook) {
    const ids = new Map<number, number>()
    for (const [id, renderer] of getRenderers())
        try {
            const real = hook.inject(renderer)
            ids.set(id, real)
            const roots = hook.getFiberRoots(real)
            for (const root of getRoots(id)) roots.add(root)
        } catch {}

    if (!ids.size) throw new DevToolsError(Texts.noRenderer)
    return ids
}

/** Calls {@link look} after a change, at most once in {@link ms}: at once after a quiet time, else at its end. */
function createLook(look: () => void, ms: number) {
    let last = Number.NEGATIVE_INFINITY
    let timer: ReturnType<typeof setTimeout> | undefined
    let isStopped = false

    function run() {
        timer = undefined
        last = Date.now()
        try {
            look()
        } catch {}
    }

    return {
        changed() {
            if (isStopped || timer !== undefined) return
            const wait = last + ms - Date.now()
            if (wait <= 0) run()
            else timer = setTimeout(run, wait)
        },
        stop() {
            isStopped = true
            clearTimeout(timer)
        },
    }
}

/** The calls of the real hook, with a look for typed texts after each change of the screen. */
function watchCommits(hook: RealHook, changed: () => void): HookTarget {
    return {
        onCommitFiberRoot(id, root, priority, didError) {
            try {
                hook.onCommitFiberRoot(id, root, priority, didError)
            } finally {
                changed()
            }
        },
        onCommitFiberUnmount: (id, fiber) =>
            hook.onCommitFiberUnmount(id, fiber),
        onPostCommitFiberRoot: (id, root) =>
            hook.onPostCommitFiberRoot(id, root),
        setStrictMode: (id, isStrict) => hook.setStrictMode(id, isStrict),
    }
}

/** Takes the renderers of a run of DevTools away from the real hook, so that the next run starts clean. */
function detach(hook: RealHook, ids: ReadonlyMap<number, number>) {
    for (const real of ids.values())
        try {
            hook.rendererInterfaces?.delete(real)
            hook.renderers?.delete(real)
            hook.getFiberRoots(real).clear()
        } catch {}
}

const describe = (error: unknown) =>
    error instanceof DevToolsError
        ? error.message
        : Texts.failed(
              cleanText(
                  error instanceof Error ? error.message : String(error),
                  400,
              ),
          )

/** Whether React DevTools runs now, for the bar and the page of the link. */
let isRunning = false
const listeners = new Set<() => void>()

export const isDevToolsRunning = () => isRunning

export function subscribeDevTools(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
}

function setRunning(next: boolean) {
    if (isRunning === next) return
    isRunning = next
    for (const listener of listeners)
        try {
            listener()
        } catch {}
}

export interface DevToolsOptions {
    send: SendToComputer
    /** Frames on the phone what DevTools points at, see `./highlight`. */
    highlight?: { show(elements: unknown[]): void; hide(): void }
    scope?: Scope
    flushMs?: number
}

/** React DevTools for one link: starts it when the computer asks, passes its messages, stops it with the link. */
export function createDevTools({
    send,
    highlight,
    scope = globalThis as Scope,
    flushMs = FlushMs,
}: DevToolsOptions): LinkFeature {
    let run:
        | {
              hook: RealHook
              ids: ReadonlyMap<number, number>
              listeners: Set<Listener>
              unsubscribe?: () => void
              agent?: Agent | null
              outbox: DevToolsEnvelope[]
              timer?: ReturnType<typeof setTimeout>
              isFailing: boolean
              look: ReturnType<typeof createLook>
          }
        | undefined

    const onShow = (elements: unknown) => {
        if (Array.isArray(elements)) highlight?.show(elements)
    }
    const onHide = () => highlight?.hide()

    function stop(text?: string, notify = true) {
        const current = run
        if (!current) return
        run = undefined

        clearTimeout(current.timer)
        current.look.stop()
        // As if the window of DevTools closed: the backend lets go of everything
        for (const listener of [...current.listeners])
            try {
                listener({ event: 'shutdown' })
            } catch {}
        try {
            current.unsubscribe?.()
        } catch {}
        try {
            current.agent?.removeListener('showNativeHighlight', onShow)
            current.agent?.removeListener('hideNativeHighlight', onHide)
        } catch {}
        highlight?.hide()
        setForwarding(null)
        detach(current.hook, current.ids)
        setRunning(false)

        if (notify)
            send(
                text
                    ? { type: 'devtools-state', state: 'stopped', text }
                    : { type: 'devtools-state', state: 'stopped' },
            )
    }

    /** Stops from a call of the backend once it returned, as stopping calls the backend too. */
    function fail(text: string) {
        if (!run || run.isFailing) return
        run.isFailing = true
        setTimeout(() => stop(text), 0)
    }

    function flush() {
        if (!run) return
        run.timer = undefined
        if (run.isFailing) return

        const messages = run.outbox.splice(0)
        if (messages.length && !send({ type: 'devtools', messages }))
            fail(Texts.full)
    }

    function start(source: string, filters: unknown[] | undefined) {
        stop(undefined, false)

        let current: NonNullable<typeof run>
        try {
            const { backend, hook } = load(source, filters, scope)
            const ids = attach(hook)
            const typedSecrets = createTypedMemory(() =>
                findTypedSecrets(
                    [...ids.keys()].flatMap(id => [...getRoots(id)]),
                ),
            )
            const filter = createDevToolsFilter({ typedSecrets })

            current = {
                hook,
                ids,
                listeners: new Set(),
                outbox: [],
                isFailing: false,
                // Looks also when DevTools shows nothing, so that a text stays hidden after its field is gone
                look: createLook(typedSecrets, TypedLookMs),
            }
            run = current
            setForwarding({
                hook: watchCommits(hook, current.look.changed),
                ids,
            })
            // The fields on screen now
            current.look.changed()

            current.unsubscribe =
                backend.connectWithCustomMessagingProtocol({
                    onSubscribe: listener => current.listeners.add(listener),
                    onUnsubscribe: listener =>
                        current.listeners.delete(listener),
                    onMessage(event, payload) {
                        if (run !== current || current.isFailing) return

                        let shown: unknown
                        try {
                            shown = filter.filter(event, payload)
                        } catch {
                            fail(Texts.unchecked)
                            return
                        }
                        current.outbox.push({ event, payload: shown })
                        current.timer ??= setTimeout(flush, flushMs)
                    },
                    isProfiling: false,
                    isReloadAndProfileSupported: false,
                }) ?? undefined

            current.agent = hook.reactDevtoolsAgent
            current.agent?.addListener('showNativeHighlight', onShow)
            current.agent?.addListener('hideNativeHighlight', onHide)
        } catch (error) {
            stop(undefined, false)
            send({
                type: 'devtools-state',
                state: 'stopped',
                text: describe(error),
            })
            return
        }

        setRunning(true)
        send({ type: 'devtools-state', state: 'started' })
        // Messages of the start went into the outbox while connecting
        if (current.outbox.length && !current.timer)
            current.timer = setTimeout(flush, flushMs)
    }

    function receive(messages: DevToolsEnvelope[]) {
        const current = run
        if (!current) return
        for (const message of messages) {
            if (ConsoleRequests.has(message.event)) continue
            for (const listener of [...current.listeners])
                try {
                    listener(message)
                } catch {}
        }
    }

    return {
        handle(message) {
            switch (message.type) {
                case 'devtools-start':
                    start(message.backend, message.filters)
                    break
                case 'devtools':
                    receive(message.messages)
                    break
                case 'devtools-stop':
                    stop()
                    break
            }
        },
        // The link ended, so nothing can go to the computer anymore
        stop: () => stop(undefined, false),
    }
}

/** Forgets the loaded backend, for tests. */
export function resetDevTools() {
    loaded = undefined
    isRunning = false
}
