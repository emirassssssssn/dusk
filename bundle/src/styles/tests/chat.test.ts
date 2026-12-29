import { describe, expect, test } from 'vitest'
import {
    applyMessageStyle,
    matchMessage,
    readFacts,
    styleMessage,
} from '../chat'
import { compileSheet } from '../sheet/compile'
import { MessageKeys } from '../sheet/properties'
import type { ColorTools, MessageFacts, MessageRow, RowInput } from '../chat'

const Me = '100'

const facts = (more: Partial<MessageFacts> = {}): MessageFacts => ({
    self: false,
    mentioned: false,
    bot: false,
    author: '200',
    channel: '300',
    guild: '400',
    ...more,
})

const rulesOf = (sheet: string) => {
    const { rules, errors } = compileSheet(sheet)
    expect(errors).toStrictEqual([])
    return rules
}

/** Whether the selector of the first rule of a sheet matches */
const matches = (selector: string, about: MessageFacts) =>
    matchMessage(
        rulesOf(`${selector} { color: red }`)[0]!.selector.compounds[0]!,
        about,
        {
            userId: Me,
        },
    )

/** `#rrggbbaa` as `0xaarrggbb`, as React Native gives it to Android */
const tools = (colors: Record<string, string> = {}): ColorTools => ({
    themeColor: name => colors[name],
    isRTL: () => false,
    processColor: hex =>
        Number.parseInt(`${hex.slice(7, 9)}${hex.slice(1, 7)}`, 16),
})

const Red = 0xffff0000
const Blue = 0xff0000ff

describe('facts of a message', () => {
    test('from the row that Discord made', () => {
        const row: MessageRow = {
            message: {
                authorId: '200',
                channelId: '300',
                guildId: '400',
                mentioned: true,
                isCurrentUserMessageAuthor: false,
            },
        }
        const input: RowInput = {
            message: { author: { id: '999', bot: true } },
        }

        expect(readFacts(input, row, Me)).toStrictEqual({
            self: false,
            mentioned: true,
            bot: true,
            author: '200',
            channel: '300',
            guild: '400',
        })
    })

    test('from the message record when the row lacks them', () => {
        const input: RowInput = {
            message: { author: { id: Me }, channel_id: '300', mentioned: true },
        }

        expect(readFacts(input, { message: {} }, Me)).toStrictEqual({
            self: true,
            mentioned: true,
            bot: false,
            author: Me,
            channel: '300',
            guild: undefined,
        })
    })

    test('own messages by the flag of the row, or by the author', () => {
        const own = { message: { isCurrentUserMessageAuthor: true } }
        expect(readFacts({}, own, undefined).self).toBe(true)
        expect(readFacts({}, { message: { authorId: Me } }, Me).self).toBe(true)
        expect(
            readFacts({}, { message: { authorId: Me } }, undefined).self,
        ).toBe(false)
        expect(readFacts({}, {}, Me)).toStrictEqual({
            self: false,
            mentioned: false,
            bot: false,
            author: undefined,
            channel: undefined,
            guild: undefined,
        })
    })

    test('IDs as text, and nothing else', () => {
        const row: MessageRow = {
            message: { authorId: 5, channelId: { id: 1 } },
        }
        const about = readFacts({ message: { channel_id: null } }, row, Me)
        expect(about.author).toBe('5')
        expect(about.channel).toBeUndefined()
    })
})

describe('matching', () => {
    test('pseudo-classes', () => {
        expect(matches('message', facts())).toBe(true)
        expect(matches('message:self', facts())).toBe(false)
        expect(matches('message:self', facts({ self: true }))).toBe(true)
        expect(matches('message:mentioned', facts({ mentioned: true }))).toBe(
            true,
        )
        expect(matches('message:bot', facts())).toBe(false)
        expect(matches('message:bot:mentioned', facts({ bot: true }))).toBe(
            false,
        )
        expect(
            matches(
                'message:bot:mentioned',
                facts({ bot: true, mentioned: true }),
            ),
        ).toBe(true)
    })

    test('attributes, with the ID of the user', () => {
        expect(matches('message[author="200"]', facts())).toBe(true)
        expect(matches('message[author="201"]', facts())).toBe(false)
        expect(matches('message[channel^="3"]', facts())).toBe(true)
        expect(matches('message[guild]', facts())).toBe(true)
        expect(matches('message[guild]', facts({ guild: undefined }))).toBe(
            false,
        )
        expect(matches('message[author=@me]', facts())).toBe(false)
        expect(matches('message[author=@me]', facts({ author: Me }))).toBe(true)
    })

    test('a pseudo-class that messages lack matches nothing', () => {
        const at = { line: 1, column: 1 }
        expect(
            matchMessage(
                {
                    type: 'message',
                    universal: false,
                    parts: [{ kind: 'pseudo', name: 'hover', at }],
                    at,
                },
                facts({ self: true }),
                {},
            ),
        ).toBe(false)
    })

    test(':not', () => {
        expect(matches('message:not(:self)', facts())).toBe(true)
        expect(matches('message:not(:self)', facts({ self: true }))).toBe(false)
        expect(matches('message:not([guild="400"])', facts())).toBe(false)
        expect(
            matches(
                'message:not(:bot, :mentioned)',
                facts({ mentioned: true }),
            ),
        ).toBe(false)
        expect(matches('message:not(:bot, :mentioned)', facts())).toBe(true)
    })
})

describe('style of a message', () => {
    test('declarations of matched rules, as CSS merges them', () => {
        const rules = rulesOf(
            'message:self { color: red; link-color: red } message { color: blue; name-color: blue }',
        )

        expect(styleMessage(rules, facts({ self: true }), {})).toStrictEqual({
            text: { kind: 'color', hex: '#ff0000ff' },
            link: { kind: 'color', hex: '#ff0000ff' },
            name: { kind: 'color', hex: '#0000ffff' },
        })
        expect(styleMessage(rules, facts(), {})).toStrictEqual({
            text: { kind: 'color', hex: '#0000ffff' },
            name: { kind: 'color', hex: '#0000ffff' },
        })
    })

    test('later rules of the same weight win, and !important wins over weight', () => {
        const later = rulesOf('message { color: red } message { color: blue }')
        expect(styleMessage(later, facts(), {})).toStrictEqual({
            text: { kind: 'color', hex: '#0000ffff' },
        })

        const important = rulesOf(
            'message { color: red !important } message:self { color: blue }',
        )
        expect(
            styleMessage(important, facts({ self: true }), {}),
        ).toStrictEqual({
            text: { kind: 'color', hex: '#ff0000ff' },
        })
    })

    test('nothing for no match, and view rules are left out', () => {
        const rules = rulesOf('message:bot { color: red } View { margin: 4 }')
        expect(styleMessage(rules, facts(), {})).toBeNull()
    })
})

describe('applying the style to a row', () => {
    const apply = (
        sheet: string,
        row: MessageRow,
        input: RowInput = {},
        colors = {},
    ) => {
        const style = styleMessage(rulesOf(sheet), facts(), {})
        expect(style).not.toBeNull()
        applyMessageStyle(row, input, style!, tools(colors))
        return row
    }

    test('background and gutter, in a new highlight', () => {
        const highlight = { backgroundColor: 1, gutterColor: 2, other: 3 }
        const row = apply(
            'message { background: red; border-left-color: blue }',
            {
                message: {},
                backgroundHighlight: highlight,
            },
        )

        expect(row.backgroundHighlight).toStrictEqual({
            backgroundColor: Red,
            gutterColor: Blue,
            other: 3,
        })
        expect(highlight).toStrictEqual({
            backgroundColor: 1,
            gutterColor: 2,
            other: 3,
        })
    })

    test('no background while the message is edited', () => {
        const row = apply(
            'message { background: red; color: blue }',
            { message: {}, backgroundHighlight: { backgroundColor: 7 } },
            { isEditing: true },
        )

        expect(row.backgroundHighlight).toStrictEqual({ backgroundColor: 7 })
        expect(row.message!.textColor).toBe(Blue)
    })

    test('colors of the text, links, time and name', () => {
        const row = apply(
            'message { color: red; link-color: blue; timestamp-color: red; name-color: blue }',
            { message: { roleColors: [1, 2], usernameColor: 5 } },
        )

        expect(row.message).toStrictEqual({
            textColor: Red,
            linkColor: Blue,
            timestampColor: Red,
            usernameColor: Blue,
            roleColor: Blue,
            colorString: Blue,
            roleColors: null,
        })
        expect(row.backgroundHighlight).toBeUndefined()
    })

    test('opacity of attachments', () => {
        const row = apply('message { attachment-opacity: 0.5 }', {
            message: {},
        })
        expect(row.message).toStrictEqual({ attachmentsOpacity: 0.5 })

        const other: MessageRow = { message: {} }
        applyMessageStyle(
            other,
            {},
            { [MessageKeys.attachmentOpacity]: 'none' },
            tools(),
        )
        expect(other.message).toStrictEqual({})
    })

    test('theme colors, and none for a missing one', () => {
        const row = apply(
            'message { color: theme(TEXT_MUTED, 50%); link-color: theme(MISSING) }',
            { message: { linkColor: 9 } },
            {},
            { TEXT_MUTED: '#ff0000' },
        )

        expect(row.message).toStrictEqual({
            textColor: 0x80ff0000,
            linkColor: 9,
        })
    })

    test('colors that React Native gives back as no number', () => {
        const style = styleMessage(
            rulesOf('message { color: red }'),
            facts(),
            {},
        )!
        const row: MessageRow = { message: { textColor: 3 } }
        applyMessageStyle(row, {}, style, {
            ...tools(),
            processColor: () => null,
        })
        expect(row.message).toStrictEqual({ textColor: 3 })
    })

    test('a row without a message keeps its highlight change only', () => {
        const row = apply('message { background: red; color: blue }', {})
        expect(row).toStrictEqual({
            backgroundHighlight: { backgroundColor: Red },
        })
    })
})
