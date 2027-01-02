import { hostLog, LogLevel } from '../host'

/**
 * Flux, the way Discord's React Native client has it: one dispatcher that every action goes through, and stores
 * that listen to it and tell their listeners when they changed.
 *
 * Phoenix keeps its data in its Rust core, so nothing of Discord dispatches here by itself. Duskcord turns what it
 * sees at the border between Phoenix's core and its Java side into the same actions, see `gateway.ts`. Plugins
 * subscribe to them and read the stores as in the other client. An action about a message that a plugin keeps back,
 * changes or dispatches itself counts for Phoenix as well, see `incoming.ts`.
 */

export interface Payload {
    type: string
    [key: PropertyKey]: any
}

type Handler = (payload: Payload) => unknown

function report(what: string, error: unknown) {
    hostLog(LogLevel.Error, `${what}: ${(error as Error)?.stack ?? error}`)
}

interface Registration {
    name: string
    token: string
    handlers: Record<string, Handler>
    storeDidChange: Handler
    dependsOn: Set<string>
}

class ActionHandlers {
    registrations = new Map<string, Registration>()
    private ordered: Registration[] | undefined

    register(registration: Registration) {
        this.registrations.set(registration.token, registration)
        this.ordered = undefined
    }

    addDependencies(token: string, dependencies: string[]) {
        const registration = this.registrations.get(token)
        if (!registration) return
        for (const dependency of dependencies)
            registration.dependsOn.add(dependency)
        this.ordered = undefined
    }

    /** Every registration after the ones it waits for. */
    inOrder(): Registration[] {
        if (this.ordered) return this.ordered

        const ordered: Registration[] = []
        const state = new Map<string, 1 | 2>()

        const visit = (registration: Registration) => {
            const seen = state.get(registration.token)
            // A circle of stores that wait for each other is cut where it closes
            if (seen) return
            state.set(registration.token, 1)

            for (const token of registration.dependsOn) {
                const dependency = this.registrations.get(token)
                if (dependency) visit(dependency)
            }

            state.set(registration.token, 2)
            ordered.push(registration)
        }

        for (const registration of this.registrations.values())
            visit(registration)
        return (this.ordered = ordered)
    }
}

export class Dispatcher {
    _defaultBand = 2
    _interceptors: Array<(payload: Payload) => boolean | undefined> = []
    _subscriptions: Record<string, Set<Handler>> = {}
    _waitQueue: Array<() => void> = []
    _processingWaitQueue = false
    _currentDispatchActionType: string | undefined = undefined
    _actionHandlers = new ActionHandlers()
    private nextToken = 1

    /** Hears of every action that comes here, which is behind the patches of plugins. */
    onArrival: ((payload: Payload) => void) | undefined

    /**
     * Duskcord's bundle calls this with the actions that a plugin can keep back or change, after that changed, or
     * with nothing for every action. Discord's own dispatcher has no such function. See `lib/discord/src/patches/flux.ts`.
     */
    onPatches: ((types: readonly string[] | undefined) => void) | undefined

    isDispatching(): boolean {
        return this._currentDispatchActionType !== undefined
    }

    dispatch(payload: Payload): Promise<void> {
        if (payload && this.onArrival)
            try {
                this.onArrival(payload)
            } catch (error) {
                report(`Phoenix didn't hear of ${payload.type}`, error)
            }

        return new Promise((resolve, reject) => {
            this._waitQueue.push(() => {
                try {
                    this._dispatch(payload)
                    resolve()
                } catch (error) {
                    reject(error)
                }
            })
            this.flushWaitQueue()
        })
    }

    flushWaitQueue() {
        if (this._processingWaitQueue) return

        this._processingWaitQueue = true
        try {
            for (
                let next = this._waitQueue.shift();
                next;
                next = this._waitQueue.shift()
            )
                next()
        } finally {
            this._processingWaitQueue = false
        }
    }

    _dispatch(payload: Payload) {
        if (!payload || typeof payload.type !== 'string')
            throw new Error('An action needs a type')

        for (const interceptor of this._interceptors)
            if (interceptor(payload)) return

        this._currentDispatchActionType = payload.type
        try {
            for (const registration of this._actionHandlers.inOrder()) {
                const handler = registration.handlers[payload.type]
                if (!handler) continue

                try {
                    // A handler that returns false says that its store did not change
                    if (handler(payload) !== false)
                        registration.storeDidChange(payload)
                } catch (error) {
                    report(
                        `Store ${registration.name} failed on ${payload.type}`,
                        error,
                    )
                }
            }

            const subscriptions = this._subscriptions[payload.type]
            if (subscriptions)
                for (const subscription of [...subscriptions])
                    try {
                        subscription(payload)
                    } catch (error) {
                        report(`A listener of ${payload.type} failed`, error)
                    }
        } finally {
            this._currentDispatchActionType = undefined
        }
    }

    register(
        name: string,
        handlers: Record<string, Handler>,
        storeDidChange: Handler,
        _band?: number,
        token: string = `ID_${this.nextToken++}`,
    ): string {
        this._actionHandlers.register({
            name,
            token,
            handlers,
            storeDidChange,
            dependsOn: new Set(),
        })
        return token
    }

    addDependencies(token: string, dependencies: string[]) {
        this._actionHandlers.addDependencies(token, dependencies)
    }

    addInterceptor(interceptor: (payload: Payload) => boolean | undefined) {
        this._interceptors.push(interceptor)
    }

    setInterceptor(interceptor?: (payload: Payload) => boolean | undefined) {
        this._interceptors = interceptor ? [interceptor] : []
    }

    subscribe(type: string, callback: Handler) {
        ;(this._subscriptions[type] ??= new Set()).add(callback)
    }

    unsubscribe(type: string, callback: Handler) {
        const subscriptions = this._subscriptions[type]
        if (!subscriptions) return

        subscriptions.delete(callback)
        if (!subscriptions.size) delete this._subscriptions[type]
    }

    wait(callback: () => void) {
        this._waitQueue.push(callback)
        this.flushWaitQueue()
    }
}

/** The one dispatcher of the app. */
export const FluxDispatcher = new Dispatcher()

type Listener = () => unknown

export class ChangeListeners {
    listeners = new Set<Listener>()

    add(listener: Listener) {
        this.listeners.add(listener)
    }

    /** Listens until the listener returns false. */
    addConditional(listener: Listener, preemptive = true) {
        if (preemptive && listener() === false) return

        const conditional = () => {
            if (listener() === false) this.remove(conditional)
        }
        this.add(conditional)
    }

    remove(listener: Listener) {
        this.listeners.delete(listener)
    }

    has(listener: Listener): boolean {
        return this.listeners.has(listener)
    }

    hasAny(): boolean {
        return this.listeners.size > 0
    }

    invokeAll() {
        for (const listener of [...this.listeners])
            try {
                listener()
            } catch (error) {
                report('A store listener failed', error)
            }
    }
}

export class Store {
    static _stores: Store[] = []

    static getAll(): Store[] {
        return Store._stores
    }

    static initialize() {
        for (const store of Store._stores) store.initializeIfNeeded()
    }

    static displayName?: string

    _changeCallbacks = new ChangeListeners()
    _reactChangeCallbacks = new ChangeListeners()
    _isInitialized = false
    _version = 0
    _dispatcher: Dispatcher
    _dispatchToken: string

    constructor(
        dispatcher: Dispatcher = FluxDispatcher,
        handlers: Record<string, Handler> = {},
        band?: number,
    ) {
        this._dispatcher = dispatcher
        this._dispatchToken = dispatcher.register(
            this.getName(),
            handlers,
            () => this.emitChange(),
            band,
        )
        Store._stores.push(this)
    }

    getName(): string {
        const own = this.constructor as typeof Store
        return own.displayName ?? own.name
    }

    registerActionHandlers(handlers: Record<string, Handler>, band?: number) {
        this._dispatcher.register(
            this.getName(),
            handlers,
            () => this.emitChange(),
            band,
            this._dispatchToken,
        )
    }

    initialize() {}

    initializeIfNeeded() {
        if (this._isInitialized) return

        this.initialize()
        this._isInitialized = true
    }

    getDispatchToken(): string {
        return this._dispatchToken
    }

    waitFor(...stores: Store[]) {
        this._dispatcher.addDependencies(
            this._dispatchToken,
            stores.map(store => store.getDispatchToken()),
        )
    }

    /** Runs the callback when one of these stores changes, and counts as a change of this store unless it returns false. */
    syncWith(stores: Store[], callback: () => unknown) {
        this.waitFor(...stores)

        const sync = () => {
            if (callback() !== false) this.emitChange()
        }
        for (const store of stores) store.addChangeListener(sync)
    }

    mustEmitChanges() {}

    emitChange() {
        this._version++
        this._changeCallbacks.invokeAll()
        this._reactChangeCallbacks.invokeAll()
    }

    addChangeListener(listener: Listener) {
        this._changeCallbacks.add(listener)
    }

    removeChangeListener(listener: Listener) {
        this._changeCallbacks.remove(listener)
    }

    addConditionalChangeListener(listener: Listener, preemptive?: boolean) {
        this._changeCallbacks.addConditional(listener, preemptive)
    }

    addReactChangeListener(listener: Listener) {
        this._reactChangeCallbacks.add(listener)
    }

    removeReactChangeListener(listener: Listener) {
        this._reactChangeCallbacks.remove(listener)
    }
}

/** Makes a store class with a name, the way Discord's stores have one. */
export function namedStore<T extends object>(
    name: string,
    members: T & ThisType<T & Store>,
    handlers: (store: T & Store) => Record<string, Handler> = () => ({}),
): T & Store {
    class Named extends Store {
        static override displayName = name
    }

    // Before the store is made, as the dispatcher asks for the name then
    Object.defineProperty(Named, 'name', { value: name })
    Object.defineProperties(
        Named.prototype,
        Object.getOwnPropertyDescriptors(members),
    )

    const store = new Named() as unknown as T & Store
    store.registerActionHandlers(handlers(store))
    return store
}
