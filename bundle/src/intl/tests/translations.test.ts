import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
    getDefinedMessages,
    getDefinedTranslations,
    Languages,
} from '@duskcord/utils/intl'
import { describe, expect, test } from 'vitest'
import type { Language, Message } from '@duskcord/utils/intl'

const root = fileURLToPath(new URL('../../..', import.meta.url))

/** Every `messages.ts` of the app and its libraries. */
function messageFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const path = join(directory, entry.name)

        if (entry.isDirectory())
            return entry.name === 'node_modules' ? [] : messageFiles(path)
        return entry.name === 'messages.ts' ? [path] : []
    })
}

const files = [
    ...messageFiles(join(root, 'src')),
    ...messageFiles(join(root, 'lib')),
]

for (const file of files) await import(pathToFileURL(file).href)

const translated = (Object.keys(Languages) as Language[]).filter(
    language => language !== 'en',
)

/** Marks that `fill` puts elements at. */
const marksOf = (text: string) =>
    [...text.matchAll(/\{\w+\}/g)].map(String).sort()

/** How a text ends, which a translation has to keep. */
const endOf = (text: string) => /(\.\.\.|[.?!:…])?$/.exec(text.trimEnd())![0]

/** Line breaks and spaces around a text, which the place that shows it counts on. */
const shapeOf = (text: string) => ({
    start: /^\s*/.exec(text)![0],
    end: /\s*$/.exec(text)![0],
    paragraphs: text.split('\n\n').length,
})

/** Values that show up in the text a message makes of them. */
const stringArgs = (count: number) =>
    Array.from({ length: count }, (_, index) => `⟦${index}⟧`)
const numberArgs = (count: number) =>
    Array.from({ length: count }, (_, index) => 7001 + index)

/** Calls a message with values that can be found again in its text. */
function sample(message: (...args: never[]) => string, count: number) {
    for (const args of [stringArgs(count), numberArgs(count)])
        try {
            const text = message(...(args as never[]))
            if (typeof text === 'string')
                return { args: args.map(String), text }
        } catch {
            // Takes values of another kind
        }
}

function check(en: Message, other: Message, where: string) {
    expect(typeof other, where).toBe(typeof en)

    if (typeof en === 'string') {
        const text = other as string

        expect(text.trim(), where).not.toBe('')
        expect(marksOf(text), where).toEqual(marksOf(en))
        // A text of one letter, such as the mark between whole and fraction, is no sentence
        if ([...en].length > 1) expect(endOf(text), where).toBe(endOf(en))
        expect(shapeOf(text), where).toEqual(shapeOf(en))
        return
    }

    // A translation may leave its last values out, so the count comes from English
    const count = Math.max(en.length, (other as typeof en).length)
    const original = sample(en, count)
    if (!original) return

    const text = sample(other as typeof en, count)?.text
    expect(text, where).toBeTypeOf('string')

    for (const arg of original.args)
        if (original.text.includes(arg))
            expect(text, `${where}: ${arg}`).toContain(arg)
    expect(endOf(text!), where).toBe(endOf(original.text))
    expect(shapeOf(text!), where).toEqual(shapeOf(original.text))
}

describe('translations', () => {
    test('there are texts to check', () => {
        expect(files.length).toBeGreaterThanOrEqual(7)
        expect(getDefinedMessages().length).toBeGreaterThanOrEqual(7)
        expect(getDefinedTranslations().length).toBeGreaterThanOrEqual(3)
    })

    test('every file of translations belongs to a language', () => {
        const names = files.flatMap(file =>
            readdirSync(join(file, '..')).filter(name =>
                /^messages\.\w+\.ts$/.test(name),
            ),
        )

        expect(names.length).toBeGreaterThan(0)
        for (const name of names)
            expect(Object.keys(Languages)).toContain(name.split('.')[1])
    })

    test.each(translated)('every text has its %s translation', language => {
        let checked = 0

        for (const { en, translations } of getDefinedMessages()) {
            const table = translations[language]
            expect(table, Object.keys(en).join(', ')).toBeDefined()

            // Nothing left over from a text that is gone
            expect(Object.keys(table!).sort()).toEqual(Object.keys(en).sort())

            for (const [key, message] of Object.entries(en)) {
                check(message, table![key]!, `${language}: ${key}`)
                checked++
            }
        }

        expect(checked).toBeGreaterThan(400)
    })

    test.each(translated)(
        'texts made elsewhere keep their shape in %s',
        language => {
            let checked = 0

            for (const translations of getDefinedTranslations()) {
                const table = translations[language]
                expect(table).toBeDefined()

                for (const [en, text] of Object.entries(table!)) {
                    check(en, text, `${language}: ${en}`)
                    checked++
                }
            }

            expect(checked).toBeGreaterThan(40)
        },
    )

    test('message files import the language core and their translations only', () => {
        // Some of them load before React is there, and a text needs nothing else
        const allowed = /^(@duskcord\/utils\/intl|\.\/messages(\.\w+)?)$/

        const sources = files.flatMap(file => {
            const directory = join(file, '..')

            return readdirSync(directory)
                .filter(name => /^messages(\.\w+)?\.ts$/.test(name))
                .map(name => join(directory, name))
        })
        expect(sources.length).toBeGreaterThan(files.length)

        for (const source of sources) {
            const imports = [
                ...readFileSync(source, 'utf8').matchAll(
                    /^import (?!type )[^'"]*['"]([^'"]+)['"]/gm,
                ),
            ].map(match => match[1]!)

            for (const specifier of imports)
                expect(specifier, source).toMatch(allowed)
        }
    })

    test('no message file keeps texts outside of a table', () => {
        // A table that isn't passed to defineMessages would never be shown translated
        for (const file of files) {
            const source = readFileSync(file, 'utf8')
            expect(source, file).toMatch(/define(Messages|Translations)\(/)
        }
    })
})
