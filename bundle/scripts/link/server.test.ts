import { randomBytes } from 'node:crypto'
import { connect, createServer } from 'node:net'
import { afterEach, describe, expect, test } from 'vitest'
import { createJoiner, isPiece, toFrames } from '../../src/link/pieces'
import {
    createLineSplitter,
    createOpener,
    createSealer,
    deriveKeys,
    LinkProtocol,
    readBytes,
    sameBytes,
} from './protocol'
import { createLinkServer, isLocalPeer, MaxChecks } from './server'
import type { AddressInfo, Socket } from 'node:net'
import type { LinkServerEvent, LinkServerOptions } from './server'

const Code = 'K7QM2XR9HT4P'

/** Lines that a socket gets, to wait for one by one. */
function lineQueue(socket: Socket) {
    const lines: string[] = []
    const waiting: ((line: string | undefined) => void)[] = []
    let ended = false

    const splitter = createLineSplitter(
        line => {
            const next = waiting.shift()
            if (next) next(line)
            else lines.push(line)
        },
        () => {},
    )
    socket.on('data', chunk =>
        splitter.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk),
    )
    socket.on('close', () => {
        ended = true
        for (const next of waiting.splice(0)) next(undefined)
    })

    /** The next line, or `undefined` once the socket closed. */
    return () =>
        new Promise<string | undefined>(resolve => {
            if (lines.length) resolve(lines.shift())
            else if (ended) resolve(undefined)
            else waiting.push(resolve)
        })
}

interface PhoneOptions {
    code?: string
    protocol?: number
    /** Sends this in place of the right proof. */
    proof?: Buffer
    /** Waits this long before it sends its proof. */
    proofDelayMs?: number
}

/** The phone's side of the protocol, as the Android loader speaks it. */
async function linkPhone(port: number, options: PhoneOptions = {}) {
    const socket = connect(port, '127.0.0.1')
    await new Promise<void>(resolve => socket.once('connect', () => resolve()))
    const next = lineQueue(socket)
    const write = (line: string) => socket.write(`${line}\n`)

    const phoneNonce = randomBytes(16)
    write(
        JSON.stringify({
            duskcordLink: options.protocol ?? LinkProtocol,
            step: 'hello',
            nonce: phoneNonce.toString('base64'),
        }),
    )

    const challenge = JSON.parse((await next()) ?? 'null')
    if (challenge?.step !== 'challenge') return { socket, challenge, next }

    const keys = deriveKeys(
        options.code ?? Code,
        readBytes(challenge.salt, 16)!,
        phoneNonce,
        readBytes(challenge.nonce, 16)!,
    )
    if (!sameBytes(readBytes(challenge.proof, 32)!, keys.computerProof)) {
        socket.destroy()
        return { socket, challenge, next, wrongComputer: true }
    }

    if (options.proofDelayMs)
        await new Promise(resolve => setTimeout(resolve, options.proofDelayMs))
    write(
        JSON.stringify({
            duskcordLink: LinkProtocol,
            step: 'proof',
            proof: (options.proof ?? keys.phoneProof).toString('base64'),
        }),
    )

    const sealer = createSealer(keys.toComputer)
    const opener = createOpener(keys.toPhone)
    return {
        socket,
        challenge,
        next,
        write,
        send: (message: object) => write(sealer.seal(JSON.stringify(message))),
        async receive() {
            const line = await next()
            return line === undefined
                ? undefined
                : JSON.parse(opener.open(line))
        },
        sealer,
    }
}

const servers: { close(): Promise<void> }[] = []
const sockets: Socket[] = []

afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.destroy()
    await Promise.all(servers.splice(0).map(server => server.close()))
})

async function startServer(options: Partial<LinkServerOptions> = {}) {
    const events: LinkServerEvent[] = []
    const waiting: [(event: LinkServerEvent) => boolean, () => void][] = []
    const server = createLinkServer({
        code: Code,
        name: 'desk',
        ...options,
        onEvent(event) {
            events.push(event)
            for (const entry of [...waiting])
                if (entry[0](event)) {
                    waiting.splice(waiting.indexOf(entry), 1)
                    entry[1]()
                }
        },
    })
    servers.push(server)
    const port = await server.listen(0, '127.0.0.1')

    /** Waits for an event of this type, also one that came already. */
    const event = <T extends LinkServerEvent['type']>(type: T) =>
        new Promise<Extract<LinkServerEvent, { type: T }>>(resolve => {
            const found = events.find(item => item.type === type)
            if (found) return resolve(found as never)
            waiting.push([
                item => item.type === type,
                () =>
                    resolve(
                        events.findLast(item => item.type === type) as never,
                    ),
            ])
        })

    return { server, port, events, event }
}

async function phone(port: number, options?: PhoneOptions) {
    const linked = await linkPhone(port, options)
    sockets.push(linked.socket)
    return linked
}

describe('the link server', () => {
    test('links a phone that knows the code, and passes messages both ways', async () => {
        const { server, port, event } = await startServer()
        const linked = await phone(port)

        expect(await linked.receive!()).toEqual({
            type: 'welcome',
            name: 'desk',
        })
        expect((await event('linked')).address).toMatch(/^127\.0\.0\.1:\d+$/)
        expect(server.isLinked()).toBe(true)

        linked.send!({
            type: 'info',
            app: 'Duskcord',
            version: '1.16.0',
            discord: '360.9',
            system: 'Android 16',
        })
        expect((await event('message')).message).toMatchObject({
            type: 'info',
            version: '1.16.0',
        })

        expect(server.send({ type: 'run', id: 1, code: '1 + 1' })).toBe(true)
        expect(await linked.receive!()).toEqual({
            type: 'run',
            id: 1,
            code: '1 + 1',
        })
    })

    test('a phone with another code sees a wrong proof, and leaves', async () => {
        const { server, port, event } = await startServer()
        const linked = await phone(port, { code: 'K7QM2XR9HT4Q' })

        expect(linked.wrongComputer).toBe(true)
        expect((await event('refused')).reason).toBe('left')
        expect(server.isLinked()).toBe(false)
    })

    test('refuses a phone that proves another code', async () => {
        const { port, event } = await startServer()
        const linked = await phone(port, { proof: randomBytes(32) })

        expect((await event('refused')).reason).toBe('wrong-code')
        expect(await linked.next()).toBeUndefined()
    })

    test('links one phone at a time', async () => {
        const { port, event } = await startServer()
        const first = await phone(port)
        await first.receive!()

        const second = await phone(port)
        expect(second.challenge).toEqual({
            duskcordLink: LinkProtocol,
            step: 'busy',
        })
        expect((await event('refused')).reason).toBe('busy')
    })

    test('tells a phone of another version', async () => {
        const { port, event } = await startServer()
        const linked = await phone(port, { protocol: 2 })

        expect(linked.challenge).toEqual({
            duskcordLink: LinkProtocol,
            step: 'unsupported',
        })
        expect((await event('refused')).reason).toBe('unsupported')
    })

    test('refuses what is not part of the protocol', async () => {
        const { port, event } = await startServer()
        const socket = connect(port, '127.0.0.1')
        sockets.push(socket)
        socket.write('GET / HTTP/1.1\r\n\r\n')

        expect((await event('refused')).reason).toBe('protocol')
    })

    test('refuses a line that is too long', async () => {
        const { port, event } = await startServer()
        const socket = connect(port, '127.0.0.1')
        sockets.push(socket)
        socket.write(Buffer.alloc(3 * 1024 * 1024, 0x61))

        expect((await event('refused')).reason).toBe('protocol')
    })

    test('ends the link at a frame that was changed', async () => {
        const { server, port, event } = await startServer()
        const linked = await phone(port)
        await linked.receive!()

        const frame = Buffer.from(
            linked.sealer!.seal('{"type":"ping"}'),
            'base64',
        )
        frame[0]! ^= 1
        linked.write!(frame.toString('base64'))

        expect((await event('unlinked')).reason).toBe('protocol')
        expect(server.isLinked()).toBe(false)
    })

    test('ends the link at a frame sent twice', async () => {
        const { port, event } = await startServer()
        const linked = await phone(port)
        await linked.receive!()

        const frame = linked.sealer!.seal('{"type":"ping"}')
        linked.write!(frame)
        linked.write!(frame)

        expect((await event('unlinked')).reason).toBe('protocol')
    })

    test('pings the phone, and ends a link that went silent', async () => {
        // A silence much longer than a ping, so that a busy computer still pings first
        const { port, event } = await startServer({
            pingIntervalMs: 20,
            silenceLimitMs: 400,
        })
        const linked = await phone(port)
        await linked.receive!()

        expect(await linked.receive!()).toEqual({ type: 'ping' })
        expect((await event('unlinked')).reason).toBe('lost')
    })

    test('counts the silence from the link, however long the check took', async () => {
        const { port, event } = await startServer({
            pingIntervalMs: 20,
            silenceLimitMs: 300,
        })
        // A check that takes longer than the silence that ends a link
        const linked = await phone(port, { proofDelayMs: 400 })
        await linked.receive!()

        expect(await linked.receive!()).toEqual({ type: 'ping' })
        expect((await event('unlinked')).reason).toBe('lost')
    })

    test('hears when the phone closes the link', async () => {
        const { port, event } = await startServer()
        const linked = await phone(port)
        await linked.receive!()
        linked.socket.end()

        expect((await event('unlinked')).reason).toBe('phone')
    })

    test('a new code is for the next phone', async () => {
        const { server, port, event } = await startServer()
        server.setCode('ABCDEFGHJKMN')

        const old = await phone(port)
        expect(old.wrongComputer).toBe(true)
        await event('refused')

        const linked = await phone(port, { code: 'ABCDEFGHJKMN' })
        expect(await linked.receive!()).toEqual({
            type: 'welcome',
            name: 'desk',
        })
    })

    test("refuses a phone that doesn't finish the check in time", async () => {
        const { port, event } = await startServer({ handshakeTimeoutMs: 50 })
        const socket = connect(port, '127.0.0.1')
        sockets.push(socket)

        expect((await event('refused')).reason).toBe('timeout')
    })

    test('sends nothing without a phone, or past the longest message', async () => {
        const { server, port } = await startServer()
        expect(server.send({ type: 'ping' })).toBe(false)

        const linked = await phone(port)
        await linked.receive!()
        expect(
            server.send({ type: 'run', id: 1, code: 'x'.repeat(1024 * 1024) }),
        ).toBe(false)
    })

    test('sends a long message in pieces where it may, which join to it', async () => {
        const { server, port } = await startServer()
        const linked = await phone(port)
        await linked.receive!()

        const script = 's'.repeat(1_500_000)
        const message = {
            type: 'plugin',
            manifest: { id: 'a.b' },
            script,
        } as const
        expect(server.send(message, true)).toBe(true)

        const joiner = createJoiner()
        let whole: string | undefined
        let frames = 0
        while (whole === undefined) {
            const piece = await linked.receive!()
            expect(isPiece(piece)).toBe(true)
            frames++
            whole = joiner.take(piece)
        }
        expect(frames).toBe(2)
        expect(JSON.parse(whole)).toEqual(message)

        // The link goes on
        expect(server.send({ type: 'run', id: 2, code: '2' })).toBe(true)
        expect(await linked.receive!()).toEqual({
            type: 'run',
            id: 2,
            code: '2',
        })
    })

    test('joins a message of the phone that came in pieces', async () => {
        const { port, events, event } = await startServer()
        const linked = await phone(port)
        await linked.receive!()

        const message = {
            type: 'devtools',
            messages: [{ event: 'operations', payload: 'p'.repeat(1_200_000) }],
        }
        for (const frame of toFrames(JSON.stringify(message), 9))
            linked.write!(linked.sealer!.seal(frame))
        linked.send!({ type: 'logs', lines: [] })

        await event('message')
        await new Promise(resolve => setTimeout(resolve, 50))
        const messages = events
            .filter(item => item.type === 'message')
            .map(item => (item as { message: unknown }).message)
        expect(messages).toEqual([message, { type: 'logs', lines: [] }])
    })

    test('drops pieces of the phone that do not fit together, and keeps the link', async () => {
        const { server, port, events } = await startServer()
        const linked = await phone(port)
        await linked.receive!()

        const frames = toFrames(
            JSON.stringify({
                type: 'devtools',
                messages: [{ event: 'x', payload: 'q'.repeat(1_200_000) }],
            }),
            3,
        )
        // The second piece alone, then one that holds no JSON
        linked.write!(linked.sealer!.seal(frames[1]!))
        linked.write!(
            linked.sealer!.seal(
                JSON.stringify({
                    type: 'part',
                    id: 4,
                    index: 0,
                    count: 1,
                    text: '{broken',
                }),
            ),
        )
        linked.send!({ type: 'logs', lines: [] })
        await new Promise(resolve => setTimeout(resolve, 100))

        expect(server.isLinked()).toBe(true)
        expect(
            events
                .filter(item => item.type === 'message')
                .map(item => (item as { message: unknown }).message),
        ).toEqual([{ type: 'logs', lines: [] }])
    })

    test('sends away what connects from outside of the own network, before the check', async () => {
        const seen: (string | undefined)[] = []
        const { server, port, event, events } = await startServer({
            isAllowed: address => {
                seen.push(address)
                return false
            },
        })
        const socket = connect(port, '127.0.0.1')
        sockets.push(socket)

        const refused = await event('refused')
        expect(refused.reason).toBe('not-local')
        expect(refused.address).toMatch(/^127\.0\.0\.1:\d+$/)
        expect(seen[0]).toBe('127.0.0.1')
        expect(server.isLinked()).toBe(false)
        expect(events).toHaveLength(1)
    })

    test(`takes ${MaxChecks} phones in the check at once`, async () => {
        const { port, event, events } = await startServer()
        const waiting: Socket[] = []
        for (let index = 0; index < MaxChecks; index++) {
            const socket = connect(port, '127.0.0.1')
            sockets.push(socket)
            waiting.push(socket)
            await new Promise(resolve => socket.once('connect', resolve))
        }
        // Each one reached the server
        await new Promise(resolve => setTimeout(resolve, 50))

        const extra = connect(port, '127.0.0.1')
        sockets.push(extra)
        expect((await event('refused')).reason).toBe('crowded')

        // Room again once one leaves
        waiting[0]!.destroy()
        await new Promise(resolve => setTimeout(resolve, 50))
        const linked = await phone(port)
        expect(await linked.receive!()).toEqual({
            type: 'welcome',
            name: 'desk',
        })
        expect(
            events
                .filter(item => item.type === 'refused')
                .map(item => item.reason),
        ).toEqual(['crowded', 'protocol'])
    })

    test('listens on IPv4 and, where the computer has it, IPv6', async () => {
        const events: LinkServerEvent[] = []
        const server = createLinkServer({
            code: Code,
            name: 'desk',
            onEvent: event => events.push(event),
        })
        servers.push(server)
        const port = await server.listen(0)

        // Whether this computer takes IPv6 next to IPv4 on one port. Deno on Linux and macOS can't, as their
        // IPv6 sockets take IPv4 too unless told not to, and Deno doesn't pass that on
        const hasIpv6 = await canListenOnBoth()
        expect(server.listensOnIpv6()).toBe(hasIpv6)

        const hosts = hasIpv6 ? ['127.0.0.1', '::1'] : ['127.0.0.1']
        for (const host of hosts) {
            const socket = connect(port, host)
            sockets.push(socket)
            await new Promise<void>((resolve, reject) => {
                socket.once('connect', () => resolve())
                socket.once('error', reject)
            })
            socket.destroy()
        }

        // An IPv6 address shows in brackets, so that its port reads apart
        await new Promise(resolve => setTimeout(resolve, 100))
        const addresses = events.map(event =>
            event.type === 'refused' ? event.address : '',
        )
        expect(addresses[0]).toMatch(/^127\.0\.0\.1:\d+$/)
        if (hasIpv6) expect(addresses[1]).toMatch(/^\[::1\]:\d+$/)
    })
})

/** Whether a server for IPv6 alone can listen on the port of a server for IPv4, as the link server does. */
async function canListenOnBoth() {
    const ipv4 = createServer()
    const ipv6 = createServer()
    try {
        const port = await new Promise<number>((resolve, reject) => {
            ipv4.once('error', reject)
            ipv4.listen(0, '0.0.0.0', () =>
                resolve((ipv4.address() as AddressInfo).port),
            )
        })
        return await new Promise<boolean>(resolve => {
            ipv6.once('error', () => resolve(false))
            ipv6.listen({ port, host: '::', ipv6Only: true }, () =>
                resolve(true),
            )
        })
    } finally {
        ipv6.close()
        ipv4.close()
    }
}

describe('isLocalPeer', () => {
    test('takes the computer itself and the own network', () => {
        for (const address of [
            '127.0.0.1',
            '10.1.2.3',
            '172.16.0.9',
            '172.31.255.1',
            '192.168.1.5',
            '169.254.3.4',
            '::ffff:192.168.1.5',
            '::ffff:127.0.0.1',
            '::1',
            'fd12:3456::5',
            'fcff::1',
            'FE80::1',
            'febf::1',
        ])
            expect(isLocalPeer(address)).toBe(true)
    })

    test('sends away everything else', () => {
        for (const address of [
            undefined,
            '',
            '8.8.8.8',
            '100.64.0.1',
            '172.32.0.1',
            '192.169.0.1',
            '::ffff:8.8.8.8',
            '2001:db8::1',
            'fc::1',
            'fd0::1',
            'fec0::1',
            '::',
        ])
            expect(isLocalPeer(address)).toBe(false)
    })
})
