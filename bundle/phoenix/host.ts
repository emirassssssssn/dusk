/**
 * The way out of the JavaScript engine.
 *
 * Discord's Phoenix client has no JavaScript engine, so Duskcord brings one. The engine starts empty, with one
 * function from the app, `__phoenixHost`. Everything the engine needs from outside goes through it.
 *
 * The app calls back in with `__phoenixPump`, which runs the due timers and the messages that wait.
 */

type HostValue = string | number | null | undefined

declare const __phoenixHost: (
    method: string,
    a?: HostValue,
    b?: HostValue,
) => HostValue

const call = __phoenixHost

/** Levels of React Native's `nativeLoggingHook`. */
export const LogLevel = { Trace: 0, Info: 1, Warn: 2, Error: 3 } as const

/** Sends a line to the app's log, and nowhere else. */
export function hostLogDirect(level: number, text: string) {
    call('log', level, text)
}

/**
 * Writes a line the way React Native does: through `nativeLoggingHook` on the global object. Duskcord's console
 * listens there, so it shows the line too. The layer sets that hook to {@link hostLogDirect}.
 */
export function hostLog(level: number, text: string) {
    const hook = (globalThis as { nativeLoggingHook?: unknown })
        .nativeLoggingHook

    if (typeof hook === 'function') hook(text, level)
    else hostLogDirect(level, text)
}

/** Milliseconds of a clock that never goes back. */
export function hostNow(): number {
    return call('now') as number
}

/** Asks the app to call the pump after this many milliseconds. A new call replaces the one before. */
export function hostWake(ms: number) {
    call('wake', ms)
}

/** Calls a method of Duskcord's bridge and waits for its answer. Both sides are JSON. */
export function hostBridge(payload: string): string {
    return call('bridge', payload) as string
}

/** Starts a method of Duskcord's bridge. The answer comes as a message with this id. */
export function hostBridgeAsync(id: number, payload: string) {
    call('bridgeAsync', id, payload)
}

/** The messages that wait for the engine, as a JSON array, or nothing. */
export function hostMessages(): string | null {
    return (call('messages') as string | null | undefined) ?? null
}

/** Sends changes of the views the engine draws. */
export function hostUi(payload: string) {
    call('ui', payload)
}
