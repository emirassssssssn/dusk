import { beforeEach, describe, expect, test, vi } from 'vitest'
import { foreignProps } from '../../../phoenix/native/foreign'
import {
    getPhoenixStylesStatus,
    isPhoenix,
    resetPhoenixStyles,
    showPhoenixStyles,
    toPhoenixRules,
} from '../phoenix'
import { compileSheet } from '../sheet/compile'
import type { PhoenixRules } from '../phoenix'
import type { ResolveContext } from '../resolve'

const calls: { name: string; args: unknown[] }[] = []
let answer: () => Promise<unknown> = async () => 0

vi.mock('@duskcord/modules/native', () => ({
    callNativeMethod: (name: string, args: unknown[]) => {
        calls.push({ name, args })
        return answer()
    },
}))

const context: ResolveContext = {
    themeColor: name => (name === 'TEXT_MUTED' ? '#102030' : undefined),
    isRTL: () => false,
}

function rulesOf(sheet: string): PhoenixRules {
    const compiled = compileSheet(sheet)
    expect(compiled.errors).toEqual([])
    return toPhoenixRules(compiled.rules, context, foreignProps)
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

beforeEach(() => {
    calls.length = 0
    answer = async () => 0
    resetPhoenixStyles()
    ;(globalThis as Record<string, unknown>).__DUSKCORD_PHOENIX_STYLE__ =
        undefined
})

describe('rules for the views that Phoenix draws itself', () => {
    test('a rule finds a view by its name', () => {
        const { rules, leftOut } = rulesOf(
            '[accessibilityId="composer.gift"] { display: none }',
        )

        expect(leftOut).toBe(0)
        expect(rules).toEqual([
            {
                compounds: [
                    {
                        kinds: null,
                        names: [
                            {
                                operator: '=',
                                value: 'composer.gift',
                                ignoreCase: false,
                            },
                        ],
                        not: [],
                        child: false,
                    },
                ],
                box: { hidden: true },
                text: {},
                image: {},
            },
        ])
    })

    test("React Native's name for it works too, with every way to compare", () => {
        const { rules } = rulesOf(
            '[testID^="settings.row." i], [accessibilityId$=".logout"], [testID*="row"], [testID~="a"], [accessibilityId] { opacity: 0.5 }',
        )

        expect(rules.map(rule => rule.compounds[0]!.names[0])).toEqual([
            { operator: '^=', value: 'settings.row.', ignoreCase: true },
            { operator: '$=', value: '.logout', ignoreCase: false },
            { operator: '*=', value: 'row', ignoreCase: false },
            { operator: '~=', value: 'a', ignoreCase: false },
            { value: '', ignoreCase: false },
        ])
    })

    test('the native parts of React Native stand for the kinds of Phoenix that do their work', () => {
        const kinds = (sheet: string) =>
            rulesOf(sheet).rules[0]?.compounds.map(compound => compound.kinds)

        expect(kinds('View { opacity: 1 }')).toEqual([
            ['view', 'stack', 'flow'],
        ])
        expect(kinds('Text { opacity: 1 }')).toEqual([['text', 'markup']])
        expect(kinds('Image { opacity: 1 }')).toEqual([['image']])
        expect(kinds('ScrollView { opacity: 1 }')).toEqual([
            ['scroll', 'hscroll', 'list'],
        ])
        expect(kinds('TextInput { opacity: 1 }')).toEqual([['input']])
        expect(kinds('RCTView { opacity: 1 }')).toEqual([
            ['view', 'stack', 'flow'],
        ])
        expect(kinds('* { opacity: 1 }')).toEqual([null])
    })

    test("a rule can name a kind of Phoenix's own", () => {
        const { rules } = rulesOf(
            'markup { opacity: 1 } vector_anim { opacity: 1 }',
        )

        expect(rules.map(rule => rule.compounds[0]!.kinds)).toEqual([
            ['markup'],
            ['vector_anim'],
        ])
    })

    test('a rule can ask for a view inside another one or right below it', () => {
        const { rules } = rulesOf(
            '[testID="chat-body"] Text > Image { opacity: 1 }',
        )

        expect(
            rules[0]!.compounds.map(compound => [
                compound.kinds,
                compound.child,
            ]),
        ).toEqual([
            [null, false],
            [['text', 'markup'], false],
            [['image'], true],
        ])
    })

    test('a rule can leave views out', () => {
        const { rules } = rulesOf(
            'View:not([testID="composer"]):not(Text) { opacity: 1 }',
        )

        expect(rules[0]!.compounds[0]!.not).toEqual([
            {
                kinds: null,
                names: [
                    { operator: '=', value: 'composer', ignoreCase: false },
                ],
                not: [],
                child: false,
            },
            { kinds: ['text', 'markup'], names: [], not: [], child: false },
        ])
    })

    test('what no view of Phoenix can be takes nothing away', () => {
        const { rules, leftOut } = rulesOf('View:not(Avatar) { opacity: 1 }')

        expect(leftOut).toBe(0)
        expect(rules[0]!.compounds[0]!.not).toEqual([])
    })

    test('rules for components and props are left out, as Phoenix has neither', () => {
        const { rules, leftOut, messages } = rulesOf(`
            Avatar { opacity: 1 }
            Header Text { opacity: 1 }
            [accessibilityLabel="Search"] { opacity: 1 }
            [user.id=@me] { opacity: 1 }
            [testID=@me] { opacity: 1 }
            Switch { opacity: 1 }
            message:self { background: red }
            Text { opacity: 1 }
        `)

        expect(rules).toHaveLength(1)
        expect(leftOut).toBe(6)
        expect(messages).toBe(1)
    })

    test('a rule whose properties Phoenix has no props for is left out', () => {
        const { rules, leftOut } = rulesOf(
            'View { flex-direction: row; align-items: center; z-index: 2 }',
        )

        expect(rules).toEqual([])
        expect(leftOut).toBe(1)
    })

    test('the text of a rule goes to texts, and a tint to pictures', () => {
        const { rules } = rulesOf(
            '[testID="x"] { color: #ff0000; font-size: 18; tint-color: blue; background: theme(TEXT_MUTED) }',
        )

        expect(rules[0]).toMatchObject({
            box: { background: 0xff102030 },
            text: { color: 0xffff0000, fontSize: 18 },
            image: { tint: 0xff0000ff },
        })
    })

    test('a color of the theme that is not there is left out', () => {
        const { rules, leftOut } = rulesOf(
            '[testID="x"] { background: theme(NOT_THERE) }',
        )

        expect(rules).toEqual([])
        expect(leftOut).toBe(1)
    })

    test('sides that a rule leaves alone stay open', () => {
        const { rules } = rulesOf(
            '[testID="x"] { padding-left: 4; margin: 1 2 }',
        )

        expect(rules[0]!.box).toEqual({
            padding: [4, null, null, null],
            margin: [2, 1, 2, 1],
        })
    })

    test('the rules are in the order in which they win', () => {
        const { rules } = rulesOf(`
            [testID="a"][testID^="a"] { opacity: 0.1 }
            View { opacity: 0.2 }
            [testID="a"] { opacity: 0.3 }
            View { opacity: 0.4 }
            View { opacity: 0.5 !important; width: 9 }
        `)

        // Fewer attributes first, then the place in the sheet, and what is important last
        expect(rules.map(rule => rule.box)).toEqual([
            { opacity: 0.2 },
            { opacity: 0.4 },
            { width: 9 },
            { opacity: 0.3 },
            { opacity: 0.1 },
            { opacity: 0.5 },
        ])
    })
})

describe('sending the rules to the app', () => {
    const rules = compileSheet(
        '[testID="composer.gift"] { display: none } Avatar { opacity: 1 }',
    ).rules

    test('does nothing in the other client', () => {
        showPhoenixStyles(rules, context)

        expect(isPhoenix()).toBe(false)
        expect(calls).toEqual([])
        expect(getPhoenixStylesStatus()).toBeUndefined()
    })

    test('sends the rules in Phoenix, and keeps what the app took', async () => {
        ;(globalThis as Record<string, unknown>).__DUSKCORD_PHOENIX_STYLE__ =
            foreignProps
        answer = async () => 1

        showPhoenixStyles(rules, context)

        expect(isPhoenix()).toBe(true)
        expect(calls).toHaveLength(1)
        expect(calls[0]!.name).toBe('duskcord.phoenix.styles.set')
        const sent = calls[0]!.args[0] as { rules: unknown[] }
        expect(sent.rules).toHaveLength(1)
        // Plain data, as it goes over as text
        expect(JSON.parse(JSON.stringify(sent))).toEqual(sent)
        expect(getPhoenixStylesStatus()).toEqual({
            rules: 1,
            leftOut: 1,
            messages: 0,
            failed: false,
        })

        await settle()
        expect(getPhoenixStylesStatus()).toMatchObject({ taken: 1 })
    })

    test("doesn't send the same rules twice, and sends no rules as an empty list", async () => {
        ;(globalThis as Record<string, unknown>).__DUSKCORD_PHOENIX_STYLE__ =
            foreignProps

        showPhoenixStyles(rules, context)
        showPhoenixStyles(rules, context)
        expect(calls).toHaveLength(1)

        showPhoenixStyles([], context)
        expect(calls).toHaveLength(2)
        expect(calls[1]!.args).toEqual([{ rules: [] }])
        await settle()
    })

    test('tells when the app refused, and sends again with the next change', async () => {
        ;(globalThis as Record<string, unknown>).__DUSKCORD_PHOENIX_STYLE__ =
            foreignProps
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        answer = async () => {
            throw new Error('Call failed')
        }

        showPhoenixStyles(rules, context)
        await settle()
        expect(getPhoenixStylesStatus()).toMatchObject({ failed: true })

        answer = async () => 1
        showPhoenixStyles(rules, context)
        await settle()
        expect(calls).toHaveLength(2)
        expect(getPhoenixStylesStatus()).toMatchObject({
            failed: false,
            taken: 1,
        })
        error.mockRestore()
    })

    test('a layer that breaks leaves the rules as they are', () => {
        ;(globalThis as Record<string, unknown>).__DUSKCORD_PHOENIX_STYLE__ =
            () => {
                throw new Error('broken')
            }
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})

        showPhoenixStyles(rules, context)

        expect(calls).toEqual([])
        error.mockRestore()
    })
})
