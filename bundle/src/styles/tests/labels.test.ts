import { chooseLanguage } from '@duskcord/utils/intl'
import { afterEach, describe, expect, test } from 'vitest'
import {
    describeExpectation,
    describeHook,
    describeSheetError,
    describeSheetErrorAt,
} from '../labels'
import { en } from '../messages'
import tr from '../messages.tr'
import { compileSheet } from '../sheet/compile'
import type { SheetErrorCode } from '../sheet/parse'

afterEach(() => chooseLanguage(null))

const describeFirst = (sheet: string) => {
    const [error] = compileSheet(sheet).errors
    expect(error).toBeDefined()
    return describeSheetError(error!)
}

/** One sheet for each problem that the parser and the compiler find in a text */
const Samples: Record<Exclude<SheetErrorCode, 'unreadable'>, string> = {
    'too-long': `A { margin: 1 }${' '.repeat(100_001)}`,
    'too-many-rules': 'A { margin: 1 }\n'.repeat(2001),
    unexpected: '} A { margin: 1 }',
    'open-block': 'A { margin: 1',
    'open-string': 'A[b="c { margin: 1 }',
    'open-comment': 'A { margin: 1 } /* note',
    'at-rule': '@media screen { A { margin: 1 } }',
    'no-block': 'A',
    'empty-selector': ', A { margin: 1 }',
    'bad-selector': 'A > > B { margin: 1 }',
    'too-complex': `${'A '.repeat(13)}{ margin: 1 }`,
    'bad-attribute': 'A[=b] { margin: 1 }',
    'bad-declaration': 'A { : 1 }',
    'no-colon': 'A { margin 1 }',
    'empty-value': 'A { margin: }',
    'bad-value': 'A { opacity: red }',
    'unknown-property': 'A { colr: red }',
    'unknown-pseudo': 'A:hover { margin: 1 }',
    'message-selector': 'A message { color: red }',
    'message-property': 'message { margin: 1 }',
    'view-property': 'A { name-color: red }',
}

describe('problems in the rules', () => {
    test('every problem has its own text in both languages', () => {
        for (const [code, sheet] of Object.entries(Samples)) {
            const { errors } = compileSheet(sheet)
            const error = errors.find(other => other.code === code)
            expect(error, code).toBeDefined()

            chooseLanguage(null)
            const english = describeSheetError(error!)
            chooseLanguage('tr')
            const turkish = describeSheetError(error!)

            expect(english.length, code).toBeGreaterThan(5)
            expect(turkish, code).not.toBe(english)
            expect(english, code).not.toMatch(/undefined|\[object/)
            expect(turkish, code).not.toMatch(/undefined|\[object/)
        }
    })

    test('rules that the reader could not read', () => {
        const error = {
            code: 'unreadable',
            at: { line: 1, column: 1 },
            args: [],
        } as const
        expect(describeSheetError(error)).toBe(en.unreadable)
        chooseLanguage('tr')
        expect(describeSheetError(error)).toBe(tr.unreadable)
    })

    test('a wrong value says what the property takes', () => {
        expect(describeFirst('A { opacity: red }')).toBe(
            "opacity can't be red. It takes a number from 0 to 1, or a percentage.",
        )
        expect(describeFirst('message { color: 4 }')).toBe(
            `color can't be 4. It takes ${en.takesColor}.`,
        )
    })

    test('a misspelled property gets a suggestion', () => {
        expect(describeFirst('A { colr: red }')).toBe(
            'There is no property colr. Did you mean color?',
        )
        expect(describeFirst('A { zzzzzzzzzz: red }')).toBe(
            'There is no property zzzzzzzzzz.',
        )
    })

    test('with line and column', () => {
        const [error] = compileSheet('A {\n  colr: red }').errors
        expect(describeSheetErrorAt(error!)).toBe(
            'Line 2, column 3: There is no property colr. Did you mean color?',
        )

        chooseLanguage('tr')
        expect(describeSheetErrorAt(error!)).toBe(
            'Satır 2, sütun 3: colr diye bir özellik yok. color mi demek istedin?',
        )
    })
})

describe('what properties take', () => {
    test('sizes with their options', () => {
        expect(
            describeExpectation({
                kind: 'length',
                percent: true,
                auto: true,
                negative: true,
            }),
        ).toBe(
            'a number of pixels, such as 8, or a percentage such as 50%, or auto',
        )
        expect(
            describeExpectation({
                kind: 'box',
                percent: false,
                auto: false,
                negative: false,
            }),
        ).toBe('one to four numbers of pixels, such as 8 or 4 8, not below 0')
    })

    test('numbers with their range', () => {
        expect(
            describeExpectation({
                kind: 'number',
                min: 0,
                max: 10,
                integer: true,
            }),
        ).toBe('a number without decimals from 0 to 10')
        expect(describeExpectation({ kind: 'number', min: 1 })).toBe(
            'a number of at least 1',
        )
        expect(describeExpectation({ kind: 'number', max: 2 })).toBe(
            'a number of at most 2',
        )
        expect(describeExpectation({ kind: 'number' })).toBe('a number')
    })

    test('keywords as a list', () => {
        expect(
            describeExpectation({ kind: 'keywords', words: ['flex', 'none'] }),
        ).toBe('one of flex, none')
        chooseLanguage('tr')
        expect(
            describeExpectation({ kind: 'keywords', words: ['flex', 'none'] }),
        ).toBe('şunlardan biri: flex, none')
    })
})

describe('the hook', () => {
    test('in words', () => {
        expect(describeHook('ready', true)).toBe(en.hookReady)
        expect(describeHook('ready', false)).toBe(en.hookUnused)
        expect(describeHook('waiting', false)).toBe(en.hookWaiting)
        expect(describeHook('missing', false)).toBe(en.hookMissing)
        expect(describeHook('failed', false)).toBe(en.hookFailed)
        expect(describeHook('off', false)).toBe(en.hookOff)

        chooseLanguage('tr')
        expect(describeHook('ready', true)).toBe(tr.hookReady)
    })
})
