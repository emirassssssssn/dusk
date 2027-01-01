const ExpressionRegex = /\{=([^{}\n]{1,200})\}/g
const CodeRegex = /(```[\s\S]*?```|`[^`\n]+`)/

const PartRegex = /\s*(\d+(?:[.,]\d+)?|[.,]\d+|\*\*|[-+*/^%()×÷−√]|[a-zπ]+)\s*/y
const ValueStartRegex = /^(?:[\d.,(√π]|(?:pi|sqrt|abs|round|floor|ceil)$)/

const Functions = new Map<string, (value: number) => number>([
    ['√', Math.sqrt],
    ['sqrt', Math.sqrt],
    ['abs', Math.abs],
    ['round', Math.round],
    ['floor', Math.floor],
    ['ceil', Math.ceil],
])

/** Replaces calculations such as `{= 12 * 3}` with the result, outside of code. */
export function replaceCalculations(text: string, keepQuestion = false) {
    return text
        .split(CodeRegex)
        .map((part, index) =>
            index % 2
                ? part
                : part.replace(ExpressionRegex, (match, inner: string) => {
                      const result = calculate(inner)
                      if (result === undefined) return match
                      return keepQuestion
                          ? `${toReadable(inner)} = ${result}`
                          : String(result)
                  }),
        )
        .join('')
}

/** Without stars, which Discord reads as bold or italic. */
const toReadable = (expression: string) =>
    expression.trim().replace(/\*\*/g, '^').replace(/\*/g, '×')

/** The result, or undefined for something that isn't a calculation. */
export function calculate(expression: string): number | undefined {
    const parts = splitParts(expression.toLowerCase())
    if (!parts) return

    try {
        const value = readAll(parts)
        // Hides errors such as 0.1 + 0.2 = 0.30000000000000004
        return Number.isFinite(value)
            ? Number(value.toPrecision(12))
            : undefined
    } catch {
        return undefined
    }
}

function splitParts(expression: string): string[] | undefined {
    const parts: string[] = []

    PartRegex.lastIndex = 0
    while (PartRegex.lastIndex < expression.length) {
        const match = PartRegex.exec(expression)
        if (!match) return
        parts.push(match[1])
    }

    return parts
}

function readNumber(part: string) {
    // 1,500 is a different number in English and in Turkish
    if (/,\d{3}$/.test(part)) throw new Error('Ambiguous number')
    return Number(part.replace(',', '.'))
}

/** Throws for parts that don't make a calculation. */
function readAll(parts: string[]): number {
    let position = 0
    /** Whether the last value was a percentage on its own, as in `100 + 20%`. */
    let isPercentage = false

    const peek = () => parts[position]
    const take = (...options: string[]) =>
        options.includes(peek()) ? parts[position++] : undefined

    function sum(): number {
        let value = product()

        for (;;) {
            const operator = take('+', '-', '−')
            if (!operator) return value

            const right = product()
            const amount = isPercentage ? value * right : right
            value += operator === '+' ? amount : -amount
        }
    }

    function product(): number {
        let value = signed()

        for (;;) {
            const operator =
                take('*', '×', 'x', '/', '÷', '%', 'mod', 'of') ??
                // 2(3 + 4)
                (peek() === '(' ? '*' : undefined)
            if (!operator) return value

            const right = signed()
            isPercentage = false

            if (operator === '/' || operator === '÷') value /= right
            else if (operator === '%' || operator === 'mod') value %= right
            else value *= right
        }
    }

    function signed(): number {
        if (take('-', '−')) return -signed()
        if (take('+')) return signed()
        return power()
    }

    function power(): number {
        const base = percentage()
        if (!take('^', '**')) return base

        const value = base ** signed()
        isPercentage = false
        return value
    }

    function percentage(): number {
        const value = single()
        isPercentage = false

        // `10 % 3` is the remainder
        const next = parts[position + 1] ?? ''
        if (peek() !== '%' || ValueStartRegex.test(next)) return value

        position++
        isPercentage = true
        return value / 100
    }

    function single(): number {
        const part = parts[position++]
        if (part === undefined) throw new Error('Unexpected end')

        if (/^[\d.,]/.test(part)) return readNumber(part)
        if (part === 'pi' || part === 'π') return Math.PI

        if (part === '(') {
            const value = sum()
            if (!take(')')) throw new Error('Missing parenthesis')
            return value
        }

        const apply = Functions.get(part)
        if (!apply) throw new Error(`Unknown word ${part}`)
        return apply(single())
    }

    const value = sum()
    if (position < parts.length) throw new Error('Unexpected text')
    return value
}
