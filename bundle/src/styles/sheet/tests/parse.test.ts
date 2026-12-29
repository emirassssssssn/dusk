import { describe, expect, test } from 'vitest'
import {
    MaxCompounds,
    MaxRules,
    MaxSheetLength,
    MaxValueDepth,
    parseSheet,
    parseValue,
} from '../parse'

const codes = (text: string) => parseSheet(text).errors.map(error => error.code)

const selectorTexts = (text: string) =>
    parseSheet(text).rules.flatMap(rule =>
        rule.selectors.map(selector => selector.text),
    )

describe('parseSheet', () => {
    test('rules with selectors and declarations', () => {
        const { rules, errors } = parseSheet(
            'Card, Text { color: red; margin: 4 8 !important }',
        )

        expect(errors).toStrictEqual([])
        expect(rules).toHaveLength(1)
        expect(
            rules[0]!.selectors.map(selector => selector.text),
        ).toStrictEqual(['Card', 'Text'])
        expect(rules[0]!.declarations).toMatchObject([
            {
                property: 'color',
                important: false,
                text: 'red',
                value: [{ kind: 'ident', value: 'red' }],
            },
            {
                property: 'margin',
                important: true,
                text: '4 8',
                value: [
                    { kind: 'number', value: 4 },
                    { kind: 'number', value: 8 },
                ],
            },
        ])
    })

    test('property names in lower case', () => {
        const [rule] = parseSheet('a { Background-Color: red }').rules
        expect(rule!.declarations[0]!.property).toBe('background-color')
    })

    test('functions with their arguments', () => {
        const [rule] = parseSheet('a { color: rgba(1, 2, 3 / 50%) }').rules
        expect(rule!.declarations[0]!.value).toStrictEqual([
            {
                kind: 'function',
                name: 'rgba',
                args: [
                    { kind: 'number', value: 1, unit: '', raw: '1' },
                    { kind: 'comma' },
                    { kind: 'number', value: 2, unit: '', raw: '2' },
                    { kind: 'comma' },
                    { kind: 'number', value: 3, unit: '', raw: '3' },
                    { kind: 'slash' },
                    { kind: 'number', value: 50, unit: '%', raw: '50' },
                ],
            },
        ])
    })

    test('combinators, attributes and pseudo-classes in one form', () => {
        expect(
            selectorTexts(
                'Chat   Text>View[a.b="x"][c ^= y i][d] *:not(Text, [e=@me]) "My Card" { opacity: 1 }',
            ),
        ).toStrictEqual([
            'Chat Text > View[a.b="x"][c^="y" i][d] *:not(Text, [e=@me]) "My Card"',
        ])
    })

    test('attribute values from numbers keep their text', () => {
        const [rule] = parseSheet(
            'a[id=1237835085206650953] { opacity: 1 }',
        ).rules
        const [part] = rule!.selectors[0]!.compounds[0]!.parts
        expect(part).toStrictEqual({
            kind: 'attribute',
            path: ['id'],
            operator: '=',
            value: { kind: 'text', text: '1237835085206650953' },
            ignoreCase: false,
        })
    })

    test('a broken selector drops its whole rule, and the rest still counts', () => {
        const { rules, errors } = parseSheet(
            'a, b[ { color: red } c { color: blue }',
        )
        expect(errors.map(error => error.code)).toStrictEqual(['bad-attribute'])
        expect(rules.map(rule => rule.selectors[0]!.text)).toStrictEqual(['c'])
    })

    test('errors of selectors', () => {
        expect(codes('a, { x: 1 }')).toStrictEqual(['empty-selector'])
        expect(codes('> a { x: 1 }')).toStrictEqual(['bad-selector'])
        expect(codes('a > { x: 1 }')).toStrictEqual(['bad-selector'])
        expect(codes('a.b { x: 1 }')).toStrictEqual(['bad-selector'])
        expect(codes('a[x=@you] { x: 1 }')).toStrictEqual(['bad-attribute'])
        expect(codes('a[x|=y] { x: 1 }')).toStrictEqual(['bad-attribute'])
        expect(codes('a:not() { x: 1 }')).toStrictEqual(['bad-selector'])
        expect(codes('"" { x: 1 }')).toStrictEqual(['bad-selector'])
        expect(codes('a::b { x: 1 }')).toStrictEqual(['bad-selector'])
    })

    test('selectors with too many parts', () => {
        const long = Array.from({ length: MaxCompounds + 1 }, () => 'a').join(
            ' ',
        )
        expect(codes(`${long} { x: 1 }`)).toStrictEqual(['too-complex'])

        const fine = Array.from({ length: MaxCompounds }, () => 'a').join(' ')
        expect(codes(`${fine} { x: 1 }`)).toStrictEqual([])
    })

    test('parts inside :not() count too', () => {
        const names = (count: number) =>
            Array.from({ length: count }, () => 'b').join(', ')

        expect(
            codes(`a:not(${names(MaxCompounds - 1)}) { x: 1 }`),
        ).toStrictEqual([])
        expect(codes(`a:not(${names(MaxCompounds)}) { x: 1 }`)).toStrictEqual([
            'too-complex',
        ])
    })

    test(':not() inside :not() ends at the limit, however deep the text goes', () => {
        const depth = 10_000
        const text = `a${':not('.repeat(depth)}b${')'.repeat(depth)} { x: 1 }`
        expect(codes(text)).toStrictEqual(['too-complex'])
    })

    test('errors of declarations, which leave out only that declaration', () => {
        const { rules, errors } = parseSheet(
            'a { color red; : x; width:; height: 2; top: 1 ) }',
        )
        expect(errors.map(error => error.code)).toStrictEqual([
            'no-colon',
            'bad-declaration',
            'empty-value',
            'bad-value',
        ])
        expect(
            rules[0]!.declarations.map(declaration => declaration.property),
        ).toStrictEqual(['height'])
    })

    test('at-rules are left out', () => {
        const { rules, errors } = parseSheet(
            '@import "x"; @media (a) { b { c: d } } e { f: 1 }',
        )
        expect(errors.map(error => error.code)).toStrictEqual([
            'at-rule',
            'at-rule',
        ])
        expect(rules.map(rule => rule.selectors[0]!.text)).toStrictEqual(['e'])
    })

    test('a block inside a declaration is left out', () => {
        const { rules, errors } = parseSheet('a { b { c: d } color: red }')
        expect(errors.map(error => error.code)).toStrictEqual(['unexpected'])
        expect(
            rules[0]!.declarations.map(declaration => declaration.property),
        ).toStrictEqual(['color'])
    })

    test('stray characters and rules without a block', () => {
        expect(codes('} a { x: 1 }')).toStrictEqual(['unexpected'])
        expect(codes('a b c')).toStrictEqual(['no-block'])
    })

    test('a block without its end keeps its declarations', () => {
        const { rules, errors } = parseSheet('a { color: red')
        expect(errors.map(error => error.code)).toStrictEqual(['open-block'])
        expect(rules[0]!.declarations).toHaveLength(1)
    })

    test('strings and comments without their end', () => {
        expect(codes('a { content: "x }')).toContain('open-string')
        expect(codes('a { x: 1 } /* b')).toStrictEqual(['open-comment'])
    })

    test('positions of errors', () => {
        const [error] = parseSheet('a {\n  color red\n}').errors
        expect(error).toStrictEqual({
            code: 'no-colon',
            at: { line: 2, column: 3 },
            args: ['color'],
        })
    })

    test('limits of length and rules', () => {
        expect(codes('a'.repeat(MaxSheetLength + 1))).toStrictEqual([
            'too-long',
        ])

        const many = 'a { x: 1 }'.repeat(MaxRules + 1)
        const { rules, errors } = parseSheet(many)
        expect(rules).toHaveLength(MaxRules)
        expect(errors.map(error => error.code)).toStrictEqual([
            'too-many-rules',
        ])
    })
})

describe('values', () => {
    const value = (text: string) => {
        const { rules, errors } = parseSheet(`a { x: ${text} }`)
        return { declarations: rules[0]?.declarations ?? [], errors }
    }

    test('functions inside functions, up to a depth', () => {
        const nested = (depth: number) =>
            `${'f('.repeat(depth)}1${')'.repeat(depth)}`

        expect(value(nested(MaxValueDepth)).errors).toStrictEqual([])
        expect(
            value(nested(MaxValueDepth + 1)).errors.map(error => error.code),
        ).toStrictEqual(['bad-value'])
    })

    test('a value nested far too deep is a problem, not a crash', () => {
        const depth = 20_000
        const text = `${'f('.repeat(depth)}1${')'.repeat(depth)}`
        expect(value(text).errors.map(error => error.code)).toStrictEqual([
            'bad-value',
        ])
        expect(parseValue(`${'f('.repeat(400)}1${')'.repeat(400)}`)).toBe(
            undefined,
        )
    })
})

describe('parseValue', () => {
    test('reads one value', () => {
        expect(parseValue('  rgba(0, 0, 0, 0.5) ')).toMatchObject([
            { kind: 'function', name: 'rgba' },
        ])
        expect(parseValue('#fff')).toStrictEqual([
            { kind: 'hash', value: 'fff' },
        ])
    })

    test('nothing for text that is no value', () => {
        expect(parseValue('')).toBeUndefined()
        expect(parseValue('a { b')).toBeUndefined()
        expect(parseValue('x'.repeat(1001))).toBeUndefined()
    })
})
