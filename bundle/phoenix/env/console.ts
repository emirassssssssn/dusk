import { hostLog, hostLogDirect, LogLevel } from '../host'

/** Turns a value into the text a console would show, without ever throwing. */
export function describe(value: unknown, depth = 0): string {
    try {
        switch (typeof value) {
            case 'string':
                return depth ? JSON.stringify(value) : value
            case 'function':
                return `[Function ${value.name || 'anonymous'}]`
            case 'object': {
                if (value === null) return 'null'
                if (value instanceof Error)
                    return value.stack
                        ? `${value}\n${value.stack}`
                        : String(value)
                if (depth > 2)
                    return Array.isArray(value) ? '[Array]' : '[Object]'

                if (Array.isArray(value)) {
                    const items = value
                        .slice(0, 50)
                        .map(item => describe(item, depth + 1))
                    if (value.length > 50)
                        items.push(`... ${value.length - 50} more`)
                    return `[${items.join(', ')}]`
                }

                const keys = Object.keys(value as object)
                const parts = keys
                    .slice(0, 50)
                    .map(
                        key =>
                            `${key}: ${describe((value as Record<string, unknown>)[key], depth + 1)}`,
                    )
                if (keys.length > 50) parts.push(`... ${keys.length - 50} more`)
                return `{${parts.join(', ')}}`
            }
            default:
                return String(value)
        }
    } catch {
        return '[unreadable]'
    }
}

export function installConsole(target: Record<string, unknown>) {
    const write =
        (level: number) =>
        (...args: unknown[]) =>
            hostLog(level, args.map(arg => describe(arg)).join(' '))

    const noop = () => {}

    target.console = {
        log: write(LogLevel.Info),
        info: write(LogLevel.Info),
        debug: write(LogLevel.Trace),
        trace: write(LogLevel.Trace),
        warn: write(LogLevel.Warn),
        error: write(LogLevel.Error),
        assert: (condition: unknown, ...args: unknown[]) => {
            if (!condition) write(LogLevel.Error)('Assertion failed:', ...args)
        },
        group: write(LogLevel.Info),
        groupCollapsed: write(LogLevel.Info),
        groupEnd: noop,
        table: write(LogLevel.Info),
        time: noop,
        timeEnd: noop,
        timeLog: noop,
        count: noop,
        dir: write(LogLevel.Info),
    }

    // React Native's own way to the device log. Its console goes through it, and Duskcord writes to it directly.
    target.nativeLoggingHook = (text: unknown, level: unknown) =>
        hostLogDirect(
            typeof level === 'number' ? level : LogLevel.Info,
            String(text),
        )
}
