/**
 * Message rules: colors and the background of messages in the chat.
 *
 * Discord draws the chat natively, from rows of data that its JavaScript makes for each message. So these rules
 * change the rows, not React's parts. Checked in Discord 360.9: `generateMessageRowData(input, context, ...)`
 * returns `{ type, message, backgroundHighlight, ... }`, and the native row reads its colors as whole numbers.
 */

import { cascade, matchAttribute } from './match'
import { resolveColor } from './resolve'
import { MessageKeys } from './sheet/properties'
import type { MatchContext } from './match'
import type { ResolveContext } from './resolve'
import type { CompiledRule } from './sheet/compile'
import type { Compound } from './sheet/parse'
import type { StyleValue } from './sheet/properties'

/** What message rules can ask about a message. */
export interface MessageFacts {
    self: boolean
    mentioned: boolean
    bot: boolean
    author?: string
    channel?: string
    guild?: string
}

/** The parts of Discord's input for a row that this code reads. */
export interface RowInput {
    message?: {
        author?: { id?: unknown; bot?: unknown } | null
        channel_id?: unknown
        mentioned?: unknown
    } | null
    isEditing?: unknown
}

/** The parts of a message row that this code reads and changes. Colors are whole numbers, as Android reads them. */
export interface MessageRow {
    type?: unknown
    message?: Record<string, unknown> | null
    backgroundHighlight?: Record<string, unknown> | null
}

const text = (value: unknown) =>
    typeof value === 'string' || typeof value === 'number'
        ? String(value)
        : undefined

export function readFacts(
    input: RowInput,
    row: MessageRow,
    userId: string | undefined,
): MessageFacts {
    const message = row.message ?? {}
    const record = input.message ?? {}
    const author = text(message.authorId) ?? text(record.author?.id)

    return {
        self:
            message.isCurrentUserMessageAuthor === true ||
            (userId !== undefined && author === userId),
        mentioned: message.mentioned === true || record.mentioned === true,
        bot: record.author?.bot === true,
        author,
        channel: text(message.channelId) ?? text(record.channel_id),
        guild: text(message.guildId),
    }
}

export function matchMessage(
    compound: Compound,
    facts: MessageFacts,
    context: MatchContext,
): boolean {
    for (const part of compound.parts) {
        if (part.kind === 'attribute') {
            const key = part.path[0] as 'author' | 'channel' | 'guild'
            if (!matchAttribute(part, facts[key], context)) return false
            continue
        }

        switch (part.name) {
            case 'not':
                if (
                    part.selectors?.some(inner =>
                        matchMessage(inner, facts, context),
                    )
                )
                    return false
                break
            case 'self':
            case 'mentioned':
            case 'bot':
                if (!facts[part.name]) return false
                break
            default:
                return false
        }
    }
    return true
}

/** Merges the declarations of the rules that match a message, as CSS does. */
export function styleMessage(
    rules: readonly CompiledRule[],
    facts: MessageFacts,
    context: MatchContext,
): Record<string, StyleValue> | null {
    const matched = rules.filter(
        rule =>
            rule.kind === 'message' &&
            matchMessage(rule.selector.compounds[0]!, facts, context),
    )
    return matched.length ? cascade(matched) : null
}

export interface ColorTools extends ResolveContext {
    /** React Native's color as Android reads it, from `#rrggbbaa` */
    processColor(color: string): unknown
}

/** Puts the style of message rules on a row. */
export function applyMessageStyle(
    row: MessageRow,
    input: RowInput,
    style: Readonly<Record<string, StyleValue>>,
    tools: ColorTools,
) {
    const color = (key: string): number | undefined => {
        const value = style[key]
        if (typeof value !== 'object' || Array.isArray(value)) return
        const hex = resolveColor(value, tools)
        if (!hex) return
        const processed = tools.processColor(hex)
        return typeof processed === 'number' ? processed : undefined
    }

    const background = color(MessageKeys.background)
    const gutter = color(MessageKeys.gutter)
    // The color of a message being edited shows what is being edited
    if (
        (background !== undefined || gutter !== undefined) &&
        input.isEditing !== true
    ) {
        const highlight = { ...row.backgroundHighlight }
        if (background !== undefined) highlight.backgroundColor = background
        if (gutter !== undefined) highlight.gutterColor = gutter
        row.backgroundHighlight = highlight
    }

    const message = row.message
    if (!message || typeof message !== 'object') return

    const textColor = color(MessageKeys.text)
    if (textColor !== undefined) message.textColor = textColor

    const link = color(MessageKeys.link)
    if (link !== undefined) message.linkColor = link

    const timestamp = color(MessageKeys.timestamp)
    if (timestamp !== undefined) message.timestampColor = timestamp

    const name = color(MessageKeys.name)
    if (name !== undefined) {
        message.usernameColor = name
        message.roleColor = name
        message.colorString = name
        // Colors of a gradient role would win over one color
        message.roleColors = null
    }

    const opacity = style[MessageKeys.attachmentOpacity]
    if (typeof opacity === 'number') message.attachmentsOpacity = opacity
}
