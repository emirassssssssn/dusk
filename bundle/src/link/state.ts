import { createJoiner, isPiece, toFrames } from './pieces'
import { readComputerMessage } from './protocol'
import type { ComputerMessage, LogLine, PhoneMessage } from './protocol'
import type { RunResult } from './run'

/** What the Android loader reports, see `LinkSnapshot` in `LinkController.kt`. Fields at their default are left out. */
export interface NativeSnapshot {
    state: 'idle' | 'connecting' | 'checking' | 'linked' | 'closed'
    address?: string
    computer?: string
    since?: number
    error?: string
    detail?: string
    messages?: string[]
    canRelink?: boolean
    /** Set once, when the link of the JS before ended because the app's JS started again. */
    restarted?: boolean
}

/** Why a link ended, see `LinkError` in `LinkSession.kt`. */
export type LinkError =
    | 'unreachable'
    | 'wrong-code'
    | 'busy'
    | 'version'
    | 'refused'
    | 'protocol'
    | 'closed'
    | 'lost'
    | 'restarted'

export type LinkStatus =
    | { state: 'idle'; canRelink: boolean }
    | { state: 'connecting' | 'checking'; address: string }
    | { state: 'linked'; address: string; computer: string; since: number }
    | {
          state: 'closed'
          address?: string
          /** `undefined` when the phone ended the link. */
          error?: LinkError
          detail?: string
          canRelink: boolean
      }

/** What the loader finds wrong with an address or a code, or `no-loader` when the loader has no link. */
export type ConnectProblem =
    | 'invalid-address'
    | 'not-local'
    | 'invalid-code'
    | 'no-loader'

/** The Android loader's side of the link, see `LinkSupport.kt`. */
export interface LinkNative {
    connect(address: string, code: string): string | null
    relink(): boolean
    take(): NativeSnapshot
    send(texts: string[]): boolean
    close(): void
    /** Listens for the loader's sign that there is something to read. */
    listen(callback: () => void): () => void
}

/** Sends a message to the computer. Returns `false` when it can't go, as when the link ended or its queue is full. */
export type SendToComputer = (message: PhoneMessage) => boolean

/** A part of the app that the computer can start over the link, such as React DevTools. */
export interface LinkFeature {
    /** Takes a message from the computer that is meant for it. */
    handle(message: ComputerMessage): void
    /** Ends what the computer started, as the link ended. */
    stop(): void
}

/** Parts of the app that the computer can start, by the messages that they take. */
export interface LinkFeatures {
    /** `devtools-start`, `devtools` and `devtools-stop` */
    devtools?: (send: SendToComputer) => LinkFeature
    /** `plugin` and `plugin-stop` */
    plugins?: (send: SendToComputer) => LinkFeature
}

export interface LinkOptions {
    native: LinkNative
    run(code: string): Promise<RunResult>
    /** The first message to the computer, about the app and the phone. */
    info(): PhoneMessage
    /** Sends the console's lines with `send`, from `start` until `stop`. */
    logs(send: (lines: LogLine[]) => boolean): { start(): void; stop(): void }
    /** How often to read the link, also without a sign from the loader. */
    pollMs?: number
    features?: LinkFeatures
}

function toStatus(snapshot: NativeSnapshot): LinkStatus {
    const address = snapshot.address ?? ''
    switch (snapshot.state) {
        case 'connecting':
        case 'checking':
            return { state: snapshot.state, address }
        case 'linked':
            return {
                state: 'linked',
                address,
                computer: snapshot.computer ?? '',
                since: snapshot.since ?? Date.now(),
            }
        case 'closed':
            return {
                state: 'closed',
                address: snapshot.address,
                error: snapshot.error as LinkError | undefined,
                detail: snapshot.detail,
                canRelink: snapshot.canRelink === true,
            }
        default:
            return { state: 'idle', canRelink: snapshot.canRelink === true }
    }
}

/** Which feature takes a message from the computer. */
function featureOf(message: ComputerMessage): keyof LinkFeatures | undefined {
    switch (message.type) {
        case 'devtools-start':
        case 'devtools':
        case 'devtools-stop':
            return 'devtools'
        case 'plugin':
        case 'plugin-stop':
            return 'plugins'
    }
}

/**
 * The phone's side of the computer link in JS: starts and ends a link through the loader, runs the code that comes,
 * sends back each result and the console's lines, and hands the other messages to the features. Reads the link
 * when the loader gives a sign, and once a second while it is active, so that a lost sign changes nothing.
 */
export function createLink({
    native,
    run,
    info,
    logs,
    pollMs = 1000,
    features = {},
}: LinkOptions) {
    let status: LinkStatus = { state: 'idle', canRelink: false }
    let statusKey = JSON.stringify(status)
    let runs = 0
    let nextMessageId = 1
    const listeners = new Set<() => void>()
    const joiner = createJoiner()
    const started: Partial<Record<keyof LinkFeatures, LinkFeature>> = {}

    let active:
        | {
              stopListening(): void
              poller: ReturnType<typeof setInterval>
              stream?: { stop(): void }
          }
        | undefined

    function changed() {
        for (const listener of listeners)
            try {
                listener()
            } catch {}
    }

    /** Sends messages at once, each one in pieces when it is too long for a frame. */
    function send(messages: PhoneMessage[]) {
        try {
            return native.send(
                messages.flatMap(message =>
                    toFrames(JSON.stringify(message), nextMessageId++),
                ),
            )
        } catch {
            return false
        }
    }

    const sendOne: SendToComputer = message => send([message])

    function stopFeatures() {
        for (const name of Object.keys(started) as (keyof LinkFeatures)[]) {
            const feature = started[name]
            delete started[name]
            try {
                feature?.stop()
            } catch {}
        }
    }

    function stopActive() {
        joiner.reset()
        stopFeatures()
        if (!active) return
        active.stopListening()
        clearInterval(active.poller)
        active.stream?.stop()
        active = undefined
    }

    function startActive() {
        stopActive()
        active = {
            stopListening: native.listen(() => pull()),
            poller: setInterval(() => pull(), pollMs),
        }
    }

    function startStream() {
        if (!active || active.stream) return
        send([info()])
        const stream = logs(lines => send([{ type: 'logs', lines }]))
        active.stream = stream
        stream.start()
    }

    /** A feature, made the first time that the computer sends it a message in this link. */
    function featureFor(name: keyof LinkFeatures) {
        if (started[name]) return started[name]
        const make = features[name]
        if (!make) return
        try {
            started[name] = make(sendOne)
        } catch {}
        return started[name]
    }

    /** Reads a text from the computer, which can be a piece of a longer message. */
    function readText(text: string): ComputerMessage | undefined {
        let value: unknown
        try {
            value = JSON.parse(text)
        } catch {
            return
        }
        if (!isPiece(value)) return readComputerMessage(value)

        let whole: string | undefined
        try {
            whole = joiner.take(value)
        } catch {
            return
        }
        if (whole === undefined) return
        try {
            value = JSON.parse(whole)
        } catch {
            return
        }
        // Pieces make one message, never another piece
        return isPiece(value) ? undefined : readComputerMessage(value)
    }

    async function handle(text: string) {
        const message = readText(text)
        if (!message) return

        if (message.type !== 'run') {
            const name = featureOf(message)
            if (!name) return
            try {
                featureFor(name)?.handle(message)
            } catch {}
            return
        }

        runs++
        changed()
        const result = await run(message.code)
        send([{ type: 'result', id: message.id, ...result }])
    }

    function pull(): NativeSnapshot | undefined {
        let snapshot: NativeSnapshot
        try {
            snapshot = native.take()
        } catch {
            return
        }

        const next = toStatus(snapshot)
        const key = JSON.stringify(next)
        if (key !== statusKey) {
            status = next
            statusKey = key
            changed()
        }

        if (next.state === 'closed' || next.state === 'idle') stopActive()
        // Also a link that this JS didn't start, so that it is read
        else if (!active) startActive()

        if (next.state === 'linked') {
            startStream()
            for (const text of snapshot.messages ?? []) void handle(text)
        }
        return snapshot
    }

    function begin() {
        runs = 0
        startActive()
        pull()
    }

    return {
        getStatus: () => status,
        /** Code that ran in this link. */
        getRuns: () => runs,
        subscribe(listener: () => void) {
            listeners.add(listener)
            return () => void listeners.delete(listener)
        },
        /** Starts a link. Returns what is wrong with the address or the code, or `undefined` when it starts. */
        connect(address: string, code: string): ConnectProblem | undefined {
            let problem: string | null
            try {
                problem = native.connect(address, code)
            } catch {
                return 'no-loader'
            }
            if (problem) return problem as ConnectProblem
            begin()
        },
        /** Links again with the last address and code. Returns `false` without them. */
        relink() {
            try {
                if (!native.relink()) return false
            } catch {
                return false
            }
            begin()
            return true
        },
        disconnect() {
            try {
                native.close()
            } catch {}
            pull()
        },
        /** Reads the link at the start of the app. Returns whether a link ended because the app's JS started again. */
        resume() {
            const snapshot = pull()
            return snapshot?.restarted === true && snapshot.canRelink === true
        },
    }
}

export type Link = ReturnType<typeof createLink>
