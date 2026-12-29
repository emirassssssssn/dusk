/** React Native's global error handler. */
export type GlobalHandler = (error: unknown, isFatal?: boolean) => void

export interface ErrorUtilsLike {
    getGlobalHandler(): GlobalHandler | undefined
    setGlobalHandler(handler: GlobalHandler): void
}

/**
 * Records fatal errors, then calls the handler that closes the app.
 * Wraps the current handler and every handler set later. Returns a function that stops wrapping new ones.
 */
export function installCrashRecorder(
    utils: ErrorUtilsLike,
    record: (error: unknown) => void,
) {
    let last: { error: unknown } | undefined

    const wrap = (handler: GlobalHandler): GlobalHandler =>
        function recordFatal(this: unknown, error, isFatal) {
            // Handlers set later call the ones before them, which record the same error
            if (isFatal && (!last || last.error !== error)) {
                last = { error }
                try {
                    record(error)
                } catch {}
            }
            return Reflect.apply(handler, this, [error, isFatal])
        }

    const set = utils.setGlobalHandler
    utils.setGlobalHandler = function setGlobalHandler(this: unknown, handler) {
        return Reflect.apply(set, this, [
            typeof handler === 'function' ? wrap(handler) : handler,
        ])
    }

    const current = utils.getGlobalHandler()
    if (typeof current === 'function')
        Reflect.apply(set, utils, [wrap(current)])

    return () => {
        utils.setGlobalHandler = set
    }
}

export function describeError(error: unknown) {
    if (error instanceof Error)
        return { type: error.name || 'Error', message: error.message }
    return { type: typeof error, message: String(error) }
}
