import { describe, expect, test } from 'vitest'
import { tokenize } from '../lexer'
import type { Token } from '../lexer'

const kinds = (text: string) => tokenize(text).map(token => token.kind)

/** Tokens without their positions, to compare. */
function plain(text: string) {
    return tokenize(text).map(token => {
        const { at: _, ...rest } = token
        return rest
    })
}

describe('tokenize', () => {
    test('names, numbers with units and percentages', () => {
        expect(plain('Text 12px 50% -3.5e2 .5')).toStrictEqual([
            { kind: 'ident', value: 'Text' },
            { kind: 'space' },
            { kind: 'number', value: 12, unit: 'px', raw: '12' },
            { kind: 'space' },
            { kind: 'number', value: 50, unit: '%', raw: '50' },
            { kind: 'space' },
            { kind: 'number', value: -350, unit: '', raw: '-3.5e2' },
            { kind: 'space' },
            { kind: 'number', value: 0.5, unit: '', raw: '.5' },
            { kind: 'end' },
        ])
    })

    test('units in lower case, and `em` is no exponent', () => {
        const [token] = tokenize('2EM')
        expect(token).toMatchObject({ kind: 'number', value: 2, unit: 'em' })
    })

    test('raw text of long numbers, as IDs are longer than numbers hold', () => {
        const [token] = tokenize('1237835085206650953')
        expect(token).toMatchObject({
            kind: 'number',
            raw: '1237835085206650953',
        })
    })

    test('names with dashes and letters of any language', () => {
        expect(plain('-my-name Çiçek_2 $x')).toStrictEqual([
            { kind: 'ident', value: '-my-name' },
            { kind: 'space' },
            { kind: 'ident', value: 'Çiçek_2' },
            { kind: 'space' },
            { kind: 'ident', value: '$x' },
            { kind: 'end' },
        ])
    })

    test('hashes, at-names and strings with escapes', () => {
        expect(plain(`#fff @me "a\\"b" 'c'`)).toStrictEqual([
            { kind: 'hash', value: 'fff' },
            { kind: 'space' },
            { kind: 'at', value: 'me' },
            { kind: 'space' },
            { kind: 'string', value: 'a"b', closed: true },
            { kind: 'space' },
            { kind: 'string', value: 'c', closed: true },
            { kind: 'end' },
        ])
    })

    test('a string without its end stops at the line', () => {
        const tokens = tokenize('"abc\nx')
        expect(tokens[0]).toMatchObject({
            kind: 'string',
            value: 'abc',
            closed: false,
        })
        expect(tokens[1]).toMatchObject({ kind: 'space' })
        expect(tokens[2]).toMatchObject({ kind: 'ident', value: 'x' })
    })

    test('operators of attributes, and other characters as delimiters', () => {
        expect(
            tokenize('^= $= *= ~= |= = > { } : ; , ! .')
                .filter(
                    (token): token is Extract<Token, { kind: 'delim' }> =>
                        token.kind === 'delim',
                )
                .map(token => token.value),
        ).toStrictEqual([
            '^=',
            '$=',
            '*=',
            '~=',
            '|=',
            '=',
            '>',
            '{',
            '}',
            ':',
            ';',
            ',',
            '!',
            '.',
        ])
    })

    test('`$=` after a name is the operator', () => {
        expect(plain('a$=b')).toStrictEqual([
            { kind: 'ident', value: 'a' },
            { kind: 'delim', value: '$=' },
            { kind: 'ident', value: 'b' },
            { kind: 'end' },
        ])
    })

    test('comments become white space', () => {
        expect(kinds('a/* x */b')).toStrictEqual([
            'ident',
            'space',
            'ident',
            'end',
        ])
        expect(kinds('a /* x */ /* y */ b')).toStrictEqual([
            'ident',
            'space',
            'ident',
            'end',
        ])
    })

    test('a comment without its end hides the rest', () => {
        const tokens = tokenize('a /* x\ny {')
        expect(tokens.map(token => token.kind)).toStrictEqual([
            'ident',
            'open-comment',
            'end',
        ])
        expect(tokens[1]!.at).toStrictEqual({ line: 1, column: 3 })
    })

    test('positions by line and column, counted from 1', () => {
        const tokens = tokenize('a {\n  color: red\n}')
        const color = tokens.find(
            token => token.kind === 'ident' && token.value === 'color',
        )
        const red = tokens.find(
            token => token.kind === 'ident' && token.value === 'red',
        )
        expect(color!.at).toStrictEqual({ line: 2, column: 3 })
        expect(red!.at).toStrictEqual({ line: 2, column: 10 })
        expect(tokens[tokens.length - 1]!.at).toStrictEqual({
            line: 3,
            column: 2,
        })
    })

    test('a sign alone is a delimiter', () => {
        expect(plain('- +')).toStrictEqual([
            { kind: 'delim', value: '-' },
            { kind: 'space' },
            { kind: 'delim', value: '+' },
            { kind: 'end' },
        ])
    })
})
