import { formatError, formatResult } from './format'

/** Time that a promise of the code may take, before the computer hears that it didn't settle. */
export const RunTimeoutMs = 30_000

const SourceUrl = '\n//# sourceURL=Duskcord:Link'

export interface RunResult {
    ok: boolean
    text: string
    /** Time the code took, with the wait for its promise. */
    ms: number
}

/**
 * Makes a function from code typed on the computer: as one expression first, so that `1 + 1` gives 2, then as
 * statements, which give what they `return`. Code with `await` runs in an async function.
 */
export function compile(code: string, names: readonly string[]) {
    const isAsync = /\bawait\b/.test(code)
    const wrap = (body: string) =>
        (isAsync ? `return (async () => {${body}\n})()` : body) + SourceUrl

    try {
        return new Function(...names, wrap(`return (${code}\n)`))
    } catch (error) {
        if (!(error instanceof SyntaxError)) throw error
    }
    return new Function(...names, wrap(code))
}

/** Waits for a promise, up to a time. */
function settle(promise: Promise<unknown>, timeoutMs: number) {
    return new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(
            () => reject(new TimeoutError(timeoutMs)),
            timeoutMs,
        )
        promise.then(
            value => {
                clearTimeout(timer)
                resolve(value)
            },
            error => {
                clearTimeout(timer)
                reject(error)
            },
        )
    })
}

export class TimeoutError extends Error {
    constructor(ms: number) {
        super(
            `The promise didn't settle in ${ms / 1000} seconds. It may still settle later.`,
        )
        this.name = 'TimeoutError'
    }
}

/**
 * Runs code from the computer with `scope` as its variables, and waits for a promise that it gives. Never throws:
 * an error comes back as text, with its stack.
 */
export async function runCode(
    code: string,
    scope: Record<string, unknown>,
    timeoutMs = RunTimeoutMs,
): Promise<RunResult> {
    const started = Date.now()
    try {
        const run = compile(code, Object.keys(scope))
        let value = run(...Object.values(scope))
        if (value instanceof Promise) value = await settle(value, timeoutMs)
        return { ok: true, text: formatResult(value), ms: Date.now() - started }
    } catch (error) {
        return {
            ok: false,
            text:
                error instanceof TimeoutError
                    ? error.message
                    : formatError(error),
            ms: Date.now() - started,
        }
    }
}
