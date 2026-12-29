import { describe, expect, test, vi } from 'vitest'
import {
    CodeAlphabet,
    CodeLength,
    createCode,
    createLineSplitter,
    createOpener,
    createSealer,
    deriveKeys,
    formatCode,
    normalizeCode,
    readBytes,
    sameBytes,
} from './protocol'

const range = (from: number) =>
    Uint8Array.from({ length: 16 }, (_, index) => from + index)

// The same values are in the Android loader's LinkCryptoTest.kt, so both sides stay in step
const Vectors = {
    code: 'K7QM2XR9HT4P',
    computerProof:
        '7420275c698b015d1a6515f4d8e1fa7e418a04df168ac282247916d1ebd48889',
    phoneProof:
        'e10f39cfb840aecaba7d4301e71fe95bc7b8c1dc534d3d4e614e5da9a1093ae8',
    toPhone: '22f87dc8e83613c46cc9b2ae96fb92e38bbbac73436fd1e83a427b02842e61c0',
    toComputer:
        '2dd66673608aaf641ea699896caf3c0f522390fd798ffd89f0ce7751c6846a41',
    welcome: 'gzfOksH+SFBiNQtS7wlJV42mYBYh7DrOXzF7UJkH+e8gYeAHhdp9Ja+GiBn94dn7',
    ping: '2jFq2kwHkDYwcwMGZOS5CptWdXE21RRxPDzjcerqpQ==',
    phonePing: 'TslpiTaq6r4DcLZCFAcbaOSledYW5m8voKqjP7QzzQ==',
}

const vectorKeys = () =>
    deriveKeys(Vectors.code, range(0), range(16), range(32))

describe('codes', () => {
    test('are twelve letters of the alphabet, from chance', () => {
        const codes = new Set(Array.from({ length: 50 }, createCode))
        expect(codes.size).toBe(50)
        for (const code of codes) {
            expect(code).toHaveLength(CodeLength)
            for (const letter of code) expect(CodeAlphabet).toContain(letter)
        }
    })

    test('show in groups of four', () => {
        expect(formatCode('K7QM2XR9HT4P')).toBe('K7QM-2XR9-HT4P')
    })

    test('can be typed in small letters, with dashes, spaces and letters that look alike', () => {
        expect(normalizeCode('k7qm-2xr9-ht4p')).toBe('K7QM2XR9HT4P')
        expect(normalizeCode(' K7QM 2XR9 HT4P ')).toBe('K7QM2XR9HT4P')
        expect(normalizeCode('O0IL-0000-0000')).toBe('001100000000')
    })

    test('are nothing else', () => {
        expect(normalizeCode('K7QM-2XR9')).toBeUndefined()
        expect(normalizeCode('K7QM-2XR9-HT4PX')).toBeUndefined()
        expect(normalizeCode('K7QM-2XR9-HT4U')).toBeUndefined()
        expect(normalizeCode('')).toBeUndefined()
    })
})

describe('keys', () => {
    test('match the values that the phone checks', () => {
        const keys = vectorKeys()
        expect(keys.computerProof.toString('hex')).toBe(Vectors.computerProof)
        expect(keys.phoneProof.toString('hex')).toBe(Vectors.phoneProof)
        expect(keys.toPhone.toString('hex')).toBe(Vectors.toPhone)
        expect(keys.toComputer.toString('hex')).toBe(Vectors.toComputer)
    })

    test('differ for each code and each link', () => {
        const keys = vectorKeys()
        const otherCode = deriveKeys(
            'K7QM2XR9HT4Q',
            range(0),
            range(16),
            range(32),
        )
        const otherNonce = deriveKeys(
            Vectors.code,
            range(0),
            range(17),
            range(32),
        )
        expect(sameBytes(keys.toPhone, otherCode.toPhone)).toBe(false)
        expect(sameBytes(keys.toPhone, otherNonce.toPhone)).toBe(false)
    })
})

describe('frames', () => {
    test('match the values that the phone opens', () => {
        const sealer = createSealer(vectorKeys().toPhone)
        expect(sealer.seal('{"type":"welcome","name":"desk"}')).toBe(
            Vectors.welcome,
        )
        expect(sealer.seal('{"type":"ping"}')).toBe(Vectors.ping)
        expect(
            createSealer(vectorKeys().toComputer).seal('{"type":"ping"}'),
        ).toBe(Vectors.phonePing)
    })

    test('open in order', () => {
        const keys = vectorKeys()
        const opener = createOpener(keys.toPhone)
        expect(opener.open(Vectors.welcome)).toBe(
            '{"type":"welcome","name":"desk"}',
        )
        expect(opener.open(Vectors.ping)).toBe('{"type":"ping"}')
    })

    test('never open out of order, twice, changed, or with the key of the other way', () => {
        const keys = vectorKeys()
        expect(() => createOpener(keys.toPhone).open(Vectors.ping)).toThrow()

        const twice = createOpener(keys.toPhone)
        twice.open(Vectors.welcome)
        expect(() => twice.open(Vectors.welcome)).toThrow()

        const bytes = Buffer.from(Vectors.welcome, 'base64')
        bytes[3]! ^= 1
        expect(() =>
            createOpener(keys.toPhone).open(bytes.toString('base64')),
        ).toThrow()

        expect(() =>
            createOpener(keys.toComputer).open(Vectors.welcome),
        ).toThrow()
        expect(() => createOpener(keys.toPhone).open('AAAA')).toThrow()
    })

    test('a frame that fails leaves the count, so the right one still opens', () => {
        const opener = createOpener(vectorKeys().toPhone)
        expect(() => opener.open(Vectors.ping)).toThrow()
        expect(opener.open(Vectors.welcome)).toContain('welcome')
    })
})

describe('readBytes', () => {
    test('takes base 64 of the right length only', () => {
        const nonce = Buffer.from(range(0)).toString('base64')
        expect(readBytes(nonce, 16)).toEqual(Buffer.from(range(0)))
        expect(readBytes(nonce, 32)).toBeUndefined()
        expect(readBytes('not base 64!', 16)).toBeUndefined()
        expect(readBytes(16, 16)).toBeUndefined()
    })
})

describe('createLineSplitter', () => {
    test('puts lines together across chunks', () => {
        const lines: string[] = []
        const splitter = createLineSplitter(line => lines.push(line), vi.fn())
        splitter.push(Buffer.from('one\ntw'))
        splitter.push(Buffer.from('o\r\nthree'))
        splitter.push(Buffer.from('\n'))
        expect(lines).toEqual(['one', 'two', 'three'])
    })

    test('keeps letters whose bytes come in two chunks', () => {
        const lines: string[] = []
        const splitter = createLineSplitter(line => lines.push(line), vi.fn())
        const bytes = Buffer.from('çay\n')
        splitter.push(bytes.subarray(0, 1))
        splitter.push(bytes.subarray(1))
        expect(lines).toEqual(['çay'])
    })

    test('stops at a line that is too long', () => {
        const lines: string[] = []
        const tooLong = vi.fn()
        const splitter = createLineSplitter(
            line => lines.push(line),
            tooLong,
            8,
        )
        splitter.push(Buffer.from('12345678\n123'))
        splitter.push(Buffer.from('456789\nnext\n'))
        expect(lines).toEqual(['12345678'])
        expect(tooLong).toHaveBeenCalledTimes(1)
    })

    test('stops in the middle of a chunk when told', () => {
        const lines: string[] = []
        const splitter = createLineSplitter(line => {
            lines.push(line)
            splitter.stop()
        }, vi.fn())
        splitter.push(Buffer.from('one\ntwo\n'))
        expect(lines).toEqual(['one'])
    })
})
