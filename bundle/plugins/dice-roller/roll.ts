/** Returns a number from 0 up to 1, like `Math.random`. */
type Random = () => number

const BraceRegex = /\{([^{}\n]{1,300})\}/g
const CodeRegex = /(```[\s\S]*?```|`[^`\n]+`)/

const DiceRegex = /^(\d{0,3})d(\d{1,4})\s*(?:([-+])\s*(\d{1,4}))?$/i
const RangeRegex = /^(\d{1,9})\s*-\s*(\d{1,9})$/
const ListRegex = /^(pick|seç|shuffle|karıştır)\s+(.+)$/i

const MaxDice = 100
/** Most dice with every result in the message. */
const MaxListedDice = 20

/** Replaces `{2d6}` and the like with a result, outside of code. */
export function replaceRolls(text: string, random: Random = Math.random) {
    return text
        .split(CodeRegex)
        .map((part, index) =>
            index % 2
                ? part
                : part.replace(
                      BraceRegex,
                      (match, inner: string) =>
                          roll(inner.trim(), random) ?? match,
                  ),
        )
        .join('')
}

function roll(text: string, random: Random): string | undefined {
    return (
        rollDice(text, random) ??
        rollRange(text, random) ??
        flipCoin(text, random) ??
        pickOrShuffle(text, random)
    )
}

/** A whole number from `min` to `max`. */
const numberFrom = (random: Random, min: number, max: number) =>
    min + Math.floor(random() * (max - min + 1))

function rollDice(text: string, random: Random) {
    const match = DiceRegex.exec(text)
    if (!match) return

    const count = Number(match[1] || 1)
    const sides = Number(match[2])
    if (!count || count > MaxDice || sides < 2) return

    const results = Array.from({ length: count }, () =>
        numberFrom(random, 1, sides),
    )
    const extra = Number(match[4] ?? 0) * (match[3] === '-' ? -1 : 1)
    const total = results.reduce((sum, result) => sum + result, extra)

    const name = text.replace(/\s/g, '').toLowerCase()
    const isSingle = count === 1 && !extra
    if (isSingle || count > MaxListedDice) return `🎲 ${name}: **${total}**`

    const extraText = extra ? ` ${match[3]} ${match[4]}` : ''
    return `🎲 ${name}: **${total}** (${results.join(' + ')}${extraText})`
}

function rollRange(text: string, random: Random) {
    const match = RangeRegex.exec(text)
    if (!match) return

    const [min, max] = [Number(match[1]), Number(match[2])]
    if (min >= max) return

    return `🎲 ${min}-${max}: **${numberFrom(random, min, max)}**`
}

function flipCoin(text: string, random: Random) {
    const isEnglish = /^(?:coin|flip)$/i.test(text)
    if (!isEnglish && !/^yazı tura$/i.test(text)) return

    const [heads, tails] = isEnglish ? ['Heads', 'Tails'] : ['Yazı', 'Tura']
    return `🪙 **${random() < 0.5 ? heads : tails}**`
}

function pickOrShuffle(text: string, random: Random) {
    const [, command, list] = ListRegex.exec(text) ?? []
    const items = list
        ?.split(list.includes('|') ? '|' : ',')
        .map(item => item.trim())
        .filter(Boolean)
    if (!items || items.length < 2) return

    if (/^(?:pick|seç)$/i.test(command))
        return `🎯 **${items[numberFrom(random, 0, items.length - 1)]}**`

    // Fisher-Yates
    for (let last = items.length - 1; last > 0; last--) {
        const other = numberFrom(random, 0, last)
        const item = items[last]
        items[last] = items[other]
        items[other] = item
    }

    return `🔀 ${items.map((item, i) => `**${i + 1}.** ${item}`).join(' ')}`
}
