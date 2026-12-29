/**
 * Splits the text of a style sheet into tokens, close to how CSS does.
 *
 * Comments become white space. Nothing throws: text that is no token becomes a `delim` token, so the parser can
 * say where the problem is.
 */

export interface Position {
    /** Counted from 1 */
    line: number
    /** Counted from 1 */
    column: number
}

export type Token =
    | { kind: 'ident'; value: string; at: Position }
    | { kind: 'number'; value: number; unit: string; raw: string; at: Position }
    | { kind: 'hash'; value: string; at: Position }
    | { kind: 'string'; value: string; closed: boolean; at: Position }
    | { kind: 'at'; value: string; at: Position }
    | { kind: 'space'; at: Position }
    | { kind: 'delim'; value: string; at: Position }
    /** A comment without its end, which hides the rest of the text */
    | { kind: 'open-comment'; at: Position }
    | { kind: 'end'; at: Position }

/** Characters that start a name. Names may hold letters of any language. */
const NameStart = /[A-Za-z_$\u00a0-\uffff]/
const NameChar = /[A-Za-z0-9_$\-\u00a0-\uffff]/
const Digit = /[0-9]/

/** Operators of attribute selectors, which are two characters long. */
const Operators = new Set(['^=', '$=', '*=', '~=', '|='])

export function tokenize(text: string): Token[] {
    const tokens: Token[] = []
    let index = 0
    let line = 1
    let column = 1

    const here = (): Position => ({ line, column })
    const peek = (offset = 0) => text[index + offset] ?? ''

    const advance = (count = 1) => {
        for (let step = 0; step < count && index < text.length; step++) {
            if (text[index] === '\n') {
                line++
                column = 1
            } else column++
            index++
        }
    }

    /** Whether a `$` starts the operator `$=`, which no name holds */
    const isEndsWith = (offset = 0) =>
        peek(offset) === '$' && peek(offset + 1) === '='

    const readName = () => {
        const start = index
        while (
            index < text.length &&
            NameChar.test(text[index]!) &&
            !isEndsWith()
        )
            advance()
        return text.slice(start, index)
    }

    const startsNumber = () => {
        const sign = peek() === '+' || peek() === '-' ? 1 : 0
        if (Digit.test(peek(sign))) return true
        return peek(sign) === '.' && Digit.test(peek(sign + 1))
    }

    const startsName = () =>
        (NameStart.test(peek()) && !isEndsWith()) ||
        (peek() === '-' && NameStart.test(peek(1)) && !isEndsWith(1)) ||
        // The name of a setting of a theme, such as `--accent`
        (peek() === '-' && peek(1) === '-' && NameStart.test(peek(2)))

    while (index < text.length) {
        const at = here()
        const char = peek()

        // White space and comments, which also part words
        if (/\s/.test(char) || (char === '/' && peek(1) === '*')) {
            let openComment: Position | undefined
            while (index < text.length) {
                if (/\s/.test(peek())) advance()
                else if (peek() === '/' && peek(1) === '*') {
                    const start = here()
                    advance(2)
                    while (
                        index < text.length &&
                        !(peek() === '*' && peek(1) === '/')
                    )
                        advance()
                    if (index >= text.length) openComment = start
                    advance(2)
                } else break
            }
            tokens.push(
                openComment
                    ? { kind: 'open-comment', at: openComment }
                    : { kind: 'space', at },
            )
            continue
        }

        if (char === '"' || char === "'") {
            advance()
            let value = ''
            let closed = false
            while (index < text.length) {
                const next = peek()
                if (next === char) {
                    advance()
                    closed = true
                    break
                }
                if (next === '\n') break
                if (next === '\\' && index + 1 < text.length) {
                    advance()
                    value += peek()
                    advance()
                    continue
                }
                value += next
                advance()
            }
            tokens.push({ kind: 'string', value, closed, at })
            continue
        }

        if (startsNumber()) {
            const start = index
            if (char === '+' || char === '-') advance()
            while (Digit.test(peek())) advance()
            if (peek() === '.' && Digit.test(peek(1))) {
                advance()
                while (Digit.test(peek())) advance()
            }
            if (
                (peek() === 'e' || peek() === 'E') &&
                (Digit.test(peek(1)) ||
                    ((peek(1) === '+' || peek(1) === '-') &&
                        Digit.test(peek(2))))
            ) {
                advance(2)
                while (Digit.test(peek())) advance()
            }
            const raw = text.slice(start, index)

            let unit = ''
            if (peek() === '%') {
                advance()
                unit = '%'
            } else if (NameStart.test(peek())) unit = readName().toLowerCase()

            tokens.push({ kind: 'number', value: Number(raw), unit, raw, at })
            continue
        }

        if (startsName()) {
            tokens.push({ kind: 'ident', value: readName(), at })
            continue
        }

        if (char === '#' && NameChar.test(peek(1))) {
            advance()
            tokens.push({ kind: 'hash', value: readName(), at })
            continue
        }

        if (char === '@' && startsNameAt(text, index + 1)) {
            advance()
            tokens.push({ kind: 'at', value: readName(), at })
            continue
        }

        const pair = char + peek(1)
        if (Operators.has(pair)) {
            advance(2)
            tokens.push({ kind: 'delim', value: pair, at })
            continue
        }

        advance()
        tokens.push({ kind: 'delim', value: char, at })
    }

    tokens.push({ kind: 'end', at: here() })
    return tokens
}

function startsNameAt(text: string, index: number) {
    const char = text[index] ?? ''
    return (
        NameStart.test(char) ||
        (char === '-' && NameStart.test(text[index + 1] ?? ''))
    )
}
