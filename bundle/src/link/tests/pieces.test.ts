import { describe, expect, test } from 'vitest'
import {
    createJoiner,
    cutText,
    isPiece,
    MaxFrameBytes,
    MaxPieces,
    toFrames,
    utf8Length,
} from '../pieces'
import type { Piece } from '../pieces'

const bytesOf = (text: string) => Buffer.byteLength(text, 'utf8')

/** Puts the frames of one message together again, as the peer does. */
function join(frames: string[]) {
    if (frames.length === 1) return frames[0]
    const joiner = createJoiner()
    let whole: string | undefined
    for (const frame of frames) {
        const piece: unknown = JSON.parse(frame)
        expect(isPiece(piece)).toBe(true)
        whole = joiner.take(piece as Piece)
    }
    expect(joiner.isWaiting()).toBe(false)
    return whole
}

const hasLoneHalf = (text: string) =>
    /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(
        text,
    )

describe('utf8Length', () => {
    test('counts like UTF-8 does', () => {
        for (const text of ['', 'abc', 'çğışöü', '€', '😀', 'a😀b', '\u2028'])
            expect(utf8Length(text)).toBe(bytesOf(text))
    })

    test('counts a lone half of a pair as the sign that replaces it', () => {
        expect(utf8Length('\ud83d')).toBe(3)
        expect(utf8Length('x\ude00')).toBe(4)
    })
})

describe('toFrames', () => {
    test('sends a message that fits as it is', () => {
        const text = JSON.stringify({ type: 'logs', lines: [] })
        expect(toFrames(text, 1)).toEqual([text])
    })

    test('cuts a long message into frames that each fit, and that join to it', () => {
        const text = 'x'.repeat(250_000)
        const frames = toFrames(text, 7, 100_000)
        expect(frames.length).toBe(3)
        for (const frame of frames)
            expect(bytesOf(frame)).toBeLessThanOrEqual(100_000)
        expect(join(frames)).toBe(text)
    })

    test('counts the escapes of JSON, and never cuts a pair apart', () => {
        // Each kind of character that JSON writes longer than it is, between emoji and letters of other scripts. The
        // lone half is written as an escape in the message, so a lone half in a piece is a pair that was cut apart.
        const unit = 'a"\\\n\u0001ç€😀\u2028\ud800z'
        const text = JSON.stringify({ text: unit.repeat(40_000) })
        const frames = toFrames(text, 3, 60_000)

        expect(frames.length).toBeGreaterThan(1)
        for (const frame of frames) {
            expect(bytesOf(frame)).toBeLessThanOrEqual(60_000)
            expect(hasLoneHalf((JSON.parse(frame) as Piece).text)).toBe(false)
        }
        expect(join(frames)).toBe(text)
    })

    test('measures a message in bytes, not in letters', () => {
        // Fewer letters than the frame takes, but three bytes each
        const text = '€'.repeat(5000)
        const frames = toFrames(text, 1, 10_000)
        expect(frames.length).toBeGreaterThan(1)
        for (const frame of frames)
            expect(bytesOf(frame)).toBeLessThanOrEqual(10_000)
        expect(join(frames)).toBe(text)
    })

    test('numbers the pieces of a message, with its ID', () => {
        const frames = toFrames('y'.repeat(30_000), 42, 10_000).map(
            frame => JSON.parse(frame) as Piece,
        )
        expect(
            frames.map(piece => [piece.id, piece.index, piece.count]),
        ).toEqual(frames.map((_, index) => [42, index, frames.length]))
    })

    test('refuses a message of more pieces than the peer takes', () => {
        expect(() =>
            toFrames('z'.repeat((MaxPieces + 1) * 6000), 1, 10_000),
        ).toThrow(RangeError)
    })

    test('keeps the usual frame size of both sides', () => {
        expect(MaxFrameBytes).toBe(1024 * 1024)
        const text = 'w'.repeat(MaxFrameBytes + 1)
        const frames = toFrames(text, 1)
        expect(frames.length).toBe(2)
        for (const frame of frames)
            expect(bytesOf(frame)).toBeLessThanOrEqual(MaxFrameBytes)
    })
})

describe('cutText', () => {
    test('keeps a character that is longer than a part whole', () => {
        expect(cutText('😀😀', 3)).toEqual(['😀', '😀'])
    })

    test('fills each part up to the limit, and not past it', () => {
        expect(cutText('a'.repeat(10), 3)).toEqual(['aaa', 'aaa', 'aaa', 'a'])
    })

    test('counts each character as JSON writes it in a piece', () => {
        expect(cutText('""""', 4)).toEqual(['""', '""'])
        expect(cutText('\\\\\\\\', 4)).toEqual(['\\\\', '\\\\'])
        expect(cutText('\n\n\n', 4)).toEqual(['\n\n', '\n'])
        expect(cutText('\u0001\u0001', 6)).toEqual(['\u0001', '\u0001'])
        expect(cutText('\ud800\ud800', 6)).toEqual(['\ud800', '\ud800'])
        expect(cutText('çç€', 4)).toEqual(['çç', '€'])
    })

    test('makes parts that fit as JSON, and that join to the text', () => {
        const text = 'ab"c\\\u0001😀\ud800é\n'.repeat(5)
        for (const maxBytes of [1, 2, 5, 7, 13]) {
            const parts = cutText(text, maxBytes)
            expect(parts.join('')).toBe(text)
            for (const part of parts) {
                const size = bytesOf(JSON.stringify(part)) - 2
                expect(size <= maxBytes || [...part].length === 1).toBe(true)
            }
        }
    })
})

describe('isPiece', () => {
    const piece = { type: 'part', id: 1, index: 0, count: 2, text: '' }

    test('takes a piece', () => {
        expect(isPiece(piece)).toBe(true)
    })

    test.each([
        ['another type', { ...piece, type: 'run' }],
        ['no text', { ...piece, text: 1 }],
        ['an index past the count', { ...piece, index: 2 }],
        ['a negative index', { ...piece, index: -1 }],
        ['no pieces', { ...piece, count: 0 }],
        ['too many pieces', { ...piece, count: MaxPieces + 1 }],
        ['an ID that is no number', { ...piece, id: '1' }],
        ['a broken number', { ...piece, index: 0.5 }],
    ])('refuses one with %s', (_, value) => {
        expect(isPiece(value)).toBe(false)
    })

    test('refuses what is no object', () => {
        expect(isPiece(null)).toBe(false)
        expect(isPiece('part')).toBe(false)
    })
})

describe('createJoiner', () => {
    const pieceOf = (id: number, index: number, count: number, text: string) =>
        ({ type: 'part', id, index, count, text }) as const

    test('waits for every piece', () => {
        const joiner = createJoiner()
        expect(joiner.take(pieceOf(1, 0, 3, 'a'))).toBeUndefined()
        expect(joiner.isWaiting()).toBe(true)
        expect(joiner.take(pieceOf(1, 1, 3, 'b'))).toBeUndefined()
        expect(joiner.take(pieceOf(1, 2, 3, 'c'))).toBe('abc')
        expect(joiner.isWaiting()).toBe(false)
    })

    test('drops a message whose pieces come out of order', () => {
        const joiner = createJoiner()
        joiner.take(pieceOf(1, 0, 3, 'a'))
        expect(() => joiner.take(pieceOf(1, 2, 3, 'c'))).toThrow()
        expect(joiner.isWaiting()).toBe(false)
        // The next message still joins
        joiner.take(pieceOf(2, 0, 2, 'd'))
        expect(joiner.take(pieceOf(2, 1, 2, 'e'))).toBe('de')
    })

    test('drops pieces of another message, or of another count', () => {
        const joiner = createJoiner()
        joiner.take(pieceOf(1, 0, 2, 'a'))
        expect(() => joiner.take(pieceOf(2, 1, 2, 'b'))).toThrow()

        joiner.take(pieceOf(3, 0, 2, 'a'))
        expect(() => joiner.take(pieceOf(3, 1, 3, 'b'))).toThrow()
    })

    test('refuses a piece that comes without the first one', () => {
        expect(() => createJoiner().take(pieceOf(1, 1, 2, 'b'))).toThrow()
    })

    test('starts over with a new first piece', () => {
        const joiner = createJoiner()
        joiner.take(pieceOf(1, 0, 2, 'lost'))
        joiner.take(pieceOf(2, 0, 2, 'f'))
        expect(joiner.take(pieceOf(2, 1, 2, 'g'))).toBe('fg')
    })

    test('stops a message that gets too long', () => {
        const joiner = createJoiner(5)
        joiner.take(pieceOf(1, 0, 3, 'abc'))
        expect(() => joiner.take(pieceOf(1, 1, 3, 'def'))).toThrow()
        expect(joiner.isWaiting()).toBe(false)
    })

    test('forgets the pieces on reset', () => {
        const joiner = createJoiner()
        joiner.take(pieceOf(1, 0, 2, 'a'))
        joiner.reset()
        expect(joiner.isWaiting()).toBe(false)
        expect(() => joiner.take(pieceOf(1, 1, 2, 'b'))).toThrow()
    })
})
