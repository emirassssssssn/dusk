import { describe, expect, test } from 'vitest'
import {
    cleanText,
    clip,
    FilterLookahead,
    formatArgs,
    formatValue,
    hideSecrets,
    MaxEntryLength,
    shortError,
    stripAnsi,
} from '../text'

// Made from pieces, so no secret scanner takes them for real ones
const userToken = [`MTA${'x'.repeat(21)}`, 'GaBcDe', 'z'.repeat(38)].join('.')
const jwt = [
    'eyJhbGciOiJIUzI1NiJ9',
    'eyJzdWIiOiIxMjM0In0',
    'c2lnbmF0dXJl',
].join('.')
const mfaToken = `mfa.${'q'.repeat(84)}`
const webhookToken = 'w'.repeat(68)

describe('stripAnsi', () => {
    test('removes color codes and keeps the text', () => {
        expect(stripAnsi('\u001b[31mFailed lookup\u001b[0m')).toBe(
            'Failed lookup',
        )
        expect(stripAnsi('a\u001b[1;33;40mb\u001b[0mc')).toBe('abc')
    })

    test('leaves a text without codes as it is', () => {
        const text = 'plain [31m text'
        expect(stripAnsi(text)).toBe(text)
    })

    test('drops a lone escape and a sequence cut short', () => {
        expect(stripAnsi('a\u001bb')).toBe('ab')
        expect(stripAnsi('end\u001b[31')).toBe('end')
    })
})

describe('hideSecrets', () => {
    test.each([
        ['a Discord token', `got ${userToken} back`, 'got [token] back'],
        ['an old two factor token', `old ${mfaToken}`, 'old [token]'],
        ['a JSON web token', `jwt ${jwt}`, 'jwt [token]'],
        [
            'an Authorization header',
            `Authorization: ${userToken}`,
            'Authorization: [hidden]',
        ],
        [
            'an Authorization header in JSON',
            `{"authorization":"${userToken}","x":1}`,
            '{"authorization":"[hidden]","x":1}',
        ],
        [
            'a bearer header',
            'authorization=Bearer abcdefghijklmnopqrstuvwxyz123456',
            'authorization=[hidden]',
        ],
        [
            'a lone bearer token',
            `sent Bearer ${'b'.repeat(40)}`,
            'sent Bearer [hidden]',
        ],
        [
            'every cookie of a line',
            'cookie: __dcfduid=abc; __sdcfduid=def\nnext line',
            'cookie: [hidden]\nnext line',
        ],
        [
            'a webhook address',
            `POST https://discord.com/api/webhooks/123456789012345678/${webhookToken}?wait=true`,
            'POST https://discord.com/api/webhooks/123456789012345678/[token]?wait=true',
        ],
        [
            'an interaction address',
            `/api/v10/interactions/123456789012345678/${'i'.repeat(70)}/callback`,
            '/api/v10/interactions/123456789012345678/[token]/callback',
        ],
        ['a token in a query', '?token=abc123&x=1', '?token=[hidden]&x=1'],
        [
            'a password in JSON',
            '{"password": "hunter2", "ok": true}',
            '{"password": "[hidden]", "ok": true}',
        ],
        ['a token in camel case', 'accessToken=xyz', 'accessToken=[hidden]'],
        ['a client secret', 'client_secret: s3cr3t', 'client_secret: [hidden]'],
        [
            'an API key',
            'api_key=K1 apikey=K2',
            'api_key=[hidden] apikey=[hidden]',
        ],
        ['a session', 'session_id=abcd1234', 'session_id=[hidden]'],
        [
            'an e-mail address',
            'mail someone.name+tag@example.co.uk now',
            'mail [email] now',
        ],
        [
            'a password in escaped JSON',
            String.raw`body: "{\"login\":\"me\",\"password\":\"hunter2\"}"`,
            String.raw`body: "{\"login\":\"me\",\"password\":\"[hidden]\"}"`,
        ],
        [
            'a password in JSON escaped twice',
            String.raw`{\\\"password\\\":\\\"hunter2\\\"}`,
            String.raw`{\\\"password\\\":\\\"[hidden]\\\"}`,
        ],
        [
            'a value with spaces',
            '{"password":"correct horse battery"}',
            '{"password":"[hidden]"}',
        ],
        [
            'a value that starts with a sign',
            '{"password":"&Secret123", "x": 1}',
            '{"password":"[hidden]", "x": 1}',
        ],
        [
            'a value with an escaped quote',
            String.raw`{"password":"ab\"cd"}`,
            '{"password":"[hidden]"}',
        ],
        [
            'a value in single quotes with an escaped quote',
            String.raw`{ password: '\'abc' }`,
            `{ password: '[hidden]' }`,
        ],
        [
            'any kind of Authorization',
            'Authorization: token ghp_abc123',
            'Authorization: [hidden]',
        ],
        [
            'a list of cookies',
            `{ 'set-cookie': ['sid=abc', 'x=1'] }`,
            `{ 'set-cookie': [[hidden]] }`,
        ],
        [
            'names with more after the word',
            'password_confirmation=a passwordConfirm=b secret_key=c',
            'password_confirmation=[hidden] passwordConfirm=[hidden] secret_key=[hidden]',
        ],
        [
            'more names of secrets',
            '{ private_key: "k", sessionId: "s", cookies: "c", backup_codes: ["1", "2"] }',
            '{ private_key: "[hidden]", sessionId: "[hidden]", cookies: "[hidden]", backup_codes: [[hidden]] }',
        ],
        ['a key with dashes', 'x-api-key: abc', 'x-api-key: [hidden]'],
        [
            'pairs of a form',
            '_parts: [["login","me"],["password","hunter2"]]',
            '_parts: [["login","me"],["password","[hidden]"]]',
        ],
        [
            'a pair of a header',
            `[['authorization', 'Bot abc']]`,
            `[['authorization', '[hidden]']]`,
        ],
        [
            'a count of tokens too, as a list of tokens looks the same',
            'tokens: 5, expected_token_count=5',
            'tokens: [hidden], expected_token_count=[hidden]',
        ],
        [
            'an e-mail address in a query',
            '?email=someone%40example.com&x=1',
            '?email=[email]&x=1',
        ],
        [
            'an e-mail address past ASCII',
            'from ünïcode@exämple.de now',
            'from [email] now',
        ],
        [
            'a webhook address inside another address',
            `url=https%3A%2F%2Fdiscord.com%2Fapi%2Fwebhooks%2F123%2F${webhookToken}&x=1`,
            'url=https%3A%2F%2Fdiscord.com%2Fapi%2Fwebhooks%2F123%2F[token]&x=1',
        ],
    ])('hides %s', (_, text, expected) => {
        expect(hideSecrets(text)).toBe(expected)
        // A second pass changes nothing, as texts can pass twice
        expect(hideSecrets(expected)).toBe(expected)
    })

    test.each([
        'Loaded 37 plugins in 120ms',
        'GET https://discord.com/api/v9/users/@me 200',
        'react@19.2.3 and @duskcord/plugins',
        'user 123456789012345678 joined channel 987654321098765432',
        'no token found',
        'at tokenize (index.android.bundle:1:2345)',
        'modules/auth/native/TokenManager.tsx:12',
        'author: someone',
        'Authorization succeeded',
        `sha256 ${'a1'.repeat(32)}`,
        'Duskcord 1.15.0-92adf36 (release)',
        'duskcord-20261225-231000-42.log',
        'com.discord.foreground_service.ForegroundService',
    ])('keeps "%s"', text => {
        expect(hideSecrets(text)).toBe(text)
    })
})

describe('clip', () => {
    test('keeps a short text', () => {
        expect(clip('abc', 3)).toBe('abc')
    })

    test('says how much it left out', () => {
        expect(clip('abcdef', 4)).toBe('abcd\n... (2 more characters)')
        expect(clip('abc', 10, 5)).toBe('abc\n... (5 more characters)')
    })

    test('never cuts a character in two', () => {
        expect(clip('ab\u{1f600}cd', 3)).toBe('ab\n... (4 more characters)')
    })
})

describe('cleanText', () => {
    test('removes color codes and secrets', () => {
        expect(cleanText(`\u001b[33mtoken=${userToken}\u001b[0m`)).toBe(
            'token=[hidden]',
        )
    })

    test('hides a secret that crosses the cut', () => {
        const head = 'x'.repeat(MaxEntryLength - 10)
        const text = cleanText(`${head} ${userToken} tail`)

        expect(text).not.toContain(userToken.slice(0, 8))
        expect(text.startsWith(`${head} [token]`)).toBe(true)
        expect(text.length).toBeLessThan(MaxEntryLength + 40)
    })

    test('never shows a token cut at the end, also when the filter made the text shorter', () => {
        // The hidden cookie makes the text 384 characters shorter, which would pull the cut token in
        const head = `cookie: ${'c'.repeat(392)}\n`
        const at = MaxEntryLength + FilterLookahead - 40
        const filler = `${'a'.repeat(at - head.length - 1)} `
        const text = cleanText(
            `${head}${filler}${userToken} ${'b'.repeat(600)}`,
        )

        expect(text).not.toContain(userToken.slice(0, 24))
        expect(text.startsWith('cookie: [hidden]\n')).toBe(true)
    })

    test('hides secrets of JSON in a value', () => {
        const body = JSON.stringify({ login: 'me', password: 'correct horse' })
        const text = cleanText(formatArgs(['POST', { method: 'POST', body }]))

        expect(text).not.toContain('correct')
        expect(text).not.toContain('horse')
        expect(text).toContain(String.raw`\"password\":\"[hidden]\"`)
    })

    test('cuts a long text and counts everything left out', () => {
        const text = cleanText('y'.repeat(MaxEntryLength + 1000))
        expect(text).toBe(
            `${'y'.repeat(MaxEntryLength)}\n... (1000 more characters)`,
        )
    })
})

describe('formatArgs', () => {
    test('joins values like a console', () => {
        expect(formatArgs(['a', 1, true, null, undefined, 10n])).toBe(
            'a 1 true null undefined 10n',
        )
    })

    test('takes no more values once the budget is used', () => {
        const budget = MaxEntryLength + FilterLookahead
        expect(formatArgs(['a'.repeat(budget + 10), 'next', { a: 1 }])).toBe(
            `${'a'.repeat(budget)}...`,
        )
    })

    test('shows objects and arrays', () => {
        expect(formatValue({ a: 1, b: 'x', c: [1, 2], d: {} })).toBe(
            '{ a: 1, b: "x", c: [1, 2], d: {} }',
        )
    })

    test('stops at a depth', () => {
        expect(formatValue({ a: { b: { c: { d: 1 } } } })).toBe(
            '{ a: { b: { c: [Object] } } }',
        )
        expect(formatValue([[[[1]]]])).toBe('[[[[Array]]]]')
    })

    test('marks a value that holds itself', () => {
        const value: Record<string, unknown> = { name: 'o' }
        value.self = value
        expect(formatValue(value)).toBe('{ name: "o", self: [Circular] }')
    })

    test('shows the same object twice when it is no cycle', () => {
        const shared = { x: 1 }
        expect(formatValue([shared, shared])).toBe('[{ x: 1 }, { x: 1 }]')
    })

    test('shows errors with their stack, and short inside a value', () => {
        const error = new TypeError('boom')
        expect(formatValue(error)).toContain('TypeError: boom')
        expect(formatValue({ error })).toBe('{ error: [TypeError: boom] }')
    })

    test('names functions, symbols and other kinds', () => {
        function named() {}
        expect(formatValue(named)).toBe('[Function named]')
        expect(formatValue(Symbol('s'))).toBe('Symbol(s)')
        expect(formatValue(new Date(Date.UTC(2026, 11, 25)))).toBe(
            '2026-12-25T00:00:00.000Z',
        )
        expect(formatValue(new Map([[1, 2]]))).toBe('Map(1)')
        expect(formatValue(new Set([1, 2]))).toBe('Set(2)')
    })

    test('survives getters and proxies that throw', () => {
        const value = {
            get bad() {
                throw new Error('no')
            },
            ok: 1,
        }
        expect(formatValue(value)).toBe('{ bad: [Getter failed], ok: 1 }')

        const proxy = new Proxy(
            {},
            {
                ownKeys() {
                    throw new Error('no keys')
                },
            },
        )
        expect(formatValue(proxy)).toBe('[Value]')
    })

    test('says how many items it left out', () => {
        const text = formatValue(Array.from({ length: 40 }, (_, i) => i))
        expect(text.endsWith(', 29, ... 10 more]')).toBe(true)
    })

    test('stops early for big values', () => {
        expect(formatArgs([{ big: 'x'.repeat(100_000) }]).length).toBeLessThan(
            MaxEntryLength + 400,
        )

        const wide = Array.from({ length: 30 }, () =>
            Array.from({ length: 30 }, () => 'v'.repeat(30)),
        )
        expect(formatArgs([wide, wide]).length).toBeLessThan(
            MaxEntryLength + 400,
        )
    })
})

describe('shortError', () => {
    test('keeps the first line, without the native prefix and the Java class', () => {
        expect(
            shortError(
                new Error(
                    'Call failed: java.io.IOException: No space left on device\n\tat a.b.C.d(C.kt:1)',
                ),
            ),
        ).toBe('No space left on device')
        expect(
            shortError(
                new Error(
                    'kotlin.NotImplementedError: An operation is not implemented.',
                ),
            ),
        ).toBe('An operation is not implemented.')
    })

    test('keeps errors of JavaScript as they are', () => {
        expect(shortError(new TypeError('x is undefined'))).toBe(
            'x is undefined',
        )
        expect(shortError('plain text')).toBe('plain text')
        expect(shortError(5)).toBe('5')
    })

    test('keeps the text when only a class name is left', () => {
        expect(
            shortError(
                new Error('Call failed: java.lang.NullPointerException'),
            ),
        ).toBe('java.lang.NullPointerException')
    })

    test('never throws', () => {
        const unreadable = {
            toString() {
                throw new Error('no')
            },
        }
        expect(shortError(unreadable)).toBe('Unknown error')
    })
})
