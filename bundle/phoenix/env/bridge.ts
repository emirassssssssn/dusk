import { hostBridge, hostBridgeAsync } from '../host'

/**
 * Duskcord's bridge to its Kotlin side.
 *
 * In the other client the bundle reaches it through two React Native modules that Duskcord hooks. Phoenix has no
 * React Native, so the bundle finds these two functions on the global object and calls them directly.
 */

type Payload = { duskcord: { method: string; args: unknown[] } }
type Answer = { result: unknown } | { error: unknown }
type Local = (args: unknown[]) => unknown

const pending = new Map<number, (answer: Answer) => void>()
let nextCall = 1

/** Methods that this side answers by itself, before the app is asked. */
const local = new Map<string, Local>()

const callListeners = new Set<(method: string) => void>()

/** Hears the name of every method that the bundle calls on the bridge. */
export function onBridgeCall(listener: (method: string) => void) {
    callListeners.add(listener)
}

function tell(method: string) {
    for (const listener of callListeners) listener(method)
}

export function answerLocally(method: string, answer: Local) {
    local.set(method, answer)
}

function callSync(payload: Payload): Answer {
    tell(payload.duskcord.method)

    const answer = local.get(payload.duskcord.method)
    if (answer) {
        try {
            return { result: answer(payload.duskcord.args) ?? null }
        } catch (error) {
            return { error: String(error) }
        }
    }

    return JSON.parse(hostBridge(JSON.stringify(payload)))
}

function callAsync(payload: Payload): Promise<Answer> {
    if (local.has(payload.duskcord.method))
        return Promise.resolve(callSync(payload))

    tell(payload.duskcord.method)

    return new Promise(resolve => {
        const id = nextCall++
        pending.set(id, resolve)
        hostBridgeAsync(id, JSON.stringify(payload))
    })
}

/** The app's answer to a call started with {@link callAsync}. */
export function receiveBridgeAnswer(id: number, answer: string) {
    const resolve = pending.get(id)
    if (!resolve) return

    pending.delete(id)
    resolve(JSON.parse(answer))
}

type Callable = () => Record<string, (...args: any[]) => void>

/** The modules that are registered for calls from the app, by name. */
const callable = new Map<string, Callable>()

/** Registers a module for calls from the app, as React Native does for its own ones. */
export function registerCallable(name: string, factory: Callable) {
    callable.set(name, factory)
}

/** The module of the bundle. The app waits for an answer to each call of it, and tells the answers apart by their order. */
const AnsweredModule = 'DuskcordBridge'
const AnswerMethod = 'duskcord.__callableReturn'

/** Calls a method that was registered for the app. The bundle answers its own ones through the bridge. */
export function callJSMethod(module: string, method: string, args: unknown[]) {
    const factory = callable.get(module)

    try {
        if (!factory)
            throw new Error(
                `No module ${module} is registered for calls from the app`,
            )
        factory()[method]!(...args)
    } catch (error) {
        // The bundle answers every call that reaches one of its methods. A call that finds none still needs its
        // answer, or the app would take the next answer for this one.
        const unanswered =
            !factory ||
            (error instanceof Error &&
                error.message.startsWith('JS method not found'))
        if (module === AnsweredModule && unanswered)
            callSync({
                duskcord: {
                    method: AnswerMethod,
                    args: [{ error: String(error) }],
                },
            })

        throw error
    }
}

export function installBridge(target: Record<PropertyKey, unknown>) {
    target[Symbol.for('duskcord.bridge.call.sync')] = callSync
    target[Symbol.for('duskcord.bridge.call.async')] = callAsync

    target.RN$registerCallableModule = registerCallable
}
