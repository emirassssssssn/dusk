import type { LogLevel } from './buffer'

/** React Native's native logger. Levels: 0 trace, 1 info, 2 warn, 3 error. */
export type LoggingHook = (message: string, level: number) => void

export interface HookTarget {
    nativeLoggingHook?: LoggingHook
}

/** Level of an entry, from a level of React Native's logger. */
export function levelOfHook(level: number): LogLevel {
    if (level >= 3) return 'error'
    if (level === 2) return 'warn'
    if (level === 1) return 'info'
    return 'debug'
}

/**
 * Sends every call of `nativeLoggingHook` to `record` first, also after something sets another hook.
 * React Native's console reads the hook at each call, so console logs pass here too.
 *
 * @returns A function that puts the hook back as it was set last.
 */
export function installHookCapture(
    target: HookTarget,
    record: (message: string, level: number) => void,
) {
    // The hook found here. Calls from inside a call go straight to it, so a hook set later
    // that calls the one before it can't make a loop.
    const first = target.nativeLoggingHook
    let hook = first
    let active = false

    function nativeLoggingHook(message: string, level: number) {
        if (active) {
            if (typeof first === 'function') first(message, level)
            return
        }

        active = true
        try {
            try {
                record(String(message), level)
            } catch {}
            if (typeof hook === 'function') hook(message, level)
        } finally {
            active = false
        }
    }

    try {
        Object.defineProperty(target, 'nativeLoggingHook', {
            configurable: true,
            enumerable: true,
            get: () => nativeLoggingHook,
            set(value: LoggingHook) {
                if (value !== nativeLoggingHook) hook = value
            },
        })
    } catch {
        // A property that can't be redefined is set once
        try {
            target.nativeLoggingHook = nativeLoggingHook
        } catch {}
    }

    return () => {
        try {
            Object.defineProperty(target, 'nativeLoggingHook', {
                configurable: true,
                enumerable: true,
                writable: true,
                value: hook,
            })
        } catch {}
    }
}

/** Methods of Discord's `Logger`, with the level of each. */
const LoggerLevels: Record<string, LogLevel> = {
    log: 'info',
    logDangerously: 'info',
    info: 'info',
    warn: 'warn',
    error: 'error',
    verbose: 'debug',
    verboseDangerously: 'debug',
    trace: 'debug',
}

/** Discord's names for logs that can hold personal data. */
const PrivateMethods = new Set(['logDangerously', 'verboseDangerously'])

/**
 * Sends each call of a logger's methods to `record` first.
 * Discord's `Logger` sets its methods on each instance, so the instance is changed and not the class.
 * Its methods don't call each other, so a call is recorded once.
 */
export function wrapLogger<T extends object>(
    logger: T,
    record: (level: LogLevel, args: unknown[], isPrivate: boolean) => void,
) {
    const methods = logger as Record<string, unknown>

    for (const [name, level] of Object.entries(LoggerLevels)) {
        const method = methods[name]
        if (typeof method !== 'function') continue
        const isPrivate = PrivateMethods.has(name)

        try {
            methods[name] = function logged(this: unknown, ...args: unknown[]) {
                try {
                    record(level, args, isPrivate)
                } catch {}
                return Reflect.apply(method, this, args)
            }
        } catch {}
    }

    return logger
}
