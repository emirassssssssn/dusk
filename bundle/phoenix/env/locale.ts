/**
 * Dates, numbers and the order of words in the user's language.
 *
 * The engine knows no languages. It writes every date the same way and sorts words by the numbers of their letters.
 * Android knows them, so the app answers these questions, the same way React Native's engine asks Android in the
 * other client.
 */

import { callApp } from '../native/app'

/** What a script asks for, such as `{ month: 'long' }`. The app reads the fields it knows. */
type Options = object | null | undefined

/** The first language of what a script gave, which can be one or a list. */
function languageOf(locales: unknown): string | null {
    if (typeof locales === 'string') return locales
    if (Array.isArray(locales) && typeof locales[0] === 'string')
        return locales[0]
    return null
}

type DateParts = 'both' | 'date' | 'time'

function dateFormatter(parts: DateParts, plain: (this: Date) => string) {
    return function (this: Date, locales?: unknown, options?: Options): string {
        const time = this.getTime()
        if (Number.isNaN(time)) return 'Invalid Date'

        return (
            callApp<string>(
                'formatDate',
                time,
                parts,
                languageOf(locales),
                options ?? null,
            ) ?? plain.call(this)
        )
    }
}

/** Keys that put words in order, by language, strictness and word. Asked once per word. */
const sortKeys = new Map<string, string | null>()
const MaxSortKeys = 4000

function sortKey(
    text: string,
    language: string | null,
    options: Options,
): string | null {
    const asked = (options ?? {}) as {
        sensitivity?: unknown
        numeric?: unknown
    }
    const strictness =
        typeof asked.sensitivity === 'string' ? asked.sensitivity : 'variant'
    const numbers = asked.numeric === true
    const id = `${language ?? ''}|${strictness}|${numbers ? 1 : 0}|${text}`

    let key = sortKeys.get(id)
    if (key === undefined) {
        if (sortKeys.size >= MaxSortKeys) sortKeys.clear()
        key =
            callApp<string>(
                'collationKey',
                text,
                language,
                strictness,
                numbers,
            ) ?? null
        sortKeys.set(id, key)
    }

    return key
}

export function installLocale() {
    const date = Date.prototype
    const number = Number.prototype
    const text = String.prototype

    const plainNumber = number.toLocaleString
    const plainCompare = text.localeCompare

    date.toLocaleString = dateFormatter('both', date.toLocaleString)
    date.toLocaleDateString = dateFormatter('date', date.toLocaleDateString)
    date.toLocaleTimeString = dateFormatter('time', date.toLocaleTimeString)

    number.toLocaleString = function (
        this: number,
        locales?: unknown,
        options?: Options,
    ): string {
        const value = Number(this)
        if (!Number.isFinite(value)) return plainNumber.call(this)

        return (
            callApp<string>(
                'formatNumber',
                value,
                languageOf(locales),
                options ?? null,
            ) ?? plainNumber.call(this)
        )
    }

    text.localeCompare = function (
        this: string,
        that: string,
        locales?: unknown,
        options?: Options,
    ): number {
        const own = String(this)
        const other = String(that)
        if (own === other) return 0

        const language = languageOf(locales)
        const a = sortKey(own, language, options)
        const b = sortKey(other, language, options)
        if (a === null || b === null) return plainCompare.call(own, other)

        return a < b ? -1 : a > b ? 1 : 0
    }
}
