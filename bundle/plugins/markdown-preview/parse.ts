/**
 * A small parser for the Markdown of Discord's messages.
 *
 * It only needs to be close enough for a preview, and fast on phones without JIT.
 * So it reads the text once, by hand, with no backtracking regular expressions.
 */

export type Inline =
    | { type: 'text'; text: string }
    | {
          type: 'bold' | 'italic' | 'underline' | 'strike' | 'spoiler'
          children: Inline[]
      }
    | { type: 'code'; text: string }
    | { type: 'link'; children: Inline[]; url: string }
    | {
          type: 'mention'
          kind: 'user' | 'channel' | 'role' | 'everyone'
          id: string
      }
    | { type: 'emoji'; name: string }
    | { type: 'time'; seconds: number; style: string }

export type Block =
    | { type: 'paragraph'; children: Inline[] }
    | { type: 'heading'; level: 1 | 2 | 3; children: Inline[] }
    | { type: 'subtext'; children: Inline[] }
    | { type: 'quote'; children: Block[] }
    | { type: 'list'; ordered: boolean; start: number; items: Block[][] }
    | { type: 'codeBlock'; language: string; text: string }

/** Nested formats deeper than this stay plain text. */
const MaxDepth = 8

/** Characters that can start a format, so plain text can skip the rest fast. */
const Special = new Set(['*', '_', '~', '|', '`', '\\', '[', '<', '@', 'h'])

const Marks: {
    mark: string
    type: 'bold' | 'italic' | 'underline' | 'strike' | 'spoiler'
}[] = [
    { mark: '***', type: 'bold' },
    { mark: '**', type: 'bold' },
    { mark: '__', type: 'underline' },
    { mark: '~~', type: 'strike' },
    { mark: '||', type: 'spoiler' },
    { mark: '*', type: 'italic' },
    { mark: '_', type: 'italic' },
]

/** Whether the text has anything that looks different in a message. */
export function hasFormatting(text: string): boolean {
    return parse(text).some(isFormatted)
}

export function isFormatted(block: Block): boolean {
    if (block.type !== 'paragraph') return true
    return block.children.some(inline => inline.type !== 'text')
}

export function parse(text: string): Block[] {
    return parseBlocks(text.replace(/\r\n?/g, '\n').split('\n'), 0)
}

function parseBlocks(lines: string[], depth: number): Block[] {
    const blocks: Block[] = []
    let paragraph: string[] = []

    const endParagraph = () => {
        if (!paragraph.length) return
        blocks.push({
            type: 'paragraph',
            children: parseInline(paragraph.join('\n'), depth),
        })
        paragraph = []
    }

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!

        // ```language
        if (line.startsWith('```')) {
            const end = findFenceEnd(lines, i)
            if (end !== -1) {
                endParagraph()
                blocks.push(readCodeBlock(lines, i, end))
                i = end
                continue
            }
        }

        // >>> quotes the rest of the message
        if (depth < 1 && (line === '>>>' || line.startsWith('>>> '))) {
            endParagraph()
            const rest = [line.slice(4), ...lines.slice(i + 1)]
            blocks.push({
                type: 'quote',
                children: parseBlocks(rest, depth + 1),
            })
            break
        }

        if (depth < 1 && (line === '>' || line.startsWith('> '))) {
            endParagraph()
            const quoted: string[] = []
            while (i < lines.length) {
                const next = lines[i]!
                if (next === '>') quoted.push('')
                else if (next.startsWith('> ')) quoted.push(next.slice(2))
                else break
                i++
            }
            i--
            blocks.push({
                type: 'quote',
                children: parseBlocks(quoted, depth + 1),
            })
            continue
        }

        const heading = readHeading(line)
        if (heading) {
            endParagraph()
            blocks.push({
                type: 'heading',
                level: heading.level,
                children: parseInline(heading.text, depth),
            })
            continue
        }

        if (line.startsWith('-# ') && line.length > 3) {
            endParagraph()
            blocks.push({
                type: 'subtext',
                children: parseInline(line.slice(3), depth),
            })
            continue
        }

        const item = readListItem(line)
        if (item) {
            endParagraph()
            const list: Block & { type: 'list' } = {
                type: 'list',
                ordered: item.ordered,
                start: item.number,
                items: [],
            }
            while (i < lines.length) {
                const next = readListItem(lines[i]!)
                if (!next || next.ordered !== list.ordered) break
                list.items.push(parseBlocks([next.text], depth + 1))
                i++
            }
            i--
            blocks.push(list)
            continue
        }

        paragraph.push(line)
    }

    endParagraph()
    return blocks
}

function findFenceEnd(lines: string[], start: number) {
    const first = lines[start]!
    // ```code``` on one line
    if (first.length > 6 && first.endsWith('```')) return start
    for (let i = start + 1; i < lines.length; i++)
        if (lines[i]!.trimEnd().endsWith('```')) return i
    return -1
}

function readCodeBlock(lines: string[], start: number, end: number): Block {
    if (start === end) {
        const text = lines[start]!.slice(3, -3)
        return { type: 'codeBlock', language: '', text }
    }

    const first = lines[start]!.slice(3)
    const isLanguage = /^[\w+#.-]*$/.test(first.trim())
    const body = lines.slice(start + 1, end + 1)
    body[body.length - 1] = body[body.length - 1]!.trimEnd().slice(0, -3)
    if (!isLanguage) body.unshift(first)
    if (body[body.length - 1] === '') body.pop()

    return {
        type: 'codeBlock',
        language: isLanguage ? first.trim() : '',
        text: body.join('\n'),
    }
}

function readHeading(line: string) {
    let level = 0
    while (line[level] === '#' && level < 4) level++
    if (level < 1 || level > 3 || line[level] !== ' ') return
    const text = line.slice(level + 1).trim()
    return text ? { level: level as 1 | 2 | 3, text } : undefined
}

function readListItem(line: string) {
    const trimmed = line.trimStart()
    if (
        (trimmed.startsWith('- ') || trimmed.startsWith('* ')) &&
        trimmed.length > 2
    )
        return { ordered: false, number: 1, text: trimmed.slice(2) }

    let digits = 0
    while (digits < 9 && trimmed[digits]! >= '0' && trimmed[digits]! <= '9')
        digits++
    if (digits && trimmed[digits] === '.' && trimmed[digits + 1] === ' ')
        return {
            ordered: true,
            number: Number(trimmed.slice(0, digits)),
            text: trimmed.slice(digits + 2),
        }
}

export function parseInline(text: string, depth = 0): Inline[] {
    const out: Inline[] = []
    let plain = ''
    /**
     * Marks that have no end after some place, so long texts full of stars
     * don't make the phone search to the end again for every one.
     */
    const misses = new Map<string, number>()
    const hasEnd = (mark: string, at: number) =>
        (misses.get(mark) ?? Infinity) > at
    const miss = (mark: string, at: number) =>
        misses.set(mark, Math.min(misses.get(mark) ?? Infinity, at))
    const flush = () => {
        if (plain) out.push({ type: 'text', text: plain })
        plain = ''
    }

    let i = 0
    while (i < text.length) {
        const char = text[i]!
        if (!Special.has(char)) {
            plain += char
            i++
            continue
        }

        // \* stays a star
        if (char === '\\' && i + 1 < text.length && isEscapable(text[i + 1]!)) {
            plain += text[i + 1]
            i += 2
            continue
        }

        if (char === '`') {
            const ticks = text.startsWith('``', i) ? 2 : 1
            const mark = '`'.repeat(ticks)
            const end = hasEnd(mark, i) ? text.indexOf(mark, i + ticks) : -1
            if (end === -1) miss(mark, i)
            if (end > i + ticks - 1 && end !== i + ticks) {
                flush()
                out.push({
                    type: 'code',
                    text: text.slice(i + ticks, end).trim() || ' ',
                })
                i = end + ticks
                continue
            }
        }

        if (char === '[' && depth < MaxDepth && hasEnd('[', i)) {
            const link = readLink(text, i)
            if (link === null) miss('[', i)
            if (link) {
                flush()
                out.push({
                    type: 'link',
                    url: link.url,
                    children: parseInline(link.label, depth + 1),
                })
                i = link.end
                continue
            }
        }

        if (char === '<') {
            const tag = readTag(text, i)
            if (tag) {
                flush()
                out.push(tag.inline)
                i = tag.end
                continue
            }
        }

        if (
            char === '@' &&
            (text.startsWith('@everyone', i) || text.startsWith('@here', i))
        ) {
            const id = text.startsWith('@everyone', i) ? 'everyone' : 'here'
            flush()
            out.push({ type: 'mention', kind: 'everyone', id })
            i += id.length + 1
            continue
        }

        if (
            char === 'h' &&
            (text.startsWith('https://', i) || text.startsWith('http://', i))
        ) {
            let end = i
            while (end < text.length && !/\s/.test(text[end]!)) end++
            const url = text.slice(i, end)
            flush()
            out.push({
                type: 'link',
                url,
                children: [{ type: 'text', text: url }],
            })
            i = end
            continue
        }

        if (depth < MaxDepth) {
            const format = readFormat(text, i, depth, hasEnd, miss)
            if (format) {
                flush()
                out.push(format.inline)
                i = format.end
                continue
            }
        }

        plain += char
        i++
    }

    flush()
    return out
}

function isEscapable(char: string) {
    return /[\\*_~|`[\]()<>#>@:-]/.test(char)
}

function readFormat(
    text: string,
    at: number,
    depth: number,
    hasEnd: (mark: string, at: number) => boolean,
    miss: (mark: string, at: number) => void,
) {
    for (const { mark, type } of Marks) {
        if (!text.startsWith(mark, at) || !hasEnd(mark, at)) continue
        const start = at + mark.length
        const end = findClosing(text, mark, start)
        if (end === -1) {
            miss(mark, at)
            continue
        }

        const inner = text.slice(start, end)
        // * text* or _ is no format, like in Discord
        if (mark.length === 1 && (inner[0] === ' ' || inner.endsWith(' ')))
            continue
        // snake_case words stay as they are
        if (
            mark === '_' &&
            isWordChar(text[at - 1]) &&
            isWordChar(text[end + 1])
        )
            continue

        let inline: Inline = {
            type,
            children: parseInline(inner, depth + 1),
        }
        if (mark === '***')
            inline = {
                type: 'bold',
                children: [{ type: 'italic', children: inline.children }],
            }
        return { inline, end: end + mark.length }
    }
}

/** The next closing mark that has text before it, skipping escapes and code. */
function findClosing(text: string, mark: string, start: number) {
    let i = start
    while (i < text.length) {
        const char = text[i]!
        if (char === '\\') {
            i += 2
            continue
        }
        if (char === '`') {
            const end = text.indexOf('`', i + 1)
            if (end !== -1) {
                i = end + 1
                continue
            }
        }
        if (text.startsWith(mark, i) && i > start) {
            // ** inside *** belongs to the longer mark
            if (mark === '*' && text[i + 1] === '*') {
                i += 2
                continue
            }
            return i
        }
        i++
    }
    return -1
}

const isWordChar = (char: string | undefined) =>
    !!char && /[A-Za-z0-9]/.test(char)

/** `null` if no link can start here or later. */
function readLink(text: string, at: number) {
    const close = text.indexOf('](', at + 1)
    if (close === -1) return null
    if (close === at + 1) return
    const end = text.indexOf(')', close + 2)
    if (end === -1) return null

    const label = text.slice(at + 1, close)
    let url = text.slice(close + 2, end).trim()
    if (url.startsWith('<') && url.endsWith('>')) url = url.slice(1, -1)
    if (label.includes('\n') || !/^https?:\/\/\S+$/.test(url)) return
    return { label, url, end: end + 1 }
}

const TagPatterns: [RegExp, (match: RegExpExecArray) => Inline][] = [
    [/^<@!?(\d{1,20})>/, m => ({ type: 'mention', kind: 'user', id: m[1]! })],
    [/^<@&(\d{1,20})>/, m => ({ type: 'mention', kind: 'role', id: m[1]! })],
    [/^<#(\d{1,20})>/, m => ({ type: 'mention', kind: 'channel', id: m[1]! })],
    [/^<a?:(\w{1,32}):\d{1,20}>/, m => ({ type: 'emoji', name: m[1]! })],
    [
        /^<t:(-?\d{1,13})(?::([tTdDfFR]))?>/,
        m => ({ type: 'time', seconds: Number(m[1]), style: m[2] ?? 'f' }),
    ],
    [
        /^<(https?:\/\/[^\s>]+)>/,
        m => ({
            type: 'link',
            url: m[1]!,
            children: [{ type: 'text', text: m[1]! }],
        }),
    ],
]

function readTag(text: string, at: number) {
    // Tags are short, so this never reads far
    const part = text.slice(at, at + 80)
    for (const [pattern, create] of TagPatterns) {
        const match = pattern.exec(part)
        if (match) return { inline: create(match), end: at + match[0].length }
    }
}
