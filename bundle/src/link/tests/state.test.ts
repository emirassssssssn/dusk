import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createJoiner, isPiece, toFrames } from '../pieces'
import { createLink } from '../state'
import type {
    LinkFeature,
    LinkFeatures,
    LinkNative,
    NativeSnapshot,
    SendToComputer,
} from '../state'

function fakeNative() {
    let snapshot: NativeSnapshot = { state: 'idle' }
    const listeners = new Set<() => void>()

    const native = {
        connect: vi.fn(
            (_address: string, _code: string): string | null => null,
        ),
        relink: vi.fn(() => true),
        // Messages and the restart are read once, as in the loader
        take: vi.fn(() => {
            const taken = snapshot
            snapshot = {
                ...snapshot,
                messages: undefined,
                restarted: undefined,
            }
            return taken
        }),
        send: vi.fn((_texts: string[]) => true),
        close: vi.fn(),
        listen: vi.fn((callback: () => void) => {
            listeners.add(callback)
            return () => void listeners.delete(callback)
        }),
    } satisfies LinkNative

    return {
        native,
        listeners,
        set(next: NativeSnapshot) {
            snapshot = next
        },
        signal() {
            for (const listener of [...listeners]) listener()
        },
        sent: () =>
            native.send.mock.calls.flatMap(([texts]) =>
                texts.map(text => JSON.parse(text)),
            ),
    }
}

function setup(features?: LinkFeatures) {
    const fake = fakeNative()
    const stream = { start: vi.fn(), stop: vi.fn() }
    let sendLines: ((lines: never[]) => boolean) | undefined
    const run = vi.fn(async (code: string) => ({
        ok: true,
        text: `ran ${code}`,
        ms: 3,
    }))
    const link = createLink({
        native: fake.native,
        run,
        info: () => ({
            type: 'info',
            app: 'Duskcord',
            version: '1.16.0',
            discord: '360.9',
            system: 'Android 16 (SDK 36)',
            features: ['parts', 'devtools', 'plugins'],
        }),
        logs: send => {
            sendLines = send
            return stream
        },
        pollMs: 1000,
        features,
    })
    return { ...fake, link, run, stream, sendLines: () => sendLines }
}

const linked: NativeSnapshot = {
    state: 'linked',
    address: '192.168.1.20:4041',
    computer: 'desk',
    since: 1234,
    canRelink: true,
}

beforeEach(() => {
    vi.useFakeTimers()
})

afterEach(() => {
    vi.useRealTimers()
})

describe('createLink', () => {
    test('starts nothing when the loader refuses the address or the code', () => {
        const { link, native } = setup()
        native.connect.mockReturnValue('not-local')

        expect(link.connect('8.8.8.8', 'K7QM2XR9HT4P')).toBe('not-local')
        expect(native.listen).not.toHaveBeenCalled()
        expect(link.getStatus()).toEqual({ state: 'idle', canRelink: false })
    })

    test('says that the loader has no link, when it is too old', () => {
        const { link, native } = setup()
        native.connect.mockImplementation(() => {
            throw new Error('Call failed: no such method')
        })
        expect(link.connect('192.168.1.20', 'K7QM2XR9HT4P')).toBe('no-loader')

        native.relink.mockImplementation(() => {
            throw new Error('Call failed: no such method')
        })
        expect(link.relink()).toBe(false)
        expect(native.listen).not.toHaveBeenCalled()
    })

    test('follows the link from connecting to linked', () => {
        const { link, native, set, signal, stream } = setup()
        set({ state: 'connecting', address: '192.168.1.20:4041' })

        expect(link.connect('192.168.1.20', 'K7QM2XR9HT4P')).toBeUndefined()
        expect(native.connect).toHaveBeenCalledWith(
            '192.168.1.20',
            'K7QM2XR9HT4P',
        )
        expect(link.getStatus()).toEqual({
            state: 'connecting',
            address: '192.168.1.20:4041',
        })

        set({ state: 'checking', address: '192.168.1.20:4041' })
        signal()
        expect(link.getStatus().state).toBe('checking')

        // Nothing goes to the computer before the link stands
        expect(native.send).not.toHaveBeenCalled()
        expect(stream.start).not.toHaveBeenCalled()

        set(linked)
        signal()
        expect(link.getStatus()).toEqual({
            state: 'linked',
            address: '192.168.1.20:4041',
            computer: 'desk',
            since: 1234,
        })
    })

    test('tells about the app first, then streams the console', () => {
        const { link, set, sent, stream, sendLines } = setup()
        set(linked)
        link.connect('192.168.1.20', 'K7QM2XR9HT4P')

        expect(sent()).toEqual([
            {
                type: 'info',
                app: 'Duskcord',
                version: '1.16.0',
                discord: '360.9',
                system: 'Android 16 (SDK 36)',
                features: ['parts', 'devtools', 'plugins'],
            },
        ])
        expect(stream.start).toHaveBeenCalledOnce()

        sendLines()!([])
        expect(sent().at(-1)).toEqual({ type: 'logs', lines: [] })

        // Once for a link, also when it is read again
        vi.advanceTimersByTime(3000)
        expect(stream.start).toHaveBeenCalledOnce()
        expect(sent().filter(message => message.type === 'info')).toHaveLength(
            1,
        )
    })

    test('runs code from the computer and sends back the result', async () => {
        const { link, run, set, signal, sent } = setup()
        set(linked)
        link.connect('192.168.1.20', 'K7QM2XR9HT4P')
        const changed = vi.fn()
        link.subscribe(changed)

        set({
            ...linked,
            messages: [
                '{"type":"run","id":1,"code":"1 + 1"}',
                '{"type":"ping"}',
                'not json',
                '{"type":"run","id":2,"code":"2 + 2"}',
            ],
        })
        signal()
        await vi.advanceTimersByTimeAsync(0)

        expect(run.mock.calls.map(([code]) => code)).toEqual(['1 + 1', '2 + 2'])
        expect(sent().filter(message => message.type === 'result')).toEqual([
            { type: 'result', id: 1, ok: true, text: 'ran 1 + 1', ms: 3 },
            { type: 'result', id: 2, ok: true, text: 'ran 2 + 2', ms: 3 },
        ])
        expect(link.getRuns()).toBe(2)
        expect(changed).toHaveBeenCalledTimes(2)

        // Each message once
        signal()
        await vi.advanceTimersByTimeAsync(0)
        expect(run).toHaveBeenCalledTimes(2)
    })

    test('reads the link once a second without a sign', () => {
        const { link, native, set } = setup()
        set({ state: 'connecting', address: '192.168.1.20:4041' })
        link.connect('192.168.1.20', 'K7QM2XR9HT4P')
        const reads = native.take.mock.calls.length

        set(linked)
        vi.advanceTimersByTime(999)
        expect(link.getStatus().state).toBe('connecting')
        vi.advanceTimersByTime(1)
        expect(native.take.mock.calls.length).toBe(reads + 1)
        expect(link.getStatus().state).toBe('linked')
    })

    test('stops reading when the link ends, and keeps why', () => {
        const { link, native, set, signal, listeners, stream } = setup()
        set(linked)
        link.connect('192.168.1.20', 'K7QM2XR9HT4P')
        expect(listeners.size).toBe(1)

        set({
            state: 'closed',
            address: '192.168.1.20:4041',
            error: 'lost',
            detail: 'SocketTimeoutException',
            canRelink: true,
        })
        signal()

        expect(link.getStatus()).toEqual({
            state: 'closed',
            address: '192.168.1.20:4041',
            error: 'lost',
            detail: 'SocketTimeoutException',
            canRelink: true,
        })
        expect(stream.stop).toHaveBeenCalledOnce()
        expect(listeners.size).toBe(0)

        const reads = native.take.mock.calls.length
        vi.advanceTimersByTime(5000)
        expect(native.take.mock.calls.length).toBe(reads)
    })

    test('tells the subscribers only about changes', () => {
        const { link, set, signal } = setup()
        const changed = vi.fn()
        link.subscribe(changed)
        set(linked)
        link.connect('192.168.1.20', 'K7QM2XR9HT4P')
        expect(changed).toHaveBeenCalledOnce()

        signal()
        vi.advanceTimersByTime(3000)
        expect(changed).toHaveBeenCalledOnce()
    })

    test('a subscriber that throws keeps the others', () => {
        const { link, set } = setup()
        const other = vi.fn()
        link.subscribe(() => {
            throw new Error('broken')
        })
        link.subscribe(other)
        set(linked)
        link.connect('192.168.1.20', 'K7QM2XR9HT4P')
        expect(other).toHaveBeenCalledOnce()
    })

    test('a subscriber that leaves hears nothing more', () => {
        const { link, set } = setup()
        const changed = vi.fn()
        const leave = link.subscribe(changed)
        leave()
        set(linked)
        link.connect('192.168.1.20', 'K7QM2XR9HT4P')
        expect(changed).not.toHaveBeenCalled()
    })

    test('ends the link when asked', () => {
        const { link, native, set } = setup()
        set(linked)
        link.connect('192.168.1.20', 'K7QM2XR9HT4P')

        native.close.mockImplementation(() =>
            set({ state: 'closed', address: linked.address, canRelink: true }),
        )
        link.disconnect()

        expect(native.close).toHaveBeenCalledOnce()
        expect(link.getStatus()).toEqual({
            state: 'closed',
            address: linked.address,
            error: undefined,
            detail: undefined,
            canRelink: true,
        })
    })

    test('keeps going when the loader breaks', () => {
        const { link, native, set, signal } = setup()
        native.send.mockImplementation(() => {
            throw new Error('Call failed')
        })
        set(linked)
        expect(() => link.connect('192.168.1.20', 'K7QM2XR9HT4P')).not.toThrow()
        expect(link.getStatus().state).toBe('linked')

        native.take.mockImplementation(() => {
            throw new Error('Call failed')
        })
        native.close.mockImplementation(() => {
            throw new Error('Call failed')
        })
        expect(() => signal()).not.toThrow()
        expect(() => link.disconnect()).not.toThrow()
        expect(link.getStatus().state).toBe('linked')
    })

    test('links again, with a new count of runs', async () => {
        const { link, native, set, signal } = setup()
        set({ ...linked, messages: ['{"type":"run","id":1,"code":"1"}'] })
        link.connect('192.168.1.20', 'K7QM2XR9HT4P')
        await vi.advanceTimersByTimeAsync(0)
        expect(link.getRuns()).toBe(1)

        set({ state: 'closed', address: linked.address, canRelink: true })
        signal()
        set(linked)
        expect(link.relink()).toBe(true)
        expect(native.relink).toHaveBeenCalledOnce()
        expect(link.getRuns()).toBe(0)
        expect(link.getStatus().state).toBe('linked')

        native.relink.mockReturnValue(false)
        expect(link.relink()).toBe(false)
    })

    test('offers to link again after the app started again', () => {
        const { link, set } = setup()
        set({
            state: 'closed',
            address: linked.address,
            error: 'restarted',
            canRelink: true,
            restarted: true,
        })
        expect(link.resume()).toBe(true)
        expect(link.getStatus()).toMatchObject({
            state: 'closed',
            error: 'restarted',
        })

        // Once only
        expect(link.resume()).toBe(false)
    })

    test("doesn't offer it for a link that ended otherwise", () => {
        const { link, set } = setup()
        set({ state: 'closed', error: 'lost', canRelink: true })
        expect(link.resume()).toBe(false)

        // Nothing to link again with
        set({ state: 'closed', error: 'restarted', restarted: true })
        expect(link.resume()).toBe(false)

        set({ state: 'idle' })
        expect(link.resume()).toBe(false)
    })

    test('tells whether the last address and code are kept', () => {
        const { link, set } = setup()
        set({ state: 'closed', address: linked.address, error: 'lost' })
        link.resume()
        expect(link.getStatus()).toMatchObject({
            state: 'closed',
            canRelink: false,
        })

        set({ state: 'idle', canRelink: true })
        link.resume()
        expect(link.getStatus()).toEqual({ state: 'idle', canRelink: true })
    })

    test('reads a link that this JS found active', () => {
        const { link, native, set } = setup()
        set(linked)
        expect(link.resume()).toBe(false)
        expect(native.listen).toHaveBeenCalledOnce()
        expect(link.getStatus().state).toBe('linked')
    })
})

/** A feature that keeps what it was given. */
function fakeFeature() {
    const made: { send: SendToComputer; feature: LinkFeature }[] = []
    const make = vi.fn((send: SendToComputer) => {
        const feature = { handle: vi.fn(), stop: vi.fn() }
        made.push({ send, feature })
        return feature
    })
    return { make, made }
}

describe('features of the link', () => {
    test('hands the messages of a feature to it, made once for a link', () => {
        const devtools = fakeFeature()
        const plugins = fakeFeature()
        const { link, set, signal } = setup({
            devtools: devtools.make,
            plugins: plugins.make,
        })
        set(linked)
        link.connect('192.168.1.20', 'K7QM2XR9HT4P')
        expect(devtools.make).not.toHaveBeenCalled()

        set({
            ...linked,
            messages: [
                '{"type":"devtools-start","backend":"code","filters":[]}',
                '{"type":"devtools","messages":[{"event":"x","payload":1}]}',
                '{"type":"plugin","manifest":{"id":"a"},"script":"({})"}',
                '{"type":"devtools-stop"}',
                '{"type":"plugin-stop","id":"a"}',
            ],
        })
        signal()

        expect(devtools.make).toHaveBeenCalledOnce()
        expect(devtools.made[0]!.feature.handle.mock.calls).toEqual([
            [{ type: 'devtools-start', backend: 'code', filters: [] }],
            [{ type: 'devtools', messages: [{ event: 'x', payload: 1 }] }],
            [{ type: 'devtools-stop' }],
        ])
        expect(plugins.make).toHaveBeenCalledOnce()
        expect(plugins.made[0]!.feature.handle.mock.calls).toEqual([
            [{ type: 'plugin', manifest: { id: 'a' }, script: '({})' }],
            [{ type: 'plugin-stop', id: 'a' }],
        ])
    })

    test('leaves out messages of a feature that the app lacks, and broken ones', () => {
        const devtools = fakeFeature()
        const { link, run, set, signal } = setup({ devtools: devtools.make })
        set(linked)
        link.connect('192.168.1.20', 'K7QM2XR9HT4P')

        set({
            ...linked,
            messages: [
                '{"type":"plugin","manifest":{"id":"a"},"script":"({})"}',
                '{"type":"devtools","messages":"no list"}',
                '{"type":"devtools-start"}',
            ],
        })
        signal()

        expect(devtools.make).not.toHaveBeenCalled()
        expect(run).not.toHaveBeenCalled()
    })

    test('stops the features when the link ends, and makes new ones for the next link', () => {
        const devtools = fakeFeature()
        const { link, set, signal } = setup({ devtools: devtools.make })
        set(linked)
        link.connect('192.168.1.20', 'K7QM2XR9HT4P')
        set({ ...linked, messages: ['{"type":"devtools-stop"}'] })
        signal()

        set({ state: 'closed', error: 'lost', canRelink: true })
        signal()
        expect(devtools.made[0]!.feature.stop).toHaveBeenCalledOnce()

        set(linked)
        link.relink()
        set({ ...linked, messages: ['{"type":"devtools-stop"}'] })
        signal()
        expect(devtools.make).toHaveBeenCalledTimes(2)
        expect(devtools.made[0]!.feature.stop).toHaveBeenCalledOnce()
    })

    test('a feature that breaks keeps the link', async () => {
        const { link, run, set, signal } = setup({
            devtools: () => {
                throw new Error('broken')
            },
            plugins: () => ({
                handle() {
                    throw new Error('broken')
                },
                stop() {
                    throw new Error('broken')
                },
            }),
        })
        set(linked)
        link.connect('192.168.1.20', 'K7QM2XR9HT4P')
        set({
            ...linked,
            messages: [
                '{"type":"devtools-stop"}',
                '{"type":"plugin-stop","id":"a"}',
                '{"type":"run","id":1,"code":"1"}',
            ],
        })
        signal()
        await vi.advanceTimersByTimeAsync(0)
        expect(run).toHaveBeenCalledOnce()

        set({ state: 'closed', canRelink: true })
        expect(() => signal()).not.toThrow()
        expect(link.getStatus().state).toBe('closed')
    })

    test('joins a message from the computer that came in pieces', async () => {
        const { link, run, set, signal } = setup()
        set(linked)
        link.connect('192.168.1.20', 'K7QM2XR9HT4P')

        const code = `"${'a'.repeat(20_000)}".length`
        const frames = toFrames(
            JSON.stringify({ type: 'run', id: 1, code }),
            5,
            8192,
        )
        expect(frames.length).toBeGreaterThan(2)

        // The pieces can come in several reads
        set({ ...linked, messages: frames.slice(0, 2) })
        signal()
        expect(run).not.toHaveBeenCalled()
        set({ ...linked, messages: frames.slice(2) })
        signal()
        await vi.advanceTimersByTimeAsync(0)

        expect(run.mock.calls).toEqual([[code]])
    })

    test('drops pieces that do not fit together, and goes on', async () => {
        const { link, run, set, signal } = setup()
        set(linked)
        link.connect('192.168.1.20', 'K7QM2XR9HT4P')

        const frames = toFrames(
            JSON.stringify({ type: 'run', id: 1, code: 'x'.repeat(20_000) }),
            5,
            8192,
        )
        // A piece of a piece is no message either
        const nested = toFrames(JSON.stringify(JSON.parse(frames[0]!)), 6, 1e9)
        set({
            ...linked,
            messages: [
                frames[0]!,
                frames[2]!,
                ...nested,
                '{"type":"run","id":2,"code":"2"}',
            ],
        })
        signal()
        await vi.advanceTimersByTimeAsync(0)

        expect(run.mock.calls).toEqual([['2']])
    })

    test('forgets pieces when the link ends', async () => {
        const { link, run, set, signal } = setup()
        set(linked)
        link.connect('192.168.1.20', 'K7QM2XR9HT4P')
        const frames = toFrames(
            JSON.stringify({ type: 'run', id: 1, code: 'y'.repeat(20_000) }),
            5,
            8192,
        )
        set({ ...linked, messages: frames.slice(0, 1) })
        signal()

        set({ state: 'closed', canRelink: true })
        signal()
        set(linked)
        link.relink()
        set({ ...linked, messages: frames.slice(1) })
        signal()
        await vi.advanceTimersByTimeAsync(0)
        expect(run).not.toHaveBeenCalled()
    })

    test('sends a long message to the computer in pieces', () => {
        const devtools = fakeFeature()
        const { link, native, set, signal } = setup({
            devtools: devtools.make,
        })
        set(linked)
        link.connect('192.168.1.20', 'K7QM2XR9HT4P')
        set({ ...linked, messages: ['{"type":"devtools-stop"}'] })
        signal()

        const payload = 'z'.repeat(1_500_000)
        const send = devtools.made[0]!.send
        expect(
            send({ type: 'devtools', messages: [{ event: 'big', payload }] }),
        ).toBe(true)

        const [texts] = native.send.mock.calls.at(-1)!
        expect(texts.length).toBe(2)
        const joiner = createJoiner()
        let whole: string | undefined
        for (const text of texts) {
            const piece: unknown = JSON.parse(text)
            expect(isPiece(piece)).toBe(true)
            whole = joiner.take(piece as never)
        }
        expect(JSON.parse(whole!)).toEqual({
            type: 'devtools',
            messages: [{ event: 'big', payload }],
        })
    })

    test('says that a message could not go', () => {
        const devtools = fakeFeature()
        const { link, native, set, signal } = setup({
            devtools: devtools.make,
        })
        set(linked)
        link.connect('192.168.1.20', 'K7QM2XR9HT4P')
        set({ ...linked, messages: ['{"type":"devtools-stop"}'] })
        signal()

        native.send.mockReturnValueOnce(false)
        const message = { type: 'devtools', messages: [] } as const
        expect(devtools.made[0]!.send(message)).toBe(false)
        native.send.mockImplementationOnce(() => {
            throw new Error('closed')
        })
        expect(devtools.made[0]!.send(message)).toBe(false)
    })
})
