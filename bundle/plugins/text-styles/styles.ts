export interface TextStyle {
    name: string
    /** Changes one piece of plain text. */
    change(text: string): string
    /** Puts the pieces in the opposite order too. */
    isBackwards?: boolean
    /** Works on words, so links and mentions count as words. */
    isForWords?: boolean
}

/** Code, mentions, emojis, timestamps, and links, which must stay as they are. */
const KeepRegex =
    /(```[\s\S]*?```|`[^`\n]+`|<[^<>\s]+>|https?:\/\/\S+|@everyone|@here)/

const Letters = 'abcdefghijklmnopqrstuvwxyz'
const Digits = '0123456789'

const SmallLetters = 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ'
const TinyLetters = 'ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖqʳˢᵗᵘᵛʷˣʸᶻ'
const TinyDigits = '⁰¹²³⁴⁵⁶⁷⁸⁹'
const FlippedLetters = 'ɐqɔpǝɟƃɥᴉɾʞlɯuodbɹsʇnʌʍxʎz'
const FlippedDigits = '0ƖZƐㄣϛ9ㄥ86'

const FirstRegionalIndicator = 0x1f1e6
/** Puts the character before it into a key. */
const Keycap = '️⃣'
/** Distance between `!` and its wide form. */
const WideOffset = 0xfee0
const WideSpace = '　'

const LatinLetters = new Map([
    ['ç', 'c'],
    ['ğ', 'g'],
    ['ı', 'i'],
    ['ö', 'o'],
    ['ş', 's'],
    ['ü', 'u'],
])

const toSmall = createMap(Letters, SmallLetters)
const toTiny = createMap(Letters + Digits, TinyLetters + TinyDigits)
const toFlipped = createMap(
    `${Letters + Digits}.,?!'()[]{}<>&_`,
    `${FlippedLetters + FlippedDigits}˙'¿¡,)(][}{><⅋‾`,
)

export const Styles: TextStyle[] = [
    { name: 'mock', change: mock },
    { name: 'small', change: text => mapText(text, toSmall) },
    { name: 'tiny', change: text => mapText(text, toTiny) },
    { name: 'wide', change: widen },
    {
        name: 'flip',
        change: text => reverse(mapText(text, toFlipped)),
        isBackwards: true,
    },
    { name: 'reverse', change: reverse, isBackwards: true },
    { name: 'emoji', change: toEmoji },
    { name: 'upper', change: text => text.toLocaleUpperCase() },
    { name: 'lower', change: text => text.toLocaleLowerCase() },
    {
        name: 'clap',
        change: text => text.trim().split(/\s+/).join(' 👏 '),
        isForWords: true,
    },
    {
        name: 'spoiler',
        change: text => text.replace(/\S+/g, word => `||${word}||`),
        isForWords: true,
    },
]

/** Changes a message such as `.mock hello`, and leaves others alone. */
export function styleText(text: string, prefix: string): string {
    if (!prefix || !text.startsWith(prefix)) return text

    const [, name, body] =
        /^(\S+)\s+(\S[\s\S]*)$/.exec(text.slice(prefix.length)) ?? []
    const style = Styles.find(style => style.name === name?.toLowerCase())
    return style ? applyStyle(body, style) : text
}

export function applyStyle(
    text: string,
    { change, isBackwards, isForWords }: TextStyle,
): string {
    if (isForWords) return change(text)

    const parts = text
        .split(KeepRegex)
        .map((part, index) => (index % 2 ? part : change(part)))
    return (isBackwards ? parts.reverse() : parts).join('')
}

function createMap(from: string, to: string) {
    const targets = Array.from(to)
    return new Map(Array.from(from, (char, i) => [char, targets[i]]))
}

/** The character that every style has, such as `s` for `Ş`. */
function simplify(char: string) {
    const lower = char === 'İ' ? 'i' : char.toLowerCase()
    return LatinLetters.get(lower) ?? lower
}

function mapText(text: string, map: Map<string, string>) {
    return Array.from(text, char => map.get(simplify(char)) ?? char).join('')
}

function reverse(text: string) {
    return Array.from(text).reverse().join('')
}

function mock(text: string) {
    let isUpper = true

    return Array.from(text, char => {
        const [lower, upper] = [char.toLowerCase(), char.toUpperCase()]
        if (lower === upper) return char

        isUpper = !isUpper
        return isUpper ? upper : lower
    }).join('')
}

function widen(text: string) {
    return Array.from(text, char => {
        if (char === ' ') return WideSpace

        const code = char.charCodeAt(0)
        return code > 0x20 && code < 0x7f
            ? String.fromCharCode(code + WideOffset)
            : char
    }).join('')
}

function toEmoji(text: string) {
    return Array.from(text, char => {
        const index = Letters.indexOf(simplify(char))
        // Two letters without a space between them can become a flag
        if (index !== -1)
            return `${String.fromCodePoint(FirstRegionalIndicator + index)} `

        return Digits.includes(char) ? `${char + Keycap} ` : char
    })
        .join('')
        .replace(/ {2,}/g, '   ')
        .trimEnd()
}
