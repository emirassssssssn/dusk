import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
    createDevToolsRelay,
    DevToolsPort,
    MaxPending,
    readBackend,
} from './devtools'
import type { RelayEvent, SocketLike } from './devtools'
import type { ComputerMessage } from './protocol'

/** What the server of React DevTools answers, with what it puts after the code of its backend. */
const served = (filters = '[{"type":1,"value":7,"isEnabled":true}]') =>
    `(function backend() {})()\n;var ReactDevToolsBackend = typeof ReactDevToolsBackend !== "undefined" ? ReactDevToolsBackend : require("./backend");\nReactDevToolsBackend.initialize(undefined, undefined, undefined, ${filters});\nReactDevToolsBackend.connectToDevTools({port: 8097, host: 'localhost', useHttps: false});`

class FakeSocket implements SocketLike {
    readyState = 0
    sent: string[] = []
    closed = false
    onopen: ((event: unknown) => void) | null = null
    onmessage: ((event: { data: unknown }) => void) | null = null
    onclose: ((event: unknown) => void) | null = null
    onerror: ((event: unknown) => void) | null = null

    constructor(readonly url: string) {}

    send(text: string) {
        this.sent.push(text)
    }
    close() {
        this.closed = true
    }
    open() {
        this.readyState = 1
        this.onopen?.({})
    }
    receive(message: unknown) {
        this.onmessage?.({ data: JSON.stringify(message) })
    }
    end() {
        this.readyState = 3
        this.onclose?.({})
    }
}

function setup(
    answer: () => Promise<{
        ok: boolean
        text(): Promise<string>
    }> = async () => ({
        ok: true,
        text: async () => served(),
    }),
) {
    const sent: ComputerMessage[] = []
    const events: RelayEvent[] = []
    const sockets: FakeSocket[] = []
    const fetch = vi.fn((_url: string) => answer())
    const send = vi.fn((message: ComputerMessage) => {
        sent.push(message)
        return true
    })
    const relay = createDevToolsRelay({
        send,
        report: event => events.push(event),
        fetch,
        openSocket: url => {
            const socket = new FakeSocket(url)
            sockets.push(socket)
            return socket
        },
        flushMs: 16,
    })
    return { relay, sent, events, sockets, fetch, send }
}

/** A relay whose phone started DevTools, with the window of DevTools connected. */
async function running() {
    const app = setup()
    await app.relay.start()
    app.relay.handle({ type: 'devtools-state', state: 'started' })
    app.sockets[0]!.open()
    return app
}

beforeEach(() => {
    vi.useFakeTimers()
})

afterEach(() => {
    vi.useRealTimers()
})

describe('readBackend', () => {
    test('takes the code of the backend without what connects it, and the filters', () => {
        expect(readBackend(served())).toEqual({
            source: '(function backend() {})()',
            filters: [{ type: 1, value: 7, isEnabled: true }],
        })
    })

    test('takes the code without filters that it can not read', () => {
        expect(readBackend(served('[broken'))).toEqual({
            source: '(function backend() {})()',
        })
        expect(readBackend(served('{}'))).toEqual({
            source: '(function backend() {})()',
        })
    })

    test('refuses what is no server of React DevTools', () => {
        expect(() => readBackend('<html>')).toThrow("isn't the server")
        expect(() => readBackend('\n;var ReactDevToolsBackend = 1')).toThrow()
    })
})

describe('starting', () => {
    test('sends the backend to the phone, then connects the window once the phone started it', async () => {
        const app = setup()
        expect(await app.relay.start()).toBe(true)

        expect(app.fetch).toHaveBeenCalledWith(
            `http://127.0.0.1:${DevToolsPort}/`,
        )
        expect(app.sent).toEqual([
            {
                type: 'devtools-start',
                backend: '(function backend() {})()',
                filters: [{ type: 1, value: 7, isEnabled: true }],
            },
        ])
        expect(app.relay.getState()).toBe('starting')
        expect(app.events).toEqual([{ type: 'waiting' }])
        expect(app.sockets).toHaveLength(0)

        app.relay.handle({ type: 'devtools-state', state: 'started' })
        expect(app.sockets[0]!.url).toBe(`ws://127.0.0.1:${DevToolsPort}`)
        app.sockets[0]!.open()
        expect(app.relay.getState()).toBe('running')
        expect(app.events.at(-1)).toEqual({ type: 'started' })
    })

    test('takes another port', async () => {
        const app = setup()
        await app.relay.start(8098)
        expect(app.fetch).toHaveBeenCalledWith('http://127.0.0.1:8098/')
        app.relay.handle({ type: 'devtools-state', state: 'started' })
        expect(app.sockets[0]!.url).toBe('ws://127.0.0.1:8098')
    })

    test('says to start React DevTools when nothing answers', async () => {
        const app = setup(async () => {
            throw new Error('connection refused')
        })
        expect(await app.relay.start()).toBe(false)
        expect(app.events).toEqual([
            {
                type: 'failed',
                text: expect.stringContaining('npx react-devtools'),
            },
        ])
        expect(app.relay.getState()).toBe('idle')
        expect(app.sent).toEqual([])
    })

    test('refuses what is no server of React DevTools', async () => {
        const app = setup(async () => ({
            ok: true,
            text: async () => '<html>',
        }))
        expect(await app.relay.start()).toBe(false)
        expect(app.events).toEqual([
            {
                type: 'failed',
                text: expect.stringContaining("isn't the server"),
            },
        ])
    })

    test('refuses an answer that is an error', async () => {
        const app = setup(async () => ({
            ok: false,
            text: async () => served(),
        }))
        expect(await app.relay.start()).toBe(false)
        expect(app.events[0]!.type).toBe('failed')
    })

    test('says so when the backend can not go to the phone', async () => {
        const app = setup()
        app.send.mockReturnValue(false)
        expect(await app.relay.start()).toBe(false)
        expect(app.events).toEqual([
            {
                type: 'failed',
                text: "Couldn't send React DevTools to the phone.",
            },
        ])
        expect(app.relay.getState()).toBe('idle')
    })

    test('starts once at a time', async () => {
        const app = setup()
        await app.relay.start()
        expect(await app.relay.start()).toBe(false)
        expect(app.fetch).toHaveBeenCalledOnce()
    })

    test('sends nothing when it was stopped while it loaded', async () => {
        let answer!: (value: { ok: boolean; text(): Promise<string> }) => void
        const app = setup(() => new Promise(resolve => (answer = resolve)))
        const started = app.relay.start()
        expect(app.relay.stop()).toBe(true)
        answer({ ok: true, text: async () => served() })
        expect(await started).toBe(false)
        expect(app.sent).toEqual([])
        expect(app.events).toEqual([])
    })

    test('says why the window could not connect', async () => {
        const app = setup()
        await app.relay.start()
        app.relay.handle({ type: 'devtools-state', state: 'started' })
        app.sockets[0]!.end()
        expect(app.events.at(-1)).toEqual({
            type: 'failed',
            text: `Couldn't connect to React DevTools on port ${DevToolsPort}.`,
        })
        expect(app.sent.at(-1)).toEqual({ type: 'devtools-stop' })
    })
})

describe('messages', () => {
    test('of the phone go to the window, also those from before it connected', async () => {
        const app = setup()
        await app.relay.start()
        app.relay.handle({ type: 'devtools-state', state: 'started' })
        app.relay.handle({
            type: 'devtools',
            messages: [{ event: 'operations', payload: [1] }],
        })
        const socket = app.sockets[0]!
        expect(socket.sent).toEqual([])

        socket.open()
        app.relay.handle({
            type: 'devtools',
            messages: [{ event: 'backendVersion', payload: '8.0.1' }],
        })
        expect(socket.sent.map(text => JSON.parse(text))).toEqual([
            { event: 'operations', payload: [1] },
            { event: 'backendVersion', payload: '8.0.1' },
        ])
    })

    test('of the window go to the phone together', async () => {
        const app = await running()
        const socket = app.sockets[0]!
        socket.receive({ event: 'inspectElement', payload: { id: 1 } })
        socket.receive({ event: 'getOwnersList', payload: { id: 1 } })
        socket.onmessage!({ data: 'not json' })
        socket.onmessage!({ data: JSON.stringify({ payload: 'no event' }) })
        expect(app.sent).toHaveLength(1)

        await vi.advanceTimersByTimeAsync(16)
        expect(app.sent.at(-1)).toEqual({
            type: 'devtools',
            messages: [
                { event: 'inspectElement', payload: { id: 1 } },
                { event: 'getOwnersList', payload: { id: 1 } },
            ],
        })
    })

    test('that can not go to the phone stop it', async () => {
        const app = await running()
        app.send.mockReturnValue(false)
        app.sockets[0]!.receive({ event: 'inspectElement' })
        await vi.advanceTimersByTimeAsync(16)
        expect(app.events.at(-1)).toEqual({
            type: 'stopped',
            by: 'link',
            text: "Couldn't send to the phone.",
        })
        expect(app.sockets[0]!.closed).toBe(true)
        expect(app.relay.getState()).toBe('idle')
    })

    test('stop it when too many of the phone wait for the window', async () => {
        const app = setup()
        await app.relay.start()
        app.relay.handle({ type: 'devtools-state', state: 'started' })
        app.relay.handle({
            type: 'devtools',
            messages: Array.from({ length: MaxPending + 1 }, () => ({
                event: 'x',
            })),
        })
        expect(app.events.at(-1)).toEqual({
            type: 'failed',
            text: "React DevTools' window didn't connect in time.",
        })
        expect(app.relay.getState()).toBe('idle')
    })

    test('that are broken change nothing', async () => {
        const app = await running()
        app.relay.handle({ type: 'devtools', messages: 'no list' } as never)
        expect(app.sockets[0]!.sent).toEqual([])
        expect(app.relay.getState()).toBe('running')
    })
})

describe('stopping', () => {
    test('from here tells the phone and closes the window', async () => {
        const app = await running()
        expect(app.relay.stop()).toBe(true)
        expect(app.sent.at(-1)).toEqual({ type: 'devtools-stop' })
        expect(app.sockets[0]!.closed).toBe(true)
        expect(app.relay.getState()).toBe('idle')
        expect(app.relay.stop()).toBe(false)
    })

    test('when the window closes tells the phone', async () => {
        const app = await running()
        app.sockets[0]!.end()
        expect(app.sent.at(-1)).toEqual({ type: 'devtools-stop' })
        expect(app.events.at(-1)).toEqual({ type: 'stopped', by: 'window' })
    })

    test('by the phone says why, and closes the window', async () => {
        const app = await running()
        app.relay.handle({
            type: 'devtools-state',
            state: 'stopped',
            text: "Duskcord couldn't check a message",
        })
        expect(app.events.at(-1)).toEqual({
            type: 'stopped',
            by: 'phone',
            text: "Duskcord couldn't check a message",
        })
        expect(app.sockets[0]!.closed).toBe(true)
        expect(app.sent.at(-1)!.type).not.toBe('devtools-stop')
    })

    test('with the link', async () => {
        const app = await running()
        app.relay.unlinked()
        expect(app.events.at(-1)).toEqual({ type: 'stopped', by: 'link' })
        expect(app.sockets[0]!.closed).toBe(true)
        expect(app.sent.at(-1)!.type).not.toBe('devtools-stop')
    })

    test('changes nothing when it does not run', () => {
        const app = setup()
        app.relay.unlinked()
        app.relay.handle({ type: 'devtools-state', state: 'stopped' })
        app.relay.handle({ type: 'devtools', messages: [] })
        expect(app.events).toEqual([])
        expect(app.sent).toEqual([])
    })
})
