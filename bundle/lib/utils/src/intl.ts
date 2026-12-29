// Texts are read before React is there, so nothing here may import it.
// Hooks and other parts for components are in `intl/react.ts`.
import type { Nullish } from '@duskcord/utils/types'

/** Languages with texts, each by its own name. Every text exists in English. */
export const Languages = {
    en: 'English',
    tr: 'Türkçe',
} as const

export type Language = keyof typeof Languages

/** A text, or a function that makes one from values. */
export type Message = string | ((...args: never[]) => string)

export type Messages = Record<string, Message>

/** Texts of another language: the keys of the English texts, each of the same kind. */
export type Translation<M extends Messages> = {
    [K in keyof M]: M[K] extends (...args: infer A) => string
        ? (...args: A) => string
        : string
}

export type Translations<M extends Messages> = {
    [L in Exclude<Language, 'en'>]?: Partial<Translation<M>>
}

/** Translations of texts made elsewhere, by their English text. */
export type TextTranslations = {
    [L in Exclude<Language, 'en'>]?: Record<string, string>
}

/** Language the user chose for Duskcord, or `null` to follow Discord. */
let chosen: Language | null = null
/** Language of Discord, while Duskcord has texts for it. */
let discord: Language | undefined
let current: Language = 'en'

const listeners = new Set<() => void>()
const choiceListeners = new Set<() => void>()

/** For tests: every table that was defined. */
const defined: { en: Messages; translations: Translations<Messages> }[] = []
const definedTexts: TextTranslations[] = []

/**
 * Returns the language of a locale such as `tr` or `en-US`.
 *
 * @returns `undefined` for a locale without texts.
 */
export function languageOf(locale: string | Nullish): Language | undefined {
    if (typeof locale !== 'string') return

    const [language] = locale.toLowerCase().split(/[-_]/)
    if (Object.hasOwn(Languages, language!)) return language as Language
}

/** Returns the language that texts are in right now. */
export function getLanguage(): Language {
    return current
}

/** Returns the language the user chose, or `null` while Duskcord follows Discord. */
export function getChosenLanguage(): Language | null {
    return chosen
}

/**
 * Sets the language of Duskcord's texts.
 *
 * @param language `null` to follow Discord.
 */
export function chooseLanguage(language: Language | null) {
    const next =
        language && Object.hasOwn(Languages, language) ? language : null
    const changed = next !== chosen

    chosen = next
    update()
    // The texts stay the same when the choice is the language of Discord
    if (changed) notify(choiceListeners)
}

/** Tells Duskcord the locale of Discord, such as `tr` or `en-US`. */
export function setDiscordLocale(locale: string | Nullish) {
    discord = languageOf(locale)
    update()
}

function update() {
    const next = chosen ?? discord ?? 'en'
    if (next === current) return

    current = next
    notify(listeners)
}

function notify(listeners: Set<() => void>) {
    for (const listener of [...listeners])
        try {
            listener()
        } catch (e) {
            console.error('A listener of the language failed', e)
        }
}

/**
 * Calls the listener whenever the language of the texts changes.
 *
 * @returns A function that removes the listener.
 */
export function onLanguageChange(listener: () => void) {
    listeners.add(listener)

    return () => {
        listeners.delete(listener)
    }
}

/**
 * Calls the listener whenever the user chooses another language, or to follow Discord.
 * The texts can stay the same, which is when {@link onLanguageChange} stays quiet.
 *
 * @returns A function that removes the listener.
 */
export function onChosenLanguageChange(listener: () => void) {
    choiceListeners.add(listener)

    return () => {
        choiceListeners.delete(listener)
    }
}

/**
 * Defines texts in English, with their translations.
 *
 * Read a text at the time it is shown, not when the file loads, as the language can change.
 * A text without a translation is shown in English.
 *
 * @example
 * ```ts
 * const m = defineMessages(
 *     { save: 'Save', found: (count: number) => `${count} found` },
 *     { tr: { save: 'Kaydet', found: count => `${count} bulundu` } },
 * )
 *
 * m.save // 'Kaydet' while the language is Turkish
 * m.found(3)
 * ```
 */
export function defineMessages<M extends Messages>(
    en: M,
    translations: Translations<M> = {},
): M {
    defined.push({ en, translations })

    const messages = {} as M
    for (const key of Object.keys(en) as (keyof M & string)[])
        Object.defineProperty(messages, key, {
            enumerable: true,
            get: () =>
                (current === 'en' ? undefined : translations[current]?.[key]) ??
                en[key],
        })

    return messages
}

/**
 * Makes a function that translates English texts made elsewhere, such as by the loader.
 *
 * A text without a translation stays as it is.
 *
 * @example
 * ```ts
 * const translate = defineTranslations({ tr: { Stopped: 'Durduruldu' } })
 *
 * translate('Stopped') // 'Durduruldu' while the language is Turkish
 * translate('Something else') // 'Something else'
 * ```
 */
export function defineTranslations(translations: TextTranslations) {
    definedTexts.push(translations)

    return (text: string) => {
        const table = current === 'en' ? undefined : translations[current]
        return table && Object.hasOwn(table, text) ? table[text]! : text
    }
}

/**
 * Runs a function with the texts of one language, whatever the language is.
 * For texts that leave the app, such as a report for the developers.
 *
 * Tells no listener. The function has to finish before it returns.
 */
export function inLanguage<T>(language: Language, run: () => T): T {
    const before = current
    current = language
    try {
        return run()
    } finally {
        current = before
    }
}

/** For tests: returns every table that was defined so far. */
export function getDefinedMessages(): readonly {
    en: Messages
    translations: Translations<Messages>
}[] {
    return defined
}

/** For tests: returns the translations of every `defineTranslations` so far. */
export function getDefinedTranslations(): readonly TextTranslations[] {
    return definedTexts
}
