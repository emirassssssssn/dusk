import { describe, expect, test } from 'vitest'
import {
    findLinks,
    folderOf,
    isInFolder,
    linksOf,
    MaxCardsPerMessage,
    MaxLinksPerMessage,
    mayHaveLinks,
    pickOffers,
    textsOf,
} from '../links'

const Zip =
    'https://github.com/duskcord/plugins/releases/download/notes-1.0.0/notes-1.0.0.zip'
const OtherZip =
    'https://github.com/duskcord/plugins/releases/download/dice-2.1.0/dice-2.1.0.zip'

describe('findLinks', () => {
    test('finds nothing in a text without a link', () => {
        expect(findLinks('')).toEqual([])
        expect(findLinks('hello there')).toEqual([])
        expect(findLinks('http://example.com/a.zip')).toEqual([])
    })

    test('finds a link that stands alone', () => {
        expect(findLinks(Zip)).toEqual([Zip])
    })

    test('finds a link inside a sentence', () => {
        expect(findLinks(`Try this: ${Zip} and tell me.`)).toEqual([Zip])
    })

    test('drops the marks that end a sentence', () => {
        expect(findLinks(`Here it is: ${Zip}.`)).toEqual([Zip])
        expect(findLinks(`Is it ${Zip}?`)).toEqual([Zip])
        expect(findLinks(`**${Zip}**`)).toEqual([Zip])
        expect(findLinks(`${Zip},`)).toEqual([Zip])
    })

    test('reads a link in Markdown form', () => {
        expect(findLinks(`[Download the ZIP file](${Zip})`)).toEqual([Zip])
        expect(findLinks(`[Download the ZIP file](<${Zip}>)`)).toEqual([Zip])
        expect(findLinks(`<${Zip}>`)).toEqual([Zip])
    })

    test('keeps the order and gives each link once', () => {
        expect(findLinks(`${OtherZip} ${Zip} ${OtherZip}`)).toEqual([
            OtherZip,
            Zip,
        ])
    })

    test('splits links on separate lines', () => {
        expect(findLinks(`${Zip}\n${OtherZip}`)).toEqual([Zip, OtherZip])
    })

    test('keeps a query and a fragment', () => {
        const link = 'https://example.com/a.zip?x=1&y=2#top'
        expect(findLinks(`see ${link} now`)).toEqual([link])
    })

    test('does not read past its limit', () => {
        const text = `${'a'.repeat(20_000)} ${Zip}`
        expect(findLinks(text)).toEqual([])
    })

    test('stops after the most links of a message', () => {
        const text = Array.from(
            { length: MaxLinksPerMessage + 10 },
            (_, i) => `https://example.com/${i}`,
        ).join(' ')

        const links = findLinks(text)
        expect(links).toHaveLength(MaxLinksPerMessage)
        expect(links[0]).toBe('https://example.com/0')
        expect(findLinks(text, 2)).toHaveLength(2)
        expect(findLinks(text, 0)).toEqual([])
    })

    test('cuts the marks at the end, however many', () => {
        expect(findLinks(`${Zip}...!!?`)).toEqual([Zip])
        expect(findLinks('https://...')).toEqual(['https://'])
    })

    test('reads a long run of marks inside a link without trying it over and over', () => {
        // A pattern that looks for marks at the end would start again at every dot
        const link = `https://example.com/${'.'.repeat(15_000)}a`
        const started = Date.now()

        expect(findLinks(`${link} ${Zip}`)).toEqual([link, Zip])
        expect(Date.now() - started).toBeLessThan(200)
    })
})

describe('folderOf', () => {
    test('gives the folder that the index is in', () => {
        expect(
            folderOf(
                'https://github.com/duskcord/duskcord/releases/download/plugins/index.json',
            ),
        ).toBe(
            'https://github.com/duskcord/duskcord/releases/download/plugins/',
        )
        expect(folderOf('https://example.com/index.json')).toBe(
            'https://example.com/',
        )
        expect(folderOf('https://example.com/plugins/')).toBe(
            'https://example.com/plugins/',
        )
    })

    test('leaves the query out', () => {
        expect(folderOf('https://example.com/a/index.json?x=/b/')).toBe(
            'https://example.com/a/',
        )
    })

    test.each([
        ['an address without a folder', 'https://example.com'],
        [
            'an address that is not https',
            'http://example.com/plugins/index.json',
        ],
        ['a file on the phone', 'file:///sdcard/index.json'],
        ['no address', ''],
        ['an address with a space', 'https://exa mple.com/a/index.json'],
    ])('gives nothing for %s', (_, url) => {
        expect(folderOf(url)).toBeUndefined()
    })
})

describe('isInFolder', () => {
    const folder = 'https://example.com/plugins/'

    test('says yes for a file of the repository', () => {
        expect(
            isInFolder('https://example.com/plugins/notes-1.0.0.zip', folder),
        ).toBe(true)
        expect(
            isInFolder('https://example.com/plugins/v1/notes.zip?x=1', folder),
        ).toBe(true)
    })

    test.each([
        ['another site', 'https://other.example/plugins/notes.zip'],
        ['another folder of the site', 'https://example.com/notes.zip'],
        [
            'a folder with a name that starts the same',
            'https://example.com/plugins2/a.zip',
        ],
        [
            'a site with a name that starts the same',
            'https://example.com.evil.test/plugins/a.zip',
        ],
        ['the folder itself', 'https://example.com/plugins/'],
        [
            'an address that climbs out',
            'https://example.com/plugins/../secret/a.zip',
        ],
        [
            'an address that climbs out at its end',
            'https://example.com/plugins/v1/..',
        ],
        ['an address with a dot folder', 'https://example.com/plugins/./a.zip'],
    ])('says no for %s', (_, url) => {
        expect(isInFolder(url, folder)).toBe(false)
    })

    test('keeps a file whose name has dots', () => {
        expect(isInFolder('https://example.com/plugins/a..b.zip', folder)).toBe(
            true,
        )
        expect(
            isInFolder('https://example.com/plugins/.hidden.zip', folder),
        ).toBe(true)
        // Dots in the query are no folders
        expect(
            isInFolder('https://example.com/plugins/a.zip?next=../b', folder),
        ).toBe(true)
    })
})

describe('textsOf', () => {
    test('gives the text of the message', () => {
        expect(textsOf({ content: 'hello' })).toEqual(['hello'])
    })

    test('gives the texts of the embeds', () => {
        const message = {
            content: '',
            embeds: [
                {
                    url: 'https://example.com',
                    rawTitle: 'Notes 1.0.0',
                    rawDescription: 'A plugin',
                    fields: [
                        { rawName: 'Download', rawValue: `[ZIP](<${Zip}>)` },
                        { rawName: 'Version', rawValue: '1.0.0' },
                    ],
                },
            ],
        }

        expect(textsOf(message)).toEqual([
            'https://example.com',
            'Notes 1.0.0',
            'A plugin',
            'Download',
            `[ZIP](<${Zip}>)`,
            'Version',
            '1.0.0',
        ])
    })

    test('skips what is not text', () => {
        const message = {
            content: 12,
            embeds: [
                null,
                'text',
                { rawTitle: 4, fields: 'none' },
                { fields: [null, 7, { rawValue: { a: 1 } }] },
            ],
        }

        expect(textsOf(message)).toEqual([])
        expect(textsOf({})).toEqual([])
        expect(textsOf({ embeds: 'none' })).toEqual([])
    })
})

describe('mayHaveLinks', () => {
    test('says no for a plain message', () => {
        expect(mayHaveLinks({ content: 'hello', embeds: [] })).toBe(false)
        expect(mayHaveLinks({})).toBe(false)
        expect(mayHaveLinks({ content: null, embeds: null })).toBe(false)
    })

    test('says yes for a link in the text', () => {
        expect(mayHaveLinks({ content: Zip, embeds: [] })).toBe(true)
    })

    test('says yes for a message with an embed', () => {
        expect(mayHaveLinks({ content: '', embeds: [{}] })).toBe(true)
    })

    test('never says no for a message that has a link', () => {
        const messages = [
            { content: `x ${Zip}` },
            { content: '', embeds: [{ rawDescription: Zip }] },
            {
                content: '',
                embeds: [{ fields: [{ rawName: 'a', rawValue: Zip }] }],
            },
        ]

        for (const message of messages) {
            expect(linksOf(message)).toEqual([Zip])
            expect(mayHaveLinks(message)).toBe(true)
        }
    })
})

describe('linksOf', () => {
    test('reads the text and the embeds, each link once', () => {
        const message = {
            content: `New version: ${Zip}`,
            embeds: [
                {
                    url: Zip,
                    rawDescription: `Also ${OtherZip}`,
                    fields: [{ rawName: 'Download', rawValue: `<${Zip}>` }],
                },
            ],
        }

        expect(linksOf(message)).toEqual([Zip, OtherZip])
    })

    test('reads the post of the Plugins workflow', () => {
        const message = {
            content: '',
            embeds: [
                {
                    rawTitle: 'Notes 1.0.0',
                    rawDescription: 'Keeps notes.',
                    fields: [
                        { rawName: 'Author', rawValue: 'someone' },
                        {
                            rawName: 'Install',
                            rawValue: `[Download the ZIP file](<${Zip}>)`,
                        },
                    ],
                },
            ],
        }

        expect(linksOf(message)).toEqual([Zip])
    })

    test('stops after the most links of a message, over all of its texts', () => {
        const links = (from: number, count: number) =>
            Array.from(
                { length: count },
                (_, i) => `https://example.com/${from + i}`,
            ).join(' ')

        const message = {
            content: links(0, MaxLinksPerMessage - 2),
            embeds: [
                { rawDescription: links(1000, 10) },
                { rawDescription: links(2000, 10) },
            ],
        }

        const found = linksOf(message)
        expect(found).toHaveLength(MaxLinksPerMessage)
        expect(found.at(-1)).toBe('https://example.com/1001')
    })
})

describe('pickOffers', () => {
    const offers: Record<string, { id: string; version: string }> = {
        'https://a/notes-1.0.0.zip': { id: 'notes', version: '1.0.0' },
        'https://a/notes-1.1.0.zip': { id: 'notes', version: '1.1.0' },
        'https://a/dice.zip': { id: 'dice', version: '2.0.0' },
        'https://a/clock.zip': { id: 'clock', version: '1.0.0' },
        'https://a/maps.zip': { id: 'maps', version: '1.0.0' },
    }
    const find = (link: string) => offers[link]

    test('gives nothing for links that no repository offers', () => {
        expect(
            pickOffers(['https://example.com', 'https://b/x.zip'], find),
        ).toEqual([])
        expect(pickOffers([], find)).toEqual([])
    })

    test('keeps the order of the links', () => {
        expect(
            pickOffers(
                ['https://a/dice.zip', 'https://x', 'https://a/clock.zip'],
                find,
            ).map(({ id }) => id),
        ).toEqual(['dice', 'clock'])
    })

    test('gives each plugin once, with the first link', () => {
        expect(
            pickOffers(
                ['https://a/notes-1.0.0.zip', 'https://a/notes-1.1.0.zip'],
                find,
            ),
        ).toEqual([{ id: 'notes', version: '1.0.0' }])
    })

    test('stops at the most cards of a message', () => {
        const picked = pickOffers(Object.keys(offers), find)

        expect(MaxCardsPerMessage).toBe(3)
        expect(picked.map(({ id }) => id)).toEqual(['notes', 'dice', 'clock'])
    })

    test('does not look up links after the last card', () => {
        const seen: string[] = []
        pickOffers(Object.keys(offers), link => {
            seen.push(link)
            return find(link)
        })

        expect(seen).not.toContain('https://a/maps.zip')
    })
})
