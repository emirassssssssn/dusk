export type Kind = 'card' | 'iban' | 'id' | 'email' | 'phone' | 'ip' | 'key'

export interface Leak {
    kind: Kind
    /** With most of it hidden. */
    preview: string
}

interface Finder {
    name: string
    description: string
    regex: RegExp
    /** Returns the part that really is one, such as an IBAN with a valid check number. */
    read?(match: string): string | undefined
    /** Whether to look at links too. */
    isInLinks?: boolean
}

export const Finders: Record<Kind, Finder> = {
    card: {
        name: 'Card numbers',
        description: 'Credit and debit cards',
        regex: /(?<!\d)\d(?:[ -]?\d){12,15}(?!\d)/g,
        read: match => (isCard(digitsOf(match)) ? match : undefined),
    },
    iban: {
        name: 'Bank accounts',
        description: 'IBANs of most countries in and around Europe',
        regex: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}/gi,
        read: readIban,
    },
    id: {
        name: 'Turkish ID numbers',
        description: 'T.C. kimlik numarası',
        regex: /(?<!\d)[1-9]\d{10}(?!\d)/g,
        read: match => (isTurkishId(match) ? match : undefined),
    },
    email: {
        name: 'Email addresses',
        description: 'Such as name@example.com',
        regex: /[\w.%+-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}/gi,
    },
    phone: {
        name: 'Phone numbers',
        description: 'With a country code, or Turkish mobile numbers',
        regex: /(?<![\w+])(?:\+\d{1,3}[ ().-]{0,2}(?:\d[ ().-]{0,2}){6,11}\d|0 ?\(?5\d{2}\)?[ -]?\d{3}[ -]?\d{2}[ -]?\d{2})(?!\d)/g,
    },
    ip: {
        name: 'IP addresses',
        description: 'Public IPv4 addresses',
        regex: /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?!\.?\d)/g,
        read: match => (isPublicIp(match) ? match : undefined),
    },
    key: {
        name: 'Keys',
        description:
            'Private keys, webhooks, and sign-in keys of Discord, GitHub, and others',
        regex: new RegExp(
            [
                '-----BEGIN [A-Z ]*PRIVATE KEY-----',
                // Discord accounts and bots
                '\\b[MNO][\\w-]{23,27}\\.[\\w-]{6}\\.[\\w-]{27,}',
                'discord(?:app)?\\.com/api/webhooks/\\d+/[\\w-]+',
                // Amazon, GitHub, Slack, Google
                '\\b(?:AKIA|ASIA)[A-Z0-9]{16}\\b',
                '\\bgh[pousr]_[A-Za-z0-9]{36,}',
                '\\bgithub_pat_\\w{50,}',
                '\\bxox[abprs]-[\\w-]{10,}',
                '\\bAIza[\\w-]{35}',
                '\\bsk-[\\w-]{20,}',
            ].join('|'),
            'g',
        ),
        isInLinks: true,
    },
}

const LinkRegex = /https?:\/\/\S+|<[^<>\s]+>/g

const VisibleCharacters = 2
const MaxPreviewLength = 32

/** Finds private data in a message. Nothing leaves the phone. */
export function findLeaks(text: string, kinds: Record<Kind, boolean>): Leak[] {
    const withoutLinks = text.replace(LinkRegex, ' ')
    const leaks = new Map<string, Leak>()

    for (const kind of Object.keys(Finders) as Kind[]) {
        if (!kinds[kind]) continue

        const { regex, read, isInLinks } = Finders[kind]
        for (const [match] of (isInLinks ? text : withoutLinks).matchAll(
            regex,
        )) {
            const found = read ? read(match) : match
            if (found) leaks.set(found, { kind, preview: hide(found) })
        }
    }

    return [...leaks.values()]
}

/** Hides every letter and number but the last ones. */
function hide(text: string) {
    let visible = VisibleCharacters

    const hidden = Array.from(text)
        .reverse()
        .map(char => (/[a-z0-9]/i.test(char) && visible-- <= 0 ? '•' : char))
        .reverse()
        .join('')

    return hidden.slice(-MaxPreviewLength)
}

const digitsOf = (text: string) => text.replace(/\D/g, '')

/** First digits and lengths of Visa, Mastercard, Amex, Discover, and Troy. */
const CardRegex =
    /^(?:4(?:\d{12}|\d{15})|5[1-5]\d{14}|2[2-7]\d{14}|3[47]\d{13}|6(?:011|5\d{2})\d{12}|9792\d{12})$/

function isCard(digits: string) {
    if (!CardRegex.test(digits)) return false

    // Luhn's check number
    const sum = Array.from(digits)
        .reverse()
        .reduce((total, digit, index) => {
            const value = Number(digit) * (index % 2 ? 2 : 1)
            return total + (value > 9 ? value - 9 : value)
        }, 0)
    return sum % 10 === 0
}

const IbanLengths: Record<string, number> = {
    AE: 23,
    AT: 20,
    AZ: 28,
    BE: 16,
    BG: 22,
    CH: 21,
    CY: 28,
    CZ: 24,
    DE: 22,
    DK: 18,
    ES: 24,
    FI: 18,
    FR: 27,
    GB: 22,
    GE: 22,
    GR: 27,
    HR: 21,
    HU: 28,
    IE: 22,
    IT: 27,
    KZ: 20,
    LT: 20,
    LU: 20,
    LV: 21,
    NL: 18,
    NO: 15,
    PL: 28,
    PT: 25,
    RO: 24,
    SA: 24,
    SE: 24,
    SI: 19,
    SK: 24,
    TR: 26,
    UA: 29,
}

/** The match can have words after the IBAN, so only its length counts. */
function readIban(match: string) {
    const text = match.replace(/ /g, '').toUpperCase()
    const length = IbanLengths[text.slice(0, 2)]
    if (!length || text.length < length) return

    const iban = text.slice(0, length)
    const number = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, char =>
        String(char.charCodeAt(0) - 55),
    )
    // Too long for a number, so digit by digit
    const rest = Array.from(number).reduce(
        (value, digit) => (value * 10 + Number(digit)) % 97,
        0,
    )
    return rest === 1 ? iban : undefined
}

function isTurkishId(text: string) {
    const digits = Array.from(text, Number)
    const sumOf = (...indexes: number[]) =>
        indexes.reduce((sum, index) => sum + digits[index], 0)

    const odd = sumOf(0, 2, 4, 6, 8)
    const even = sumOf(1, 3, 5, 7)
    const tenth = (((odd * 7 - even) % 10) + 10) % 10
    return digits[9] === tenth && digits[10] === (odd + even + digits[9]) % 10
}

/** Addresses of networks at home, and of well-known name servers. */
const HarmlessIpRegex =
    /^(?:0|10|127|22[4-9]|2[3-5]\d|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01])|1\.[01]\.[01]\.1|8\.8\.[48]\.[48]|9\.9\.9\.9)(?:\.|$)/

function isPublicIp(text: string) {
    return (
        text.split('.').every(part => Number(part) < 256) &&
        !HarmlessIpRegex.test(text)
    )
}
