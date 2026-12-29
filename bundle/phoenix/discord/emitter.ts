import { describe } from '../env/console'
import { hostLog, LogLevel } from '../host'

/**
 * An event emitter of the kind Node has, as far as Discord's code and plugins use it.
 */

type Listener = (...args: any[]) => void

export class EventEmitter {
    private events = new Map<PropertyKey, Listener[]>()
    private max = 10

    private list(event: PropertyKey): Listener[] {
        let list = this.events.get(event)
        if (!list) this.events.set(event, (list = []))
        return list
    }

    addListener(event: PropertyKey, listener: Listener): this {
        this.list(event).push(listener)
        return this
    }

    on(event: PropertyKey, listener: Listener): this {
        return this.addListener(event, listener)
    }

    prependListener(event: PropertyKey, listener: Listener): this {
        this.list(event).unshift(listener)
        return this
    }

    once(event: PropertyKey, listener: Listener): this {
        const wrapper: Listener & { listener?: Listener } = (...args) => {
            this.removeListener(event, wrapper)
            listener(...args)
        }
        wrapper.listener = listener
        return this.addListener(event, wrapper)
    }

    prependOnceListener(event: PropertyKey, listener: Listener): this {
        const wrapper: Listener & { listener?: Listener } = (...args) => {
            this.removeListener(event, wrapper)
            listener(...args)
        }
        wrapper.listener = listener
        return this.prependListener(event, wrapper)
    }

    removeListener(event: PropertyKey, listener: Listener): this {
        const list = this.events.get(event)
        if (!list) return this

        const at = list.findIndex(
            entry =>
                entry === listener ||
                (entry as { listener?: Listener }).listener === listener,
        )
        if (at !== -1) list.splice(at, 1)
        if (!list.length) this.events.delete(event)
        return this
    }

    off(event: PropertyKey, listener: Listener): this {
        return this.removeListener(event, listener)
    }

    removeAllListeners(event?: PropertyKey): this {
        if (event === undefined) this.events.clear()
        else this.events.delete(event)
        return this
    }

    emit(event: PropertyKey, ...args: unknown[]): boolean {
        const list = this.events.get(event)
        if (!list?.length) return false

        for (const listener of [...list])
            try {
                listener(...args)
            } catch (error) {
                hostLog(
                    LogLevel.Error,
                    `A listener of ${String(event)} failed: ${describe(error)}`,
                )
            }
        return true
    }

    listenerCount(event: PropertyKey, listener?: Listener): number {
        const list = this.events.get(event) ?? []
        return listener
            ? list.filter(entry => entry === listener).length
            : list.length
    }

    listeners(event: PropertyKey): Listener[] {
        return (this.events.get(event) ?? []).map(
            entry => (entry as { listener?: Listener }).listener ?? entry,
        )
    }

    rawListeners(event: PropertyKey): Listener[] {
        return [...(this.events.get(event) ?? [])]
    }

    eventNames(): PropertyKey[] {
        return [...this.events.keys()]
    }

    setMaxListeners(count: number): this {
        this.max = count
        return this
    }

    getMaxListeners(): number {
        return this.max
    }
}

/** Discord's emitter with typed events. It keeps a plain emitter inside and passes every call on. */
export class TypedEventEmitter {
    emitter = new EventEmitter()

    addListener(event: PropertyKey, listener: Listener): this {
        this.emitter.addListener(event, listener)
        return this
    }

    on(event: PropertyKey, listener: Listener): this {
        this.emitter.on(event, listener)
        return this
    }

    once(event: PropertyKey, listener: Listener): this {
        this.emitter.once(event, listener)
        return this
    }

    removeListener(event: PropertyKey, listener: Listener): this {
        this.emitter.removeListener(event, listener)
        return this
    }

    off(event: PropertyKey, listener: Listener): this {
        this.emitter.off(event, listener)
        return this
    }

    removeAllListeners(event?: PropertyKey): this {
        this.emitter.removeAllListeners(event)
        return this
    }

    emit(event: PropertyKey, ...args: unknown[]): boolean {
        return this.emitter.emit(event, ...args)
    }

    listenerCount(event: PropertyKey, listener?: Listener): number {
        return this.emitter.listenerCount(event, listener)
    }
}
