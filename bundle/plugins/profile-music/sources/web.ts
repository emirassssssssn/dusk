/** Reading from the music services. */

const Timeout = 12_000
/** Answers are a few dozen kilobytes at most. */
const MaxSize = 600_000

const Address = /^https:\/\/([a-z0-9.-]+)(?::443)?(?:[/?#][^\s\\]*)?$/i

/**
 * An address, if it is safe and belongs to one of these sites.
 *
 * Covers and sounds only ever come from the music services themselves.
 */
export function pickUrl(value: unknown, hosts: readonly string[]) {
    if (typeof value !== 'string' || value.length > 600) return
    const host = Address.exec(value)?.[1]?.toLowerCase()
    if (!host) return

    const isKnown = hosts.some(
        known => host === known || host.endsWith(`.${known}`),
    )
    return isKnown ? value : undefined
}

export class WebError extends Error {
    constructor(
        message: string,
        /** What the site answered, if it answered. */
        readonly status?: number,
    ) {
        super(message)
    }
}

/** The text of a page. Sends nothing but the address. */
export async function getText(url: string, signal?: AbortSignal) {
    const stopper = new AbortController()
    const timer = setTimeout(() => stopper.abort(), Timeout)
    const stop = () => stopper.abort()
    signal?.addEventListener('abort', stop)

    try {
        if (signal?.aborted) throw new WebError('Stopped')
        const response = await fetch(url, {
            credentials: 'omit',
            headers: { Accept: 'text/html,application/json;q=0.9' },
            signal: stopper.signal,
        })
        if (!response.ok)
            throw new WebError(
                `The site answered ${response.status}`,
                response.status,
            )

        const text = await response.text()
        if (text.length > MaxSize) throw new WebError('The answer is too long')
        return text
    } finally {
        clearTimeout(timer)
        signal?.removeEventListener('abort', stop)
    }
}

export async function getJson(
    url: string,
    signal?: AbortSignal,
): Promise<unknown> {
    return JSON.parse(await getText(url, signal))
}
