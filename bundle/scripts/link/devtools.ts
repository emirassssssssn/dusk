import type {
    ComputerMessage,
    DevToolsEnvelope,
    PhoneMessage,
} from './protocol'

/**
 * React DevTools for the linked phone. React DevTools runs on this computer (`npx react-devtools`) and listens on a
 * port that the phone can't reach, so everything goes over the link: this takes the code of DevTools' backend from
 * it, which the phone runs, and then passes the messages between DevTools' window and the phone.
 */

/** Port of React DevTools, unless it was started with another one. */
export const DevToolsPort = 8097

/** What the server of React DevTools puts after the code of its backend, to connect to it at once. */
const ConnectMarker = '\n;var ReactDevToolsBackend'

/** Messages that wait this long go to the phone together. */
export const FlushMs = 16

/** Messages of the phone kept while DevTools' window isn't connected yet. */
export const MaxPending = 50_000

export type RelayState = 'idle' | 'loading' | 'starting' | 'running'

/**
 * What happens, for the terminal:
 * - `waiting`: the backend went to the phone, which starts it.
 * - `started`: DevTools' window shows the phone's app.
 * - `stopped`: by this side, by DevTools' window that closed, by the phone with `text` saying why, or as the link
 *   ended.
 * - `failed`: DevTools couldn't start, `text` says why.
 */
export type RelayEvent =
    | { type: 'waiting' }
    | { type: 'started' }
    | {
          type: 'stopped'
          by: 'computer' | 'window' | 'phone' | 'link'
          text?: string
      }
    | { type: 'failed'; text: string }

/** The parts of a web socket that this uses, as Deno has it. */
export interface SocketLike {
    readonly readyState: number
    send(text: string): void
    close(): void
    onopen: ((event: unknown) => void) | null
    onmessage: ((event: { data: unknown }) => void) | null
    onclose: ((event: unknown) => void) | null
    onerror: ((event: unknown) => void) | null
}

const OpenState = 1

export interface DevToolsRelayOptions {
    /** Sends a message to the phone, in pieces where it is long. Returns `false` when it can't go. */
    send(message: ComputerMessage): boolean
    report(event: RelayEvent): void
    fetch?: (url: string) => Promise<{ ok: boolean; text(): Promise<string> }>
    openSocket?: (url: string) => SocketLike
    host?: string
    flushMs?: number
}

/**
 * The code of the backend, from what the server of React DevTools gives, without what it puts after it to connect,
 * which on the phone would look for DevTools on the phone itself. With the filters of parts that DevTools' window
 * keeps, where it gives them.
 */
export function readBackend(text: string): {
    source: string
    filters?: unknown[]
} {
    const at = text.lastIndexOf(ConnectMarker)
    if (at <= 0)
        throw new Error(
            "That isn't the server of React DevTools, or it is a version that the link doesn't know.",
        )

    const source = text.slice(0, at)
    const match =
        /ReactDevToolsBackend\.initialize\(undefined, undefined, undefined, (.*)\);\n/.exec(
            text.slice(at),
        )
    if (match)
        try {
            const filters: unknown = JSON.parse(match[1]!)
            if (Array.isArray(filters)) return { source, filters }
        } catch {}
    return { source }
}

function readEnvelope(data: unknown): DevToolsEnvelope | undefined {
    if (typeof data !== 'string') return
    try {
        const message: unknown = JSON.parse(data)
        if (
            typeof message === 'object' &&
            message !== null &&
            typeof (message as DevToolsEnvelope).event === 'string'
        )
            return {
                event: (message as DevToolsEnvelope).event,
                payload: (message as DevToolsEnvelope).payload,
            }
    } catch {}
}

export function createDevToolsRelay({
    send,
    report,
    fetch: get = (url: string) => fetch(url),
    openSocket = url => new WebSocket(url) as unknown as SocketLike,
    host = '127.0.0.1',
    flushMs = FlushMs,
}: DevToolsRelayOptions) {
    let state: RelayState = 'idle'
    let port = DevToolsPort
    let socket: SocketLike | undefined
    /** Messages of the phone before DevTools' window connected. */
    let pending: DevToolsEnvelope[] = []
    let toPhone: DevToolsEnvelope[] = []
    let timer: ReturnType<typeof setTimeout> | undefined

    function reset() {
        state = 'idle'
        pending = []
        toPhone = []
        clearTimeout(timer)
        timer = undefined
        const current = socket
        socket = undefined
        if (current)
            try {
                current.onclose = null
                current.close()
            } catch {}
    }

    function flushToPhone() {
        timer = undefined
        if (state !== 'running' || !toPhone.length) return
        const messages = toPhone
        toPhone = []
        if (!send({ type: 'devtools', messages })) {
            reset()
            report({
                type: 'stopped',
                by: 'link',
                text: "Couldn't send to the phone.",
            })
        }
    }

    function toWindow(messages: DevToolsEnvelope[]) {
        if (state === 'running' && socket?.readyState === OpenState) {
            for (const message of messages) socket.send(JSON.stringify(message))
            return
        }
        if (pending.length + messages.length > MaxPending) {
            stop()
            report({
                type: 'failed',
                text: "React DevTools' window didn't connect in time.",
            })
            return
        }
        pending.push(...messages)
    }

    function openWindow() {
        const current = openSocket(`ws://${host}:${port}`)
        socket = current

        current.onopen = () => {
            if (socket !== current) return
            state = 'running'
            const waiting = pending
            pending = []
            toWindow(waiting)
            report({ type: 'started' })
        }
        current.onmessage = event => {
            if (socket !== current) return
            const message = readEnvelope(event.data)
            if (!message) return
            toPhone.push(message)
            timer ??= setTimeout(flushToPhone, flushMs)
        }
        current.onerror = () => {}
        current.onclose = () => {
            if (socket !== current) return
            const wasRunning = state === 'running'
            send({ type: 'devtools-stop' })
            reset()
            report(
                wasRunning
                    ? { type: 'stopped', by: 'window' }
                    : {
                          type: 'failed',
                          text: `Couldn't connect to React DevTools on port ${port}.`,
                      },
            )
        }
    }

    /** Starts React DevTools for the phone. Resolves once the backend went to the phone, or it failed. */
    async function start(at = DevToolsPort) {
        if (state !== 'idle') return false
        state = 'loading'
        port = at

        let backend: ReturnType<typeof readBackend>
        try {
            const response = await get(`http://${host}:${port}/`)
            if (!response.ok)
                throw new Error('Not the server of React DevTools')
            backend = readBackend(await response.text())
        } catch (error) {
            if (state !== 'loading') return false
            reset()
            report({
                type: 'failed',
                text:
                    error instanceof Error &&
                    error.message.startsWith("That isn't")
                        ? error.message
                        : `React DevTools doesn't answer on port ${port}. Start it first: npx react-devtools`,
            })
            return false
        }
        // Stopped, or the link ended, while it loaded
        if (state !== 'loading') return false

        const sent = send({
            type: 'devtools-start',
            backend: backend.source,
            ...(backend.filters ? { filters: backend.filters } : {}),
        })
        if (!sent) {
            reset()
            report({
                type: 'failed',
                text: "Couldn't send React DevTools to the phone.",
            })
            return false
        }

        state = 'starting'
        report({ type: 'waiting' })
        return true
    }

    /** Stops React DevTools. Returns `false` when it didn't run. */
    function stop() {
        if (state === 'idle') return false
        if (state !== 'loading') send({ type: 'devtools-stop' })
        reset()
        return true
    }

    return {
        getState: () => state,
        start,
        stop,
        /** Takes a message of the phone about React DevTools. */
        handle(message: PhoneMessage) {
            if (state === 'idle') return
            if (message.type === 'devtools-state') {
                if (message.state === 'started') {
                    if (state === 'starting' && !socket) openWindow()
                    return
                }
                reset()
                report({ type: 'stopped', by: 'phone', text: message.text })
                return
            }
            if (
                message.type === 'devtools' &&
                state !== 'loading' &&
                Array.isArray(message.messages)
            )
                toWindow(message.messages)
        },
        /** The link ended, which ends React DevTools on the phone too. */
        unlinked() {
            if (state === 'idle') return
            reset()
            report({ type: 'stopped', by: 'link' })
        },
    }
}

export type DevToolsRelay = ReturnType<typeof createDevToolsRelay>
