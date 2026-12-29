import { describe, expect, test } from 'vitest'
import { compileSheet, getSpecificity, MaxSuggestions } from '../compile'
import { MaxRules, parseSheet } from '../parse'

const selector = (text: string) =>
    parseSheet(`${text} { x: 1 }`).rules[0]!.selectors[0]!

describe('compileSheet', () => {
    test('one rule for each selector, in the order of the text', () => {
        const { rules, errors, ruleCount } = compileSheet(
            'A, B { opacity: 0.5 } C { color: red }',
        )

        expect(errors).toStrictEqual([])
        expect(ruleCount).toBe(2)
        expect(
            rules.map(rule => [rule.selector.text, rule.order, rule.kind]),
        ).toStrictEqual([
            ['A', 0, 'view'],
            ['B', 1, 'view'],
            ['C', 2, 'view'],
        ])
        expect(rules[2]!.declarations).toStrictEqual([
            {
                key: 'color',
                value: { kind: 'color', hex: '#ff0000ff' },
                important: false,
            },
        ])
    })

    test('a declaration with several keys gives each key', () => {
        const [rule] = compileSheet('A { margin: 1 2 !important }').rules
        expect(rule!.declarations).toStrictEqual([
            { key: 'marginTop', value: 1, important: true },
            { key: 'marginRight', value: 2, important: true },
            { key: 'marginBottom', value: 1, important: true },
            { key: 'marginLeft', value: 2, important: true },
        ])
    })

    test('rules that read props', () => {
        const { rules } = compileSheet(
            'A[x] B {opacity:1} A B {opacity:1} A:not([y]) {opacity:1}',
        )
        expect(rules.map(rule => rule.dynamic)).toStrictEqual([
            true,
            false,
            true,
        ])
    })

    test('message rules', () => {
        const { rules, errors } = compileSheet(
            'message:self { background: red } message[author=@me]:not(:bot), message[guild="1"] { name-color: blue }',
        )
        expect(errors).toStrictEqual([])
        expect(
            rules.map(rule => [rule.kind, rule.selector.text]),
        ).toStrictEqual([
            ['message', 'message:self'],
            ['message', 'message[author=@me]:not(:bot)'],
            ['message', 'message[guild="1"]'],
        ])
        expect(rules[0]!.declarations).toStrictEqual([
            {
                key: 'background',
                value: { kind: 'color', hex: '#ff0000ff' },
                important: false,
            },
        ])
        expect(rules.every(rule => !rule.dynamic)).toBe(true)
    })

    test('a rule with both kinds of selectors checks each against its own properties', () => {
        const { rules, errors } = compileSheet(
            'A, message { color: red; margin: 2 }',
        )
        expect(
            rules.map(rule => [rule.kind, rule.declarations.map(d => d.key)]),
        ).toStrictEqual([
            [
                'view',
                [
                    'color',
                    'marginTop',
                    'marginRight',
                    'marginBottom',
                    'marginLeft',
                ],
            ],
            ['message', ['text']],
        ])
        expect(errors.map(error => error.code)).toStrictEqual([
            'message-property',
        ])
    })

    test('selectors that a kind of rule cannot have', () => {
        const codes = (text: string) =>
            compileSheet(text).errors.map(error => error.code)

        expect(codes('A message { color: red }')).toStrictEqual([
            'message-selector',
        ])
        expect(codes('message Text { color: red }')).toStrictEqual([
            'message-selector',
        ])
        expect(codes('message[user=1] { color: red }')).toStrictEqual([
            'message-selector',
        ])
        expect(codes('message:not(Text) { color: red }')).toStrictEqual([
            'message-selector',
        ])
        expect(codes('* message { color: red }')).toStrictEqual([
            'message-selector',
        ])
        expect(codes('message:hover { color: red }')).toStrictEqual([
            'unknown-pseudo',
        ])
        expect(codes('A:self { color: red }')).toStrictEqual(['unknown-pseudo'])
        expect(codes('A:not(:self) { color: red }')).toStrictEqual([
            'unknown-pseudo',
        ])
    })

    test('properties that are unknown or of the other kind', () => {
        const { errors } = compileSheet(
            'A { colr: red; name-color: red } message { margin: 2 }',
        )
        expect(errors).toStrictEqual([
            {
                code: 'unknown-property',
                at: { line: 1, column: 5 },
                args: ['colr', 'color'],
            },
            {
                code: 'view-property',
                at: { line: 1, column: 16 },
                args: ['name-color'],
            },
            {
                code: 'message-property',
                at: { line: 1, column: 44 },
                args: ['margin'],
            },
        ])
    })

    test('values that a property cannot take', () => {
        const { rules, errors } = compileSheet('A { width: red; opacity: 1 }')
        expect(errors).toStrictEqual([
            {
                code: 'bad-value',
                at: { line: 1, column: 5 },
                args: ['width', 'red'],
            },
        ])
        expect(
            rules[0]!.declarations.map(declaration => declaration.key),
        ).toStrictEqual(['opacity'])
    })

    test('a rule without a declaration that counts gives nothing', () => {
        expect(compileSheet('A { width: red }').rules).toStrictEqual([])
    })

    test('errors in the order of the text', () => {
        const { errors } = compileSheet(
            'A { colr: 1 }\nB[ { x: 1 }\nC { width: red }',
        )
        expect(errors.map(error => error.at.line)).toStrictEqual([1, 2, 3])
    })

    test('each selector counts as a rule toward the limit', () => {
        const { rules, errors } = compileSheet(
            `${'A, '.repeat(MaxRules + 4)}A { opacity: 1 }`,
        )
        expect(rules).toHaveLength(MaxRules)
        expect(errors.map(error => error.code)).toStrictEqual([
            'too-many-rules',
        ])
    })

    test('nothing after the limit is read, so it tells no other problems', () => {
        const { rules, errors } = compileSheet(
            `${'A, '.repeat(MaxRules)}A { opacity: 1 }\nB { colr: red; width: red }`,
        )
        expect(rules).toHaveLength(MaxRules)
        expect(errors.map(error => error.code)).toStrictEqual([
            'too-many-rules',
        ])
    })

    test('the limit is told once, when the reader stopped first', () => {
        const { rules, errors } = compileSheet(
            'A, B { opacity: 1 }\n'.repeat(MaxRules + 1),
        )
        expect(rules).toHaveLength(MaxRules)
        expect(
            errors.filter(error => error.code === 'too-many-rules'),
        ).toHaveLength(1)
    })

    test('only the first unknown properties get a name to suggest', () => {
        const { errors } = compileSheet(
            `A { ${'colr: red; '.repeat(MaxSuggestions + 5)}}`,
        )
        expect(errors).toHaveLength(MaxSuggestions + 5)
        expect(errors.map(error => error.args.length)).toStrictEqual([
            ...Array.from({ length: MaxSuggestions }, () => 2),
            ...Array.from({ length: 5 }, () => 1),
        ])
    })
})

describe('getSpecificity', () => {
    test('attributes and pseudo-classes weigh more than names', () => {
        expect(getSpecificity(selector('A'))).toBeLessThan(
            getSpecificity(selector('[x]')),
        )
        expect(getSpecificity(selector('A B'))).toBeLessThan(
            getSpecificity(selector('A[x]')),
        )
        expect(getSpecificity(selector('*'))).toBe(0)
    })

    test('`:not` weighs as much as its heaviest argument', () => {
        expect(getSpecificity(selector('A:not(B, [x])'))).toBe(
            getSpecificity(selector('A[x]')),
        )
    })
})
