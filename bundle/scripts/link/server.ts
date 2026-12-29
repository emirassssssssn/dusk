import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { createJoiner, isPiece, toFrames } from '../../src/link/pieces'
import {
    createLineSplitter,
    createOpener,
    createSealer,
    deriveKeys,
    LinkProtocol,
    MaxMessageBytes,
    NonceBytes,
    readBytes,
    sameBytes,
} from './protocol'
import type { ListenOptions, Server, Socket } from 'node:net'
import type {
    ComputerMessage,
    HandshakeStep,
    LinkKeys,
    PhoneMessage,
} from './protocol'

/**
 * Why a phone didn't get linked:
 * - `not-local`: it connected from outside of the computer's own network, where no phone links from.
 * - `crowded`: too many phones were in the check at once.
 * - `busy`: another phone is linked.
 * - `unsupported`: it speaks another version of the protocol.
 * - `wrong-code`: it proved another code.
 * - `left`: it went away during the check, which a phone does when the computer's proof doesn't match its code.
 * - `protocol`: it sent something that isn't part of the protocol.
 * - `timeout`: it didn't finish the check in time.
 */
export type RefusalReason =
    | 'not-local'
    | 'crowded'
    | 'busy'
    | 'unsupported'
    | 'wrong-code'
    | 'left'
    | 'protocol'
    | 'timeout'

/**
 * Why a link ended:
 * - `phone`: the phone closed it.
 * - `lost`: nothing came from the phone for too long.
 * - `protocol`: the phone sent a frame that didn't open.
 * - `computer`: this side ended it.
 */
export type UnlinkReason = 'phone' | 'lost' | 'protocol' | 'computer'

export type LinkServerEvent =
    | { type: 'linked'; address: string }
    | { type: 'message'; message: PhoneMessage }
    | { type: 'unlinked'; reason: UnlinkReason }
    | { type: 'refused'; address: string; reason: RefusalReason }

export interface LinkServerOptions {
    /** The code in its normal form, see `normalizeCode`. */
    code: string
    /** Which addresses may start the check. */
    isAllowed?(address: string | undefined): boolean
    /** Name of this computer, for the phone to show. */
    name: string
    onEvent(event: LinkServerEvent): void
    iterations?: number
    handshakeTimeoutMs?: number
    pingIntervalMs?: number
    /** Time without a line from the phone, after which the link counts as lost. */
    silenceLimitMs?: number
}

interface Link {
    socket: Socket
    send(message: ComputerMessage, canSplit: boolean): boolean
    end(reason: UnlinkReason): void
}

/** Phones that may be in the check at once, so that each check, which takes a moment of work, can't pile up. */
export const MaxChecks = 4

/**
 * Whether an address that connected is on the computer's own network or the computer itself, like the addresses
 * that the phone links to. Others are sent away before the check.
 */
export function isLocalPeer(address: string | undefined) {
    if (!address) return false
    const text = address.toLowerCase()

    const ipv4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(
        text,
    )
    if (ipv4) {
        const a = Number(ipv4[1])
        const b = Number(ipv4[2])
        return (
            a === 127 ||
            a === 10 ||
            (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && b === 168) ||
            (a === 169 && b === 254)
        )
    }

    // The computer itself, unique local (fc00::/7) and link-local (fe80::/10)
    return (
        text === '::1' ||
        /^f[cd][0-9a-f]{2}:/.test(text) ||
        /^fe[89ab][0-9a-f]:/.test(text)
    )
}

const formatPeer = (socket: Socket) => {
    const host = socket.remoteAddress ?? '?'
    return host.includes(':')
        ? `[${host}]:${socket.remotePort}`
        : `${host}:${socket.remotePort}`
}

function parseStep(line: string): HandshakeStep | undefined {
    try {
        const step = JSON.parse(line)
        if (
            typeof step === 'object' &&
            step !== null &&
            typeof step.duskcordLink === 'number' &&
            typeof step.step === 'string'
        )
            return step
    } catch {}
}

/** Listens for phones, and links one of them at a time once it proves that it knows the code. */
export function createLinkServer({
    name,
    onEvent,
    iterations,
    handshakeTimeoutMs = 20_000,
    pingIntervalMs = 10_000,
    silenceLimitMs = 35_000,
    isAllowed = isLocalPeer,
    ...options
}: LinkServerOptions) {
    let code = options.code
    let link: Link | undefined
    let checks = 0
    let listensOnIpv6 = false

    function handle(socket: Socket) {
        const address = formatPeer(socket)
        if (!isAllowed(socket.remoteAddress) || checks >= MaxChecks) {
            socket.on('error', () => {})
            socket.destroy()
            onEvent({
                type: 'refused',
                address,
                reason: isAllowed(socket.remoteAddress)
                    ? 'crowded'
                    : 'not-local',
            })
            return
        }

        checks++
        let isChecking = true
        const leaveCheck = () => {
            if (!isChecking) return
            isChecking = false
            checks--
        }

        let stage: 'hello' | 'proof' | 'linked' | 'done' = 'hello'
        let keys: LinkKeys | undefined
        let pinger: ReturnType<typeof setInterval> | undefined
        let lastHeard = Date.now()
        let nextMessageId = 1
        const joiner = createJoiner()

        socket.setNoDelay(true)
        socket.setKeepAlive(true, 10_000)

        const writeStep = (step: HandshakeStep) =>
            socket.write(`${JSON.stringify(step)}\n`)

        function refuse(reason: RefusalReason, answer?: HandshakeStep) {
            if (stage === 'done') return
            stage = 'done'
            leaveCheck()
            clearTimeout(timer)
            splitter.stop()
            if (answer) writeStep(answer)
            socket.end()
            // A peer that never closes its side
            setTimeout(() => socket.destroy(), 2000).unref()
            onEvent({ type: 'refused', address, reason })
        }

        function end(reason: UnlinkReason) {
            if (stage !== 'linked') return
            stage = 'done'
            clearInterval(pinger)
            splitter.stop()
            joiner.reset()
            socket.destroy()
            if (link?.socket === socket) link = undefined
            onEvent({ type: 'unlinked', reason })
        }

        function startLink(keys: LinkKeys) {
            const sealer = createSealer(keys.toPhone)
            const opener = createOpener(keys.toComputer)
            stage = 'linked'
            leaveCheck()
            clearTimeout(timer)

            const send = (message: ComputerMessage, canSplit: boolean) => {
                if (stage !== 'linked') return false
                const text = JSON.stringify(message)

                let frames: string[]
                if (!canSplit)
                    frames =
                        Buffer.byteLength(text) > MaxMessageBytes ? [] : [text]
                else
                    try {
                        frames = toFrames(
                            text,
                            nextMessageId++,
                            MaxMessageBytes,
                        )
                    } catch {
                        frames = []
                    }
                if (!frames.length) return false

                for (const frame of frames)
                    socket.write(`${sealer.seal(frame)}\n`)
                return true
            }

            link = { socket, send, end }
            // The phone just passed the check, so the silence counts from here, however long the check took
            lastHeard = Date.now()
            onLine = line => {
                lastHeard = Date.now()
                let message: PhoneMessage
                try {
                    message = JSON.parse(opener.open(line))
                } catch {
                    end('protocol')
                    return
                }

                if (isPiece(message)) {
                    let whole: string | undefined
                    try {
                        whole = joiner.take(message)
                    } catch {
                        // A message whose pieces don't fit together is dropped, and the link goes on
                        return
                    }
                    if (whole === undefined) return
                    try {
                        message = JSON.parse(whole)
                    } catch {
                        return
                    }
                    if (isPiece(message)) return
                }

                if (message?.type !== 'ping')
                    onEvent({ type: 'message', message })
            }
            pinger = setInterval(() => {
                if (Date.now() - lastHeard > silenceLimitMs) end('lost')
                else send({ type: 'ping' }, false)
            }, pingIntervalMs)

            send({ type: 'welcome', name }, false)
            onEvent({ type: 'linked', address })
        }

        let onLine = (line: string) => {
            const step = parseStep(line)

            if (stage === 'hello') {
                if (step?.step !== 'hello') return refuse('protocol')
                if (step.duskcordLink !== LinkProtocol)
                    return refuse('unsupported', {
                        duskcordLink: LinkProtocol,
                        step: 'unsupported',
                    })
                const phoneNonce = readBytes(step.nonce, NonceBytes)
                if (!phoneNonce) return refuse('protocol')
                if (link)
                    return refuse('busy', {
                        duskcordLink: LinkProtocol,
                        step: 'busy',
                    })

                const salt = randomBytes(16)
                const computerNonce = randomBytes(NonceBytes)
                keys = deriveKeys(
                    code,
                    salt,
                    phoneNonce,
                    computerNonce,
                    iterations,
                )
                stage = 'proof'
                writeStep({
                    duskcordLink: LinkProtocol,
                    step: 'challenge',
                    nonce: computerNonce.toString('base64'),
                    salt: salt.toString('base64'),
                    proof: keys.computerProof.toString('base64'),
                })
                return
            }

            if (stage === 'proof') {
                const proof =
                    step?.step === 'proof'
                        ? readBytes(step.proof, 32)
                        : undefined
                if (!proof || !keys || !sameBytes(proof, keys.phoneProof))
                    return refuse('wrong-code')
                if (link)
                    return refuse('busy', {
                        duskcordLink: LinkProtocol,
                        step: 'busy',
                    })
                startLink(keys)
            }
        }

        const splitter = createLineSplitter(
            line => onLine(line),
            () => (stage === 'linked' ? end('protocol') : refuse('protocol')),
        )
        const timer = setTimeout(() => refuse('timeout'), handshakeTimeoutMs)

        // A string only after setEncoding, which nothing here calls
        socket.on('data', chunk =>
            splitter.push(
                typeof chunk === 'string' ? Buffer.from(chunk) : chunk,
            ),
        )
        socket.on('error', () => {})
        socket.on('close', () => {
            if (stage === 'linked') end('phone')
            else refuse(stage === 'proof' ? 'left' : 'protocol')
        })
    }

    const servers: Server[] = [createServer(handle)]

    function listenOn(server: Server, options: ListenOptions) {
        return new Promise<number>((resolve, reject) => {
            server.once('error', reject)
            server.listen(options, () => {
                server.off('error', reject)
                const bound = server.address()
                resolve(
                    typeof bound === 'object' && bound
                        ? bound.port
                        : (options.port ?? 0),
                )
            })
        })
    }

    return {
        /**
         * Starts to listen, on `host` or else on every address of the computer. Resolves with the port, which
         * differs from `port` for 0.
         */
        async listen(port: number, host?: string) {
            if (host) return listenOn(servers[0]!, { port, host })

            const bound = await listenOn(servers[0]!, { port, host: '0.0.0.0' })
            // IPv6 where the computer has it, on a server of its own, as one for both takes no IPv4 on Windows
            const second = createServer(handle)
            try {
                await listenOn(second, {
                    port: bound,
                    host: '::',
                    ipv6Only: true,
                })
                servers.push(second)
                listensOnIpv6 = true
            } catch {}
            return bound
        },
        /** Whether a phone can link over IPv6, after `listen`. */
        listensOnIpv6: () => listensOnIpv6,
        /** Takes a new code, for the next phone. A linked phone stays. */
        setCode(next: string) {
            code = next
        },
        isLinked: () => link !== undefined,
        /**
         * Sends a message to the linked phone. Returns `false` without one, or for a message that is too long.
         *
         * @param canSplit Sends a message too long for a frame in pieces, which only a phone that names the
         *   feature `parts` puts together.
         */
        send: (message: ComputerMessage, canSplit = false) =>
            link?.send(message, canSplit) ?? false,
        unlink() {
            link?.end('computer')
        },
        async close() {
            link?.end('computer')
            await Promise.all(
                servers.map(
                    server =>
                        new Promise<void>(resolve =>
                            server.close(() => resolve()),
                        ),
                ),
            )
        },
    }
}

export type LinkServer = ReturnType<typeof createLinkServer>
