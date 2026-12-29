import { getErrorStack } from '@duskcord/utils/error'

/** Longest text of one entry. */
export const MaxEntryLength = 4000

/** Text past the cut that the filter still reads, so a secret across the cut is found whole. */
export const FilterLookahead = 256

/**
 * Removes terminal color codes, such as `\u001b[31m`.
 * A scanner and not a regex, as Biome refuses control characters in a regex.
 */
export function stripAnsi(text: string) {
    let start = text.indexOf('\u001b')
    if (start < 0) return text

    const parts: string[] = []
    let from = 0
    while (start >= 0) {
        parts.push(text.slice(from, start))
        let i = start + 1
        // Control sequence: parameter bytes, intermediate bytes, one final byte
        if (text[i] === '[') {
            i++
            while (i < text.length && isBetween(text.charCodeAt(i), 0x30, 0x3f))
                i++
            while (i < text.length && isBetween(text.charCodeAt(i), 0x20, 0x2f))
                i++
            if (i < text.length && isBetween(text.charCodeAt(i), 0x40, 0x7e))
                i++
        }
        from = i
        start = text.indexOf('\u001b', from)
    }
    parts.push(text.slice(from))

    return parts.join('')
}

function isBetween(code: number, low: number, high: number) {
    return code >= low && code <= high
}

/** Words in names of secret values, such as `access_token`, `passwordConfirm` or `backup_codes`. */
const SecretWords = `token|passw(?:or)?d|passcode|secret|api[_-]?key|private[_-]?key|access[_-]?key|signing[_-]?key|ticket|captcha|session[_-]?id|credentials?|backup[_-]?codes?|mfa[_-]?code|totp|cookies?|authorization`

/** Names of headers whose whole value is secret, whatever its kind of key. */
const SecretHeaders = String.raw`(?:[\w-]{0,40}-)?authorization|set-cookie|cookies?|x-fingerprint|x-captcha-[\w-]{1,40}`

const SecretName = String.raw`[\w$-]{0,40}?(?:${SecretWords})[\w$-]{0,40}`

const WholeSecretName = new RegExp(`^(?:${SecretName}|${SecretHeaders})$`, 'i')

/**
 * Whether a name, such as a key of an object, names a secret value: `access_token`, `passwordConfirm` or
 * `Authorization`. For values that are no text, which {@link hideSecrets} can't read.
 */
export const isSecretName = (name: string) => WholeSecretName.test(name)

/** A quote, with the backslashes of a text in a text, as in `{\"password\":\"...\"}`. */
const Quote = String.raw`\\{0,7}["']`

const Separator = String.raw`\s*(?:[:=]|=>|%3[Dd])\s*`

/**
 * A value after a name, as group 3: a marker of this filter, a list, a text in quotes up to its closing quote
 * (which can hold spaces and escaped quotes), or a bare value. Groups 4 and 5 hold the quote.
 */
const value = (bare: string) =>
    String.raw`(\[(?:hidden|token|email)\]|\[(?!\[?(?:hidden|token|email)\])[^\]\n]*|(\\{0,7})(["'])(?:(?!\4\5)(?:\\[^\n]|[^\n\\]))*|(?!\[)${bare})`

/** Hides the value in group 3 and keeps what comes before it, in group 1. */
function hideValue(_: string, before: string, _quote: string, found: string) {
    if (/^\[(?:hidden|token|email)\]$/.test(found)) return before + found
    if (found.startsWith('[')) return `${before}[[hidden]`

    const quote = /^\\{0,7}["']/.exec(found)
    return `${before}${quote ? quote[0] : ''}[hidden]`
}

type Replacement = string | ((match: string, ...groups: string[]) => string)

/**
 * Patterns of secrets, each with its replacement. Order matters: addresses first, then names with values,
 * then values that look like secrets on their own. A text that went through them once comes out the same.
 */
const SecretPatterns: [RegExp, Replacement][] = [
    // Webhook and interaction addresses carry their token in the path, also inside another address
    [
        /((?:\/|%2F)(?:webhooks|interactions)(?:\/|%2F)\d+(?:\/|%2F))[^\s/?#"'<>%&\\]+/gi,
        '$1[token]',
    ],
    // Headers, with their whole value: cookies hold several, and Authorization has many kinds
    [
        new RegExp(
            String.raw`((${Quote})?\b(?:${SecretHeaders})\2${Separator})${value(String.raw`[^\s[][^\n]*`)}`,
            'gi',
        ),
        hideValue,
    ],
    // Pairs in lists, such as the parts of a form: ["password", "..."]
    [
        new RegExp(
            String.raw`((${Quote})(?:${SecretName}|${SecretHeaders})\2\s*,\s*)((\\{0,7})(["'])(?:(?!\4\5)(?:\\[^\n]|[^\n\\]))*)`,
            'gi',
        ),
        hideValue,
    ],
    // Names with a word for a secret, with their value
    [
        new RegExp(
            String.raw`((${Quote})?\b${SecretName}\2${Separator})${value(String.raw`[^\s"'&,;}\])\\]+`)}`,
            'gi',
        ),
        hideValue,
    ],
    [/\bbearer\s+[\w.~+/-]{16,}=*/gi, 'Bearer [hidden]'],
    // JSON web tokens
    [/\beyJ[\w-]{4,}\.[\w-]{4,}\.[\w-]*/g, '[token]'],
    // Discord tokens: user ID, time and signature, or the old two factor kind
    [/\bmfa\.[\w-]{20,}/g, '[token]'],
    [/\b[\w-]{23,28}\.[\w-]{6,7}\.[\w-]{27,40}/g, '[token]'],
    // E-mail addresses, also with letters past ASCII and with the @ written as %40
    [
        /[\w.%+\-À-￿]{1,64}(?:@|%40)[\w\-À-￿]{1,63}(?:\.[\w\-À-￿]{1,63}){0,5}\.[a-zÀ-￿]{2,24}(?![\w\-À-￿])/gi,
        '[email]',
    ],
]

/**
 * Hides tokens, passwords, keys, cookies and e-mail addresses.
 * Every text that the developer tools show, save or send passes this first.
 */
export function hideSecrets(text: string) {
    let result = text
    for (const [pattern, replacement] of SecretPatterns)
        result = result.replace(pattern, replacement as string)
    return result
}

/**
 * The first line of an error, without `Call failed: ` and the name of a Java class, which native calls put in
 * front. Native errors hold a whole stack trace, which a toast has no room for.
 */
export function shortError(error: unknown): string {
    let text: string
    try {
        text = error instanceof Error ? error.message : String(error)
    } catch {
        return 'Unknown error'
    }

    const first = text
        .replace(/^Call failed: /, '')
        .split('\n')[0]!
        .trim()
    return first.replace(/^(?:[\w$]+\.)+[\w$]*(?:Exception|Error): /, '')
}

/**
 * Cuts a text to a length, and says how much is left out.
 *
 * @param more Characters left out before this cut.
 */
export function clip(text: string, max: number, more = 0) {
    if (text.length <= max && !more) return text

    let end = Math.min(text.length, max)
    // Half of a pair of UTF-16 units would turn into a question mark in a file
    if (end < text.length && isHighSurrogate(text.charCodeAt(end - 1))) end--

    const left = text.length - end + more
    return left ? `${text.slice(0, end)}\n... (${left} more characters)` : text
}

function isHighSurrogate(code: number) {
    return code >= 0xd800 && code <= 0xdbff
}

/** Makes a log text safe to show: no color codes, no secrets, not longer than {@link MaxEntryLength}. */
export function cleanText(raw: string, max = MaxEntryLength) {
    const limit = max + FilterLookahead
    if (raw.length <= limit) return clip(hideSecrets(stripAnsi(raw)), max)

    // A secret across the cut can't be found whole, so the text that the filter read past the cut never
    // shows. Counted after the filter, which can make the text shorter.
    const filtered = hideSecrets(stripAnsi(raw.slice(0, limit)))
    const end = Math.max(0, Math.min(max, filtered.length - FilterLookahead))
    return clip(filtered, end, raw.length - limit)
}

const MaxDepth = 3
const MaxItems = 30

/** Turns the arguments of a log call into one text, like a console does. */
export function formatArgs(args: readonly unknown[]) {
    const budget = { left: MaxEntryLength + FilterLookahead }
    const parts: string[] = []
    for (const arg of args) {
        if (budget.left <= 0) break
        parts.push(formatValue(arg, budget))
    }
    return parts.join(' ')
}

/**
 * Turns any value into text. Never throws, also for proxies and getters that throw.
 *
 * @param budget Characters still to give. Big values stop early, as the entry is cut anyway.
 */
export function formatValue(
    value: unknown,
    budget = { left: MaxEntryLength + FilterLookahead },
) {
    try {
        return describe(value, 0, new Set(), budget)
    } catch {
        return '[Value]'
    }
}

function describe(
    value: unknown,
    depth: number,
    seen: Set<object>,
    budget: { left: number },
): string {
    if (budget.left <= 0) return '...'
    const before = budget.left
    const text = describeValue(value, depth, seen, budget)
    // Once for the whole text, which holds what the children took
    budget.left = before - text.length
    return text
}

function describeValue(
    value: unknown,
    depth: number,
    seen: Set<object>,
    budget: { left: number },
): string {
    switch (typeof value) {
        case 'string': {
            // Past the budget a text is cut, as the entry is cut there anyway
            const shown =
                value.length > budget.left
                    ? `${value.slice(0, Math.max(budget.left, 0))}...`
                    : value
            // A text inside a value can hold JSON, which has its quotes escaped once it is in quotes itself
            return depth ? JSON.stringify(hideSecrets(shown)) : shown
        }
        case 'number':
        case 'boolean':
        case 'undefined':
            return String(value)
        case 'bigint':
            return `${value}n`
        case 'symbol':
            return value.toString()
        case 'function':
            return `[Function ${value.name || 'anonymous'}]`
    }

    if (value === null) return 'null'
    if (value instanceof Error)
        return depth
            ? `[${value.name}: ${value.message}]`
            : getErrorStack(value)
    if (value instanceof Date)
        return Number.isNaN(value.getTime())
            ? 'Invalid Date'
            : value.toISOString()
    if (value instanceof Map) return `Map(${value.size})`
    if (value instanceof Set) return `Set(${value.size})`

    const object = value as object
    if (seen.has(object)) return '[Circular]'
    if (depth >= MaxDepth) return Array.isArray(object) ? '[Array]' : '[Object]'

    seen.add(object)
    try {
        const parts: string[] = []
        const keys = Array.isArray(object) ? null : Object.keys(object)
        const count = keys ? keys.length : (object as unknown[]).length

        for (let i = 0; i < Math.min(count, MaxItems); i++) {
            if (budget.left <= 0) {
                parts.push('...')
                break
            }
            if (!keys) {
                parts.push(
                    describe((object as unknown[])[i], depth + 1, seen, budget),
                )
                continue
            }

            let shown: string
            try {
                shown = describe(
                    (object as Record<string, unknown>)[keys[i]!],
                    depth + 1,
                    seen,
                    budget,
                )
            } catch {
                shown = '[Getter failed]'
            }
            parts.push(`${keys[i]}: ${shown}`)
        }
        if (count > MaxItems && budget.left > 0)
            parts.push(`... ${count - MaxItems} more`)

        if (!keys) return `[${parts.join(', ')}]`
        return parts.length ? `{ ${parts.join(', ')} }` : '{}'
    } finally {
        seen.delete(object)
    }
}
