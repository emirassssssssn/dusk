import { chooseLanguage } from '@duskcord/utils/intl'
import { afterEach, describe, expect, test } from 'vitest'
import { BuiltInThemes } from '../builtin'
import { translateTheme } from '../messages'
import tr, { descriptionsTr } from '../messages.tr'
import { parseThemeText } from '../parse'

afterEach(() => chooseLanguage(null))

describe('texts of the themes', () => {
    test('every theme that comes with Duskcord has its description translated', () => {
        expect(BuiltInThemes.length).toBeGreaterThanOrEqual(9)

        for (const theme of BuiltInThemes)
            expect(descriptionsTr).toHaveProperty([theme.description!])
    })

    test('no translation is left over from a description that is gone', () => {
        const known = new Set(BuiltInThemes.map(theme => theme.description))

        for (const text of Object.keys(descriptionsTr))
            expect(known).toContain(text)
    })

    test('translates a description, and leaves the themes of others alone', () => {
        const { description } = BuiltInThemes[0]!
        expect(translateTheme(description!)).toBe(description)

        chooseLanguage('tr')

        expect(translateTheme(description!)).toBe(descriptionsTr[description!])
        expect(translateTheme('My own theme')).toBe('My own theme')
    })

    test('says what is wrong with a theme in the language of the app', () => {
        expect(() => parseThemeText('nothing')).toThrow(
            'This is not a theme. A theme is JSON text.',
        )

        chooseLanguage('tr')

        expect(() => parseThemeText('nothing')).toThrow(tr.notJson as string)
    })
})
