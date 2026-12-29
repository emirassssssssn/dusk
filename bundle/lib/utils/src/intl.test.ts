import { beforeEach, describe, expect, test, vi } from 'vitest'
import {
    chooseLanguage,
    defineMessages,
    defineTranslations,
    getChosenLanguage,
    getDefinedMessages,
    getDefinedTranslations,
    getLanguage,
    inLanguage,
    languageOf,
    onChosenLanguageChange,
    onLanguageChange,
    setDiscordLocale,
} from './intl'

beforeEach(() => {
    chooseLanguage(null)
    setDiscordLocale(null)
})

describe('languageOf', () => {
    test('reads the language of a locale', () => {
        expect(languageOf('tr')).toBe('tr')
        expect(languageOf('tr-TR')).toBe('tr')
        expect(languageOf('TR_tr')).toBe('tr')
        expect(languageOf('en-US')).toBe('en')
        expect(languageOf('en-GB')).toBe('en')
    })

    test('knows no language without texts', () => {
        expect(languageOf('de')).toBeUndefined()
        expect(languageOf('')).toBeUndefined()
        expect(languageOf(null)).toBeUndefined()
        expect(languageOf(undefined)).toBeUndefined()
        expect(languageOf(5 as never)).toBeUndefined()
        // Names of Object.prototype are no languages
        expect(languageOf('constructor')).toBeUndefined()
        expect(languageOf('toString-x')).toBeUndefined()
    })
})

describe('the language', () => {
    test('is English until something else is known', () => {
        expect(getLanguage()).toBe('en')
        expect(getChosenLanguage()).toBeNull()
    })

    test('follows Discord', () => {
        setDiscordLocale('tr')
        expect(getLanguage()).toBe('tr')

        setDiscordLocale('en-US')
        expect(getLanguage()).toBe('en')
    })

    test('is English for a Discord in a language without texts', () => {
        setDiscordLocale('tr')
        setDiscordLocale('ja')
        expect(getLanguage()).toBe('en')
    })

    test('the choice of the user wins over Discord', () => {
        setDiscordLocale('tr')
        chooseLanguage('en')
        expect(getLanguage()).toBe('en')
        expect(getChosenLanguage()).toBe('en')

        setDiscordLocale('tr-TR')
        expect(getLanguage()).toBe('en')

        chooseLanguage(null)
        expect(getLanguage()).toBe('tr')
    })

    test('a choice that is no language follows Discord', () => {
        setDiscordLocale('tr')
        chooseLanguage('xx' as never)
        expect(getChosenLanguage()).toBeNull()
        expect(getLanguage()).toBe('tr')

        chooseLanguage('toString' as never)
        expect(getChosenLanguage()).toBeNull()
    })

    test('tells listeners once per change', () => {
        const listener = vi.fn()
        const remove = onLanguageChange(listener)

        setDiscordLocale('tr')
        setDiscordLocale('tr-TR')
        chooseLanguage('tr')
        expect(listener).toHaveBeenCalledTimes(1)

        chooseLanguage('en')
        expect(listener).toHaveBeenCalledTimes(2)

        remove()
        chooseLanguage(null)
        expect(listener).toHaveBeenCalledTimes(2)
    })

    test('a listener that fails stops no other', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        const listener = vi.fn()
        const removeBroken = onLanguageChange(() => {
            throw new Error('broken')
        })
        const remove = onLanguageChange(listener)

        setDiscordLocale('tr')
        expect(listener).toHaveBeenCalledTimes(1)
        expect(error).toHaveBeenCalledTimes(1)

        removeBroken()
        remove()
        error.mockRestore()
    })
})

describe('the choice', () => {
    test('tells its listeners, also when the texts stay the same', () => {
        setDiscordLocale('tr')

        const language = vi.fn()
        const choice = vi.fn()
        const removeLanguage = onLanguageChange(language)
        const removeChoice = onChosenLanguageChange(choice)

        // The language of Discord, chosen by hand
        chooseLanguage('tr')
        expect(getChosenLanguage()).toBe('tr')
        expect(choice).toHaveBeenCalledTimes(1)
        expect(language).not.toHaveBeenCalled()

        chooseLanguage(null)
        expect(choice).toHaveBeenCalledTimes(2)
        expect(language).not.toHaveBeenCalled()

        chooseLanguage('en')
        expect(choice).toHaveBeenCalledTimes(3)
        expect(language).toHaveBeenCalledTimes(1)

        removeLanguage()
        removeChoice()
    })

    test('stays quiet for the same choice, and for a change of Discord', () => {
        chooseLanguage('tr')

        const choice = vi.fn()
        const remove = onChosenLanguageChange(choice)

        chooseLanguage('tr')
        setDiscordLocale('en-US')
        expect(choice).not.toHaveBeenCalled()

        remove()
        chooseLanguage(null)
        expect(choice).not.toHaveBeenCalled()
    })

    test('knows the new language when its listeners run', () => {
        const seen: string[] = []
        const remove = onChosenLanguageChange(() => seen.push(getLanguage()))

        chooseLanguage('tr')
        remove()

        expect(seen).toEqual(['tr'])
    })
})

describe('defineMessages', () => {
    const m = defineMessages(
        {
            save: 'Save',
            found: (count: number) => `${count} found`,
            onlyEnglish: 'Only English',
        },
        { tr: { save: 'Kaydet', found: count => `${count} bulundu` } },
    )

    test('gives the text of the language at the time it is read', () => {
        expect(m.save).toBe('Save')
        expect(m.found(3)).toBe('3 found')

        setDiscordLocale('tr')
        expect(m.save).toBe('Kaydet')
        expect(m.found(3)).toBe('3 bulundu')

        chooseLanguage('en')
        expect(m.save).toBe('Save')
    })

    test('falls back to English for a text without a translation', () => {
        setDiscordLocale('tr')
        expect(m.onlyEnglish).toBe('Only English')
    })

    test('works without translations', () => {
        const plain = defineMessages({ hello: 'Hello' })
        setDiscordLocale('tr')
        expect(plain.hello).toBe('Hello')
    })

    test('has the keys of the English texts', () => {
        expect(Object.keys(m)).toEqual(['save', 'found', 'onlyEnglish'])
    })

    test('keeps every table for the tests', () => {
        const before = getDefinedMessages().length
        const en = { one: 'One' }
        defineMessages(en, { tr: { one: 'Bir' } })

        expect(getDefinedMessages()).toHaveLength(before + 1)
        expect(getDefinedMessages().at(-1)).toEqual({
            en,
            translations: { tr: { one: 'Bir' } },
        })
    })
})

describe('defineTranslations', () => {
    const translate = defineTranslations({
        tr: { Stopped: 'Durduruldu', constructor: 'kurucu' },
    })

    test('translates a text by its English text', () => {
        expect(translate('Stopped')).toBe('Stopped')

        setDiscordLocale('tr')
        expect(translate('Stopped')).toBe('Durduruldu')
    })

    test('leaves a text without a translation as it is', () => {
        setDiscordLocale('tr')
        expect(translate('Something else')).toBe('Something else')
        expect(translate('')).toBe('')
    })

    test("takes no text from the object's prototype", () => {
        const plain = defineTranslations({ tr: {} })
        setDiscordLocale('tr')
        expect(plain('constructor')).toBe('constructor')
        expect(plain('toString')).toBe('toString')
        // Only what the table has itself
        expect(translate('constructor')).toBe('kurucu')
    })

    test('keeps every table for the tests', () => {
        const before = getDefinedTranslations().length
        const translations = { tr: { One: 'Bir' } }
        defineTranslations(translations)

        expect(getDefinedTranslations()).toHaveLength(before + 1)
        expect(getDefinedTranslations().at(-1)).toBe(translations)
    })
})

describe('inLanguage', () => {
    const m = defineMessages({ save: 'Save' }, { tr: { save: 'Kaydet' } })

    test('gives the texts of one language while the function runs', () => {
        setDiscordLocale('tr')
        expect(inLanguage('en', () => m.save)).toBe('Save')
        expect(m.save).toBe('Kaydet')

        chooseLanguage('en')
        expect(inLanguage('tr', () => m.save)).toBe('Kaydet')
        expect(getLanguage()).toBe('en')
    })

    test('tells no listener', () => {
        const listener = vi.fn()
        const remove = onLanguageChange(listener)
        inLanguage('tr', () => m.save)

        expect(listener).not.toHaveBeenCalled()
        remove()
    })

    test('goes back to the language when the function fails', () => {
        setDiscordLocale('tr')
        expect(() =>
            inLanguage('en', () => {
                throw new Error('broken')
            }),
        ).toThrow('broken')
        expect(getLanguage()).toBe('tr')
    })
})

describe('the file', () => {
    test('imports nothing but types, as texts are read before React is there', async () => {
        const { readFileSync } = await import('node:fs')
        const source = readFileSync(
            new URL('./intl.ts', import.meta.url),
            'utf8',
        )

        const imports = source.match(/^import (?!type )[^\n]*$/gm) ?? []
        expect(imports).toEqual([])
    })
})
