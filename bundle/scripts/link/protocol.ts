import {
    createCipheriv,
    createDecipheriv,
    createHmac,
    pbkdf2Sync,
    randomInt,
    timingSafeEqual,
} from 'node:crypto'

/**
 * The computer link, between `deno run link` on a computer and Duskcord on a phone.
 *
 * The phone connects to the computer over TCP, and both send lines of text. The first three lines are plain JSON:
 * the phone says hello, the computer proves that it knows the code, and the phone proves the same. From then on, each
 * line is one message, sealed with AES-256-GCM under a key of its own for each direction. The Android loader holds
 * the phone's side, in `android/.../link/LinkCrypto.kt`, which must stay in step with this file.
 */

/** Version of the protocol. Both sides must speak the same one. */
export const LinkProtocol = 1

/** Port that the computer listens on, unless told another. */
export const DefaultLinkPort = 4041

/** Letters of a code: Crockford's base 32, without I, L, O and U. */
export const CodeAlphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** Letters of a code, 60 bits. */
export const CodeLength = 12

/** Rounds of PBKDF2 that make each guess of a code slow. */
export const KeyIterations = 65_536

export const NonceBytes = 16

/** Longest line that either side reads, in bytes. */
export const MaxLineBytes = 2 * 1024 * 1024

/** Longest text of one message, in bytes. */
export const MaxMessageBytes = 1024 * 1024

const Label = 'duskcord-link-1'
const TagBytes = 16

/** A new code, from a secure source of chance. */
export function createCode(): string {
    let code = ''
    for (let index = 0; index < CodeLength; index++)
        code += CodeAlphabet[randomInt(CodeAlphabet.length)]
    return code
}

/** A code in groups of four, such as `K7QM-2XR9-HT4P`. */
export const formatCode = (code: string) =>
    code.match(/.{1,4}/g)?.join('-') ?? code

/**
 * A code as typed, in the form both sides use: capitals, without dashes and spaces, with O as 0 and I or L as 1.
 * Returns `undefined` for a text that is no code.
 */
export function normalizeCode(text: string): string | undefined {
    const code = text
        .toUpperCase()
        .replace(/[\s-]/g, '')
        .replace(/O/g, '0')
        .replace(/[IL]/g, '1')
    if (code.length !== CodeLength) return
    for (const letter of code) if (!CodeAlphabet.includes(letter)) return
    return code
}

const hmac = (key: Uint8Array, data: Uint8Array | string) =>
    createHmac('sha256', key).update(data).digest()

export interface LinkKeys {
    /** What the computer shows, to prove that it knows the code. */
    computerProof: Buffer
    /** What the phone shows, to prove that it knows the code. */
    phoneProof: Buffer
    /** Seals the messages from the computer to the phone. */
    toPhone: Buffer
    /** Seals the messages from the phone to the computer. */
    toComputer: Buffer
}

/** Derives the keys of one link from the code and the random bytes that both sides sent. */
export function deriveKeys(
    code: string,
    salt: Uint8Array,
    phoneNonce: Uint8Array,
    computerNonce: Uint8Array,
    iterations = KeyIterations,
): LinkKeys {
    const master = pbkdf2Sync(code, salt, iterations, 32, 'sha256')
    const key = hmac(
        master,
        Buffer.concat([Buffer.from(Label), phoneNonce, computerNonce]),
    )
    return {
        computerProof: hmac(key, 'computer proof'),
        phoneProof: hmac(key, 'phone proof'),
        toPhone: hmac(key, 'computer to phone'),
        toComputer: hmac(key, 'phone to computer'),
    }
}

/** Nonce of a frame: four zero bytes, then its number as eight bytes, big end first. */
function frameNonce(counter: bigint) {
    const nonce = Buffer.alloc(12)
    nonce.writeBigUInt64BE(counter, 4)
    return nonce
}

/** Seals the messages of one direction, numbered from 0, so that none can be dropped, repeated or swapped. */
export function createSealer(key: Uint8Array) {
    let counter = 0n
    return {
        seal(text: string): string {
            const cipher = createCipheriv(
                'aes-256-gcm',
                key,
                frameNonce(counter++),
            )
            const sealed = Buffer.concat([
                cipher.update(text, 'utf8'),
                cipher.final(),
                cipher.getAuthTag(),
            ])
            return sealed.toString('base64')
        },
    }
}

/** Opens the messages of one direction, in order. Throws for a frame that was changed or is out of order. */
export function createOpener(key: Uint8Array) {
    let counter = 0n
    return {
        open(line: string): string {
            const sealed = Buffer.from(line, 'base64')
            if (sealed.length < TagBytes) throw new Error('Frame too short')

            const decipher = createDecipheriv(
                'aes-256-gcm',
                key,
                frameNonce(counter),
            )
            decipher.setAuthTag(sealed.subarray(sealed.length - TagBytes))
            const text = Buffer.concat([
                decipher.update(sealed.subarray(0, sealed.length - TagBytes)),
                decipher.final(),
            ]).toString('utf8')
            counter++
            return text
        },
    }
}

/** Compares two secrets in the same time, whatever they hold. */
export const sameBytes = (a: Uint8Array, b: Uint8Array) =>
    a.length === b.length && timingSafeEqual(a, b)

/** Bytes from base 64, or `undefined` unless there are exactly `length` of them. */
export function readBytes(text: unknown, length: number): Buffer | undefined {
    if (typeof text !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return
    const bytes = Buffer.from(text, 'base64')
    return bytes.length === length ? bytes : undefined
}

/** Lines of the handshake, which go out plain. */
export type HandshakeStep =
    | { duskcordLink: number; step: 'hello'; nonce: string }
    | {
          duskcordLink: number
          step: 'challenge'
          nonce: string
          salt: string
          proof: string
      }
    | { duskcordLink: number; step: 'proof'; proof: string }
    /** The computer has another phone. */
    | { duskcordLink: number; step: 'busy' }
    /** The computer speaks another version. */
    | { duskcordLink: number; step: 'unsupported' }

/** A message of React DevTools, as its backend and its window send them to each other. */
export interface DevToolsEnvelope {
    event: string
    payload?: unknown
}

/**
 * Messages from the computer, after the handshake. A message too long for a frame goes in pieces, see
 * `bundle/src/link/pieces.ts`, only to a phone that names the feature `parts`.
 */
export type ComputerMessage =
    | { type: 'welcome'; name: string }
    | { type: 'run'; id: number; code: string }
    | { type: 'ping' }
    /** Starts React DevTools on the phone with the code of its backend. */
    | { type: 'devtools-start'; backend: string; filters?: unknown[] }
    | { type: 'devtools'; messages: DevToolsEnvelope[] }
    | { type: 'devtools-stop' }
    /** Starts a plugin on the phone, or starts it again with new code. */
    | { type: 'plugin'; manifest: Record<string, unknown>; script: string }
    | { type: 'plugin-stop'; id: string }

/**
 * What the phone does besides running code, see `PhoneFeatures` in `bundle/src/link/protocol.ts`. Duskcord 1.16
 * and earlier name none.
 */
export type PhoneFeature = 'parts' | 'devtools' | 'plugins'

export interface LogLine {
    time: number
    level: 'debug' | 'info' | 'warn' | 'error'
    /** ID of the plugin that wrote it. */
    tag?: string
    text: string
}

/** Messages from the phone, after the handshake. Every text in them went through the filter that hides secrets. */
export type PhoneMessage =
    | {
          type: 'info'
          app: string
          version: string
          discord: string
          system: string
          features?: PhoneFeature[]
      }
    | { type: 'logs'; lines: LogLine[] }
    | { type: 'result'; id: number; ok: boolean; text: string; ms: number }
    | { type: 'ping' }
    | { type: 'devtools'; messages: DevToolsEnvelope[] }
    /** React DevTools started, or stopped. `text` says why it stopped, unless the computer stopped it. */
    | { type: 'devtools-state'; state: 'started' | 'stopped'; text?: string }
    | {
          type: 'plugin-state'
          id: string
          state: 'started' | 'failed' | 'stopped'
          text: string
      }

/**
 * Splits a stream of bytes into lines. Calls `onTooLong` and stops for a line past `maxBytes`, as only a broken or
 * hostile peer sends one.
 */
export function createLineSplitter(
    onLine: (line: string) => void,
    onTooLong: () => void,
    maxBytes = MaxLineBytes,
) {
    let parts: Buffer[] = []
    let size = 0
    let stopped = false

    return {
        push(chunk: Buffer) {
            let start = 0
            while (!stopped) {
                const end = chunk.indexOf(10, start)
                const part = chunk.subarray(start, end < 0 ? chunk.length : end)
                size += part.length
                if (size > maxBytes) {
                    stopped = true
                    onTooLong()
                    return
                }
                parts.push(part)
                if (end < 0) return

                const line = Buffer.concat(parts)
                    .toString('utf8')
                    .replace(/\r$/, '')
                parts = []
                size = 0
                start = end + 1
                onLine(line)
            }
        },
        /** Drops what is left, also lines of the chunk that is split now. */
        stop() {
            stopped = true
            parts = []
        },
    }
}
