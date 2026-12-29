/**
 * Splits a message that is too long for one frame of the computer link into pieces, and puts pieces together again.
 *
 * A frame holds up to {@link MaxFrameBytes} of text: `MAX_MESSAGE_BYTES` in `LinkSession.kt`, and `MaxMessageBytes`
 * in `bundle/scripts/link/protocol.ts`. A longer message goes as pieces, `{ type: 'part', id, index, count, text }`,
 * one after another, and the texts of all of them, in order, make the message. The computer uses this file too, so
 * both sides always cut and join the same way. Nothing here may import anything.
 */

/** Most bytes of the text of one frame. */
export const MaxFrameBytes = 1024 * 1024

/** Bytes of a frame left for the fields of a piece around its text. */
const PieceOverhead = 4096

/** Most bytes that the text of a piece takes in its frame, with its escapes. */
export const PieceTextBytes = MaxFrameBytes - PieceOverhead

/** Most pieces of one message. */
export const MaxPieces = 1024

/** Longest message that pieces may make, in UTF-16 units, against a peer that never stops sending. */
export const MaxJoinedLength = 64 * 1024 * 1024

export interface Piece {
    type: 'part'
    /** Number of the message, the same in each of its pieces. */
    id: number
    index: number
    count: number
    text: string
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff

/** Bytes of a text in UTF-8. A lone half of a pair counts as the three bytes of the sign that replaces it. */
export function utf8Length(text: string): number {
    let bytes = 0
    for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i)
        if (code < 0x80) bytes += 1
        else if (code < 0x800) bytes += 2
        else if (
            isHighSurrogate(code) &&
            isLowSurrogate(text.charCodeAt(i + 1))
        ) {
            bytes += 4
            i++
        } else bytes += 3
    }
    return bytes
}

/** Bytes that a UTF-16 unit takes in a text in JSON, with its escape. Pairs are counted by the caller. */
function escapedLength(code: number): number {
    // `\"` and `\\`
    if (code === 0x22 || code === 0x5c) return 2
    if (code < 0x20)
        // `\b`, `\t`, `\n`, `\f` and `\r`, else `\u0000`
        return code === 8 ||
            code === 9 ||
            code === 10 ||
            code === 12 ||
            code === 13
            ? 2
            : 6
    if (code < 0x80) return 1
    if (code < 0x800) return 2
    // A lone half of a pair is escaped as `\ud800`
    if (isHighSurrogate(code) || isLowSurrogate(code)) return 6
    return 3
}

/**
 * Cuts a text into parts whose escaped text in JSON takes at most `maxBytes` in UTF-8. Never cuts a pair of UTF-16
 * units apart.
 */
export function cutText(text: string, maxBytes = PieceTextBytes): string[] {
    const parts: string[] = []
    let start = 0
    let bytes = 0

    for (let i = 0; i < text.length; ) {
        const code = text.charCodeAt(i)
        const isPair =
            isHighSurrogate(code) && isLowSurrogate(text.charCodeAt(i + 1))
        const units = isPair ? 2 : 1
        const length = isPair ? 4 : escapedLength(code)

        if (bytes + length > maxBytes && i > start) {
            parts.push(text.slice(start, i))
            start = i
            bytes = 0
        }
        bytes += length
        i += units
    }
    parts.push(text.slice(start))
    return parts
}

/**
 * The texts that go to the peer for one message: the message itself when it fits in a frame, else its pieces.
 *
 * @param id Number of the message, for its pieces.
 */
export function toFrames(
    text: string,
    id: number,
    maxBytes = MaxFrameBytes,
): string[] {
    if (utf8Length(text) <= maxBytes) return [text]

    const parts = cutText(text, maxBytes - PieceOverhead)
    if (parts.length > MaxPieces)
        throw new RangeError(
            `The message is too long to send: it would take more than ${MaxPieces} frames.`,
        )

    return parts.map((part, index) =>
        JSON.stringify({
            type: 'part',
            id,
            index,
            count: parts.length,
            text: part,
        } satisfies Piece),
    )
}

/** Whether a message from the peer is a piece of a longer one. */
export function isPiece(message: unknown): message is Piece {
    if (typeof message !== 'object' || message === null) return false
    const { type, id, index, count, text } = message as Record<string, unknown>
    return (
        type === 'part' &&
        Number.isSafeInteger(id) &&
        Number.isSafeInteger(index) &&
        Number.isSafeInteger(count) &&
        (count as number) >= 1 &&
        (count as number) <= MaxPieces &&
        (index as number) >= 0 &&
        (index as number) < (count as number) &&
        typeof text === 'string'
    )
}

/**
 * Puts the pieces of a message together. They come one after another, as each side sends all pieces of a message
 * at once, so a piece out of order means that something broke: then the message is dropped.
 */
export function createJoiner(maxLength = MaxJoinedLength) {
    let current:
        | { id: number; count: number; parts: string[]; length: number }
        | undefined

    return {
        /**
         * Takes a piece. Returns the whole message once its last piece came, `undefined` while pieces are missing.
         * Throws for a piece that doesn't fit the ones before it, which drops them.
         */
        take(piece: Piece): string | undefined {
            if (piece.index === 0) current = undefined
            else if (
                !current ||
                current.id !== piece.id ||
                current.count !== piece.count ||
                current.parts.length !== piece.index
            ) {
                current = undefined
                throw new Error('A piece of a message came out of order')
            }

            current ??= {
                id: piece.id,
                count: piece.count,
                parts: [],
                length: 0,
            }
            current.length += piece.text.length
            if (current.length > maxLength) {
                current = undefined
                throw new Error('A message in pieces is too long')
            }
            current.parts.push(piece.text)

            if (current.parts.length < current.count) return
            const text = current.parts.join('')
            current = undefined
            return text
        },
        /** Drops the pieces of a message that is still missing some, as when a link ends. */
        reset() {
            current = undefined
        },
        /** Whether pieces of a message wait for the rest. */
        isWaiting: () => current !== undefined,
    }
}

export type Joiner = ReturnType<typeof createJoiner>
