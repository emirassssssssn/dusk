import { describe, expect, test } from 'vitest'
import { compileSheet } from '../compile'
import { tokenize } from '../lexer'
import { MaxNesting, MaxRules, parseSheet } from '../parse'
import type { SheetContext, SheetVariable } from '../parse'

/** A context with these settings, by their names without the dashes. */
function contextOf(variables: Record<string, SheetVariable>): SheetContext {
    return { variables: new Map(Object.entries(variables)) }
}

const context = contextOf({
    corners: { text: '12', match: '12' },
    accent: { text: '#c9803a', match: '#c9803a' },
    rounded: { text: 'on', match: 'on', on: true },
    compact: { text: 'off', match: 'off', on: false },
    density: { text: 'cozy', match: 'cozy' },
})

const codes = (text: string, given?: SheetContext) =>
    parseSheet(text, given).errors.map(error => error.code)

const selectorsOf = (text: string, given?: SheetContext) =>
    parseSheet(text, given).rules.flatMap(rule =>
        rule.selectors.map(selector => selector.text),
    )

describe('names of settings', () => {
    test('are one name with their dashes', () => {
        const [token] = tokenize('--accent')
        expect(token).toMatchObject({ kind: 'ident', value: '--accent' })
    })

    test('a dash before a name stays as it was', () => {
        expect(tokenize('-x')[0]).toMatchObject({ kind: 'ident', value: '-x' })
        expect(tokenize('-5')[0]).toMatchObject({ kind: 'number', value: -5 })
    })
})

describe('var()', () => {
    test('takes the value of a setting', () => {
        const { rules, errors } = compileSheet(
            'Avatar { border-radius: var(--corners) }',
            context,
        )

        expect(errors).toStrictEqual([])
        expect(rules[0]!.declarations).toStrictEqual([
            { key: 'borderRadius', value: 12, important: false },
        ])
    })

    test('works with other words of a value, and with !important', () => {
        const { rules, errors } = compileSheet(
            'Card { border: 2 solid var(--accent) !important }',
            context,
        )

        expect(errors).toStrictEqual([])
        expect(rules[0]!.declarations).toContainEqual({
            key: 'borderColor',
            value: { kind: 'color', hex: '#c9803aff' },
            important: true,
        })
    })

    test('works in message rules', () => {
        const { rules, errors } = compileSheet(
            'message:self { name-color: var(--accent) }',
            context,
        )

        expect(errors).toStrictEqual([])
        expect(rules[0]).toMatchObject({
            kind: 'message',
            declarations: [
                { key: 'name', value: { kind: 'color', hex: '#c9803aff' } },
            ],
        })
    })

    test('takes its fallback for a setting that the theme lacks', () => {
        const { rules, errors } = compileSheet(
            'A { margin: var(--gap, 8) } B { margin: var(--gap, var(--other, var(--corners))) }',
            context,
        )

        expect(errors).toStrictEqual([])
        expect(rules.map(rule => rule.declarations[0]!.value)).toStrictEqual([
            8, 12,
        ])
    })

    test('without a setting or a fallback, leaves the declaration out', () => {
        const parsed = parseSheet(
            'A { margin: var(--gap); padding: 2 }',
            context,
        )

        expect(parsed.errors).toMatchObject([
            {
                code: 'unknown-variable',
                args: ['--gap'],
                at: { line: 1, column: 17 },
            },
        ])
        expect(
            parsed.rules[0]!.declarations.map(d => d.property),
        ).toStrictEqual(['padding'])
    })

    test('an empty fallback is no value', () => {
        expect(
            compileSheet('A { margin: var(--corners,) }', context).errors,
        ).toStrictEqual([])
        expect(codes('A { margin: var(--gap,) }', context)).toStrictEqual([
            'unknown-variable',
        ])
    })

    test('works only in the sheet of a theme', () => {
        const parsed = parseSheet('A { margin: var(--corners) }')

        expect(parsed.errors).toMatchObject([
            { code: 'theme-only', args: ['var()'] },
        ])
        expect(parsed.rules[0]!.declarations).toStrictEqual([])
    })

    test('a wrong value names the var() as it was written', () => {
        const { errors } = compileSheet(
            'A {\n  opacity: var(--accent)\n}',
            context,
        )

        expect(errors).toMatchObject([
            {
                code: 'bad-value',
                args: ['opacity', 'var(--accent)'],
                at: { line: 2, column: 3 },
            },
        ])
    })

    test('a value stays inside its declaration, whatever it holds', () => {
        const broken = contextOf({
            x: { text: 'red; } Root { display: none', match: '' },
        })
        const parsed = parseSheet(
            'A { color: var(--x) } B { color: blue }',
            broken,
        )

        expect(
            parsed.rules.flatMap(rule => rule.selectors.map(s => s.text)),
        ).toStrictEqual(['A', 'B'])
        expect(parsed.rules[0]!.declarations).toStrictEqual([])
        expect(parsed.errors.map(error => error.code)).toContain('bad-value')
    })

    test('a broken var() is a wrong value', () => {
        const compiledCodes = (text: string) =>
            compileSheet(text, context).errors.map(error => error.code)

        expect(codes('A { margin: var(--corners }', context)).toContain(
            'bad-value',
        )
        for (const value of ['var(corners)', 'var(--corners 4)', 'var()'])
            expect(
                compiledCodes(`A { margin: ${value} }`),
                value,
            ).toStrictEqual(['bad-value'])
    })

    test(`fallbacks inside each other up to ${MaxNesting} times`, () => {
        const deep = (levels: number) => {
            let value = '1'
            for (let level = 0; level < levels; level++)
                value = `var(--no${level}, ${value})`
            return `A { margin: ${value} }`
        }

        expect(codes(deep(MaxNesting), context)).toStrictEqual([])
        expect(codes(deep(MaxNesting + 1), context)).toStrictEqual(['too-deep'])
    })
})

describe('@if', () => {
    test('keeps the rules while a switch is on', () => {
        expect(
            selectorsOf(
                '@if --rounded { Avatar { border-radius: 99 } } @if --compact { Row { padding: 0 } }',
                context,
            ),
        ).toStrictEqual(['Avatar'])
    })

    test('not turns the question around', () => {
        expect(
            selectorsOf(
                '@if not --rounded { A { color: red } } @if not --compact { B { color: red } }',
                context,
            ),
        ).toStrictEqual(['B'])
    })

    test('compares a setting with = and !=', () => {
        expect(
            selectorsOf(
                [
                    '@if --density = cozy { A { color: red } }',
                    '@if --density = compact { B { color: red } }',
                    '@if --density != compact { C { color: red } }',
                    '@if --density ! = cozy { D { color: red } }',
                    '@if --corners = 12 { E { color: red } }',
                    '@if --accent = #C9803A { F { color: red } }',
                    '@if --density = "cozy" { G { color: red } }',
                ].join('\n'),
                context,
            ),
        ).toStrictEqual(['A', 'C', 'E', 'F', 'G'])
    })

    test('reads the rules of a block that does not hold, for their problems', () => {
        const parsed = parseSheet('@if --compact { A { colr: red } }', context)

        expect(parsed.rules).toStrictEqual([])
        expect(
            compileSheet('@if --compact { A { colr: red } }', context).errors,
        ).toStrictEqual([])
        expect(codes('@if --compact { A { color: } }', context)).toStrictEqual([
            'empty-value',
        ])
    })

    test('a check takes the rules of every block', () => {
        const text =
            '@if --compact { A { colr: red } } @if not --rounded { B { color: red } }'
        const check = { ...context, everyBranch: true }

        expect(selectorsOf(text, check)).toStrictEqual(['A', 'B'])
        expect(
            compileSheet(text, check).errors.map(error => error.code),
        ).toStrictEqual(['unknown-property'])
        // Questions that it can not ask are still problems
        expect(
            codes('@if --nothing { A { color: red } }', check),
        ).toStrictEqual(['unknown-variable'])
        expect(codes('@if --rounded = { A { color: red } }', check)).toContain(
            'bad-condition',
        )
    })

    test('blocks inside blocks', () => {
        const text =
            '@if --rounded { A { color: red } @if --density = cozy { B { color: red } @if --compact { C { color: red } } } D { color: red } } E { color: red }'

        expect(selectorsOf(text, context)).toStrictEqual(['A', 'B', 'D', 'E'])
        expect(codes(text, context)).toStrictEqual([])
    })

    test(`up to ${MaxNesting} blocks inside each other`, () => {
        const nested = (levels: number) =>
            `${'@if --rounded { '.repeat(levels)}A { color: red }${' }'.repeat(levels)}`

        expect(selectorsOf(nested(MaxNesting), context)).toStrictEqual(['A'])

        const parsed = parseSheet(nested(MaxNesting + 1), context)
        expect(parsed.errors.map(error => error.code)).toStrictEqual([
            'too-deep',
        ])
        expect(parsed.rules).toStrictEqual([])
    })

    test('works only in the sheet of a theme', () => {
        const parsed = parseSheet(
            '@if --rounded { A { color: red } } B { color: blue }',
        )

        expect(parsed.errors).toMatchObject([
            { code: 'theme-only', args: ['@if'], at: { line: 1, column: 1 } },
        ])
        expect(
            selectorsOf('@if --rounded { A { color: red } } B { color: blue }'),
        ).toStrictEqual(['B'])
    })

    test('a setting that the theme lacks holds nothing', () => {
        const parsed = parseSheet('@if --round { A { color: red } }', context)

        expect(parsed.errors).toMatchObject([
            { code: 'unknown-variable', args: ['--round'] },
        ])
        expect(parsed.rules).toStrictEqual([])
    })

    test('questions that it can not ask', () => {
        for (const condition of [
            '--density',
            '--accent',
            'not --density = cozy',
            '--density =',
            '--density = cozy compact',
            'rounded',
            '',
            '--density < 3',
            '--density = (cozy)',
        ])
            expect(
                codes(`@if ${condition} { A { color: red } }`, context),
                condition,
            ).toStrictEqual(['bad-condition'])
    })

    test('without a block', () => {
        expect(codes('@if --rounded; A { color: red }', context)).toStrictEqual(
            ['no-block'],
        )
        expect(
            selectorsOf('@if --rounded; A { color: red }', context),
        ).toStrictEqual(['A'])
    })

    test('without its } the block ends with the text', () => {
        const parsed = parseSheet('@if --rounded { A { color: red }', context)

        expect(parsed.errors.map(error => error.code)).toStrictEqual([
            'open-block',
        ])
        expect(parsed.rules).toHaveLength(1)
    })

    test('a selector without a block inside one keeps the } of the @if', () => {
        expect(
            selectorsOf('@if --rounded { A } B { color: red }', context),
        ).toStrictEqual(['B'])
        expect(
            codes('@if --rounded { A } B { color: red }', context),
        ).toStrictEqual(['no-block'])
    })

    test('other at-rules stay unsupported', () => {
        expect(codes('@media x { A { color: red } }', context)).toStrictEqual([
            'at-rule',
        ])
    })

    test('a full sheet stops inside a block without more problems', () => {
        const rules = Array.from(
            { length: MaxRules + 1 },
            (_, index) => `R${index} { color: red }`,
        ).join('\n')
        const parsed = parseSheet(`@if --rounded { ${rules} }`, context)

        expect(parsed.rules).toHaveLength(MaxRules)
        expect(parsed.errors.map(error => error.code)).toStrictEqual([
            'too-many-rules',
        ])
    })
})
