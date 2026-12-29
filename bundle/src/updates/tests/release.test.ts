import { describe, expect, test } from 'vitest'
import {
    changesIn,
    compareVersions,
    countChanges,
    findEntry,
    isNewerRelease,
    MaxChangeItems,
    MaxChangeLength,
    parseRelease,
    parseVersion,
    readChanges,
    readRelease,
    releasesPageUrl,
    unseenEntries,
    updateFileUrl,
    versionCodeOf,
} from '../release'
import type { ChangelogEntry } from '../release'

const entry = (version: string): ChangelogEntry => ({
    version,
    date: '2026-12-25',
    changes: { en: { new: [`Change of ${version}`] } },
})

const changelog = ['1.15.0', '1.14.0', '1.13.0', '1.12.0'].map(entry)

describe('parseVersion', () => {
    test('reads the numbers of a version', () => {
        expect(parseVersion('1.15.0')).toEqual([1, 15, 0])
        expect(parseVersion('2')).toEqual([2])
    })

    test('has nothing for a text that is no version', () => {
        for (const text of [
            '',
            '1.',
            '.1',
            '1..2',
            'v1.2.3',
            '1.2.3-beta',
            '1.2.3.4.5',
        ])
            expect(parseVersion(text)).toBeUndefined()
    })
})

describe('compareVersions', () => {
    test('goes by the numbers and not by the letters', () => {
        expect(compareVersions('1.9.1', '1.10.0')).toBeLessThan(0)
        expect(compareVersions('1.15.0', '1.14.9')).toBeGreaterThan(0)
        expect(compareVersions('2.0.0', '1.99.99')).toBeGreaterThan(0)
    })

    test('counts a missing part as zero', () => {
        expect(compareVersions('1.15', '1.15.0')).toBe(0)
        expect(compareVersions('1.15', '1.15.1')).toBeLessThan(0)
    })

    test('only calls texts without numbers the same if they are the same text', () => {
        expect(compareVersions('dev', 'dev')).toBe(0)
        expect(compareVersions('dev', '1.0.0')).not.toBe(0)
    })
})

describe('versionCodeOf', () => {
    test('gives the code of the build', () => {
        expect(versionCodeOf('1.15.0')).toBe(11500)
        expect(versionCodeOf('1.9.1')).toBe(10901)
        expect(versionCodeOf('2.3.0')).toBe(20300)
    })

    test('has no code for a version that the build can not have', () => {
        expect(versionCodeOf('1.15')).toBeUndefined()
        expect(versionCodeOf('1.100.0')).toBeUndefined()
        expect(versionCodeOf('1.0.100')).toBeUndefined()
        expect(versionCodeOf('dev')).toBeUndefined()
    })
})

describe('isNewerRelease', () => {
    test('goes by the code, like the launcher', () => {
        expect(
            isNewerRelease(
                { versionName: '1.16.0', versionCode: 11600 },
                '1.15.0',
            ),
        ).toBe(true)
        expect(
            isNewerRelease(
                { versionName: '1.15.0', versionCode: 11500 },
                '1.15.0',
            ),
        ).toBe(false)
        expect(
            isNewerRelease(
                { versionName: '1.14.0', versionCode: 11400 },
                '1.15.0',
            ),
        ).toBe(false)
    })

    test('does not trust a name that the code does not back', () => {
        expect(
            isNewerRelease(
                { versionName: '9.9.9', versionCode: 11500 },
                '1.15.0',
            ),
        ).toBe(false)
    })

    test('goes by the name for a build without a code', () => {
        expect(
            isNewerRelease({ versionName: '1.16', versionCode: 1 }, '1.15'),
        ).toBe(true)
        expect(
            isNewerRelease({ versionName: '1.15', versionCode: 99999 }, '1.15'),
        ).toBe(false)
    })
})

describe('readChanges', () => {
    test('keeps the sentences of the known groups', () => {
        expect(
            readChanges({
                new: ['A', ' B '],
                improved: ['C'],
                fixed: [],
                other: ['D'],
            }),
        ).toEqual({ new: ['A', 'B'], improved: ['C'] })
    })

    test('drops what is no plain text', () => {
        expect(
            readChanges({
                new: ['A', 1, null, '', '   ', { text: 'B' }, ['C']],
                fixed: 'D',
            }),
        ).toEqual({ new: ['A'] })
    })

    test('drops a sentence that is too long, and items over the limit', () => {
        const long = 'x'.repeat(MaxChangeLength + 1)
        const many = Array.from(
            { length: MaxChangeItems + 5 },
            (_, i) => `Item ${i}`,
        )

        expect(readChanges({ new: [long, 'A'] })).toEqual({ new: ['A'] })
        expect(readChanges({ new: many })?.new).toHaveLength(MaxChangeItems)
    })

    test('has nothing for a list without a change', () => {
        expect(readChanges({})).toBeUndefined()
        expect(readChanges({ new: [] })).toBeUndefined()
        expect(readChanges(null)).toBeUndefined()
        expect(readChanges('new')).toBeUndefined()
    })
})

describe('parseRelease', () => {
    const file = {
        format: 1,
        versionName: '1.15.0',
        versionCode: 11500,
        date: '2026-12-25',
        changes: {
            en: { new: ['A page for updates.'] },
            tr: { new: ['Güncellemeler sayfası.'] },
        },
        launcher: { versionName: '2.3.0', versionCode: 20300, sha256: 'abc' },
        discord: { versionName: '352.6 - Alpha', versionCode: 352206 },
        files: [{ name: 'duskcord.reseam', url: 'https://example.com/x' }],
    }

    test('reads an update file', () => {
        expect(parseRelease(JSON.stringify(file))).toEqual({
            versionName: '1.15.0',
            versionCode: 11500,
            date: '2026-12-25',
            changes: file.changes,
            launcher: { versionName: '2.3.0', versionCode: 20300 },
            discord: { versionName: '352.6 - Alpha', versionCode: 352206 },
        })
    })

    test('reads the file of a release from before the changes were in it', () => {
        const { date: _, changes: __, ...old } = file

        expect(parseRelease(JSON.stringify(old))).toEqual({
            versionName: '1.15.0',
            versionCode: 11500,
            launcher: { versionName: '2.3.0', versionCode: 20300 },
            discord: { versionName: '352.6 - Alpha', versionCode: 352206 },
        })
    })

    test('keeps no address that the file names', () => {
        const text = JSON.stringify(parseRelease(JSON.stringify(file)))
        expect(text).not.toContain('http')
        expect(text).not.toContain('sha256')
    })

    test('leaves out changes without English, and languages that are no language code', () => {
        expect(
            parseRelease(
                JSON.stringify({ ...file, changes: { tr: { new: ['A'] } } }),
            ).changes,
        ).toBeUndefined()

        expect(
            parseRelease(
                JSON.stringify({
                    ...file,
                    changes: {
                        en: { new: ['A'] },
                        '../x': { new: ['B'] },
                        __proto__x: { new: ['C'] },
                    },
                }),
            ).changes,
        ).toEqual({ en: { new: ['A'] } })
    })

    test('leaves out a day that is no day', () => {
        expect(
            parseRelease(JSON.stringify({ ...file, date: '25.12.2026' })).date,
        ).toBeUndefined()
        expect(
            parseRelease(JSON.stringify({ ...file, date: 20261225 })).date,
        ).toBeUndefined()
    })

    test('refuses what is no release', () => {
        expect(() => parseRelease('<html>')).toThrow('no JSON')
        expect(() => parseRelease('null')).toThrow('no object')
        expect(() => parseRelease('"1.15.0"')).toThrow('no object')
        expect(() =>
            parseRelease(JSON.stringify({ ...file, format: 2 })),
        ).toThrow('unknown format 2')
        expect(() =>
            parseRelease(JSON.stringify({ format: 1, versionName: '1.15.0' })),
        ).toThrow('names no version')
        expect(() =>
            parseRelease(
                JSON.stringify({ format: 1, versionName: '', versionCode: 1 }),
            ),
        ).toThrow('names no version')
        expect(() =>
            parseRelease(
                JSON.stringify({
                    format: 1,
                    versionName: '1.0.0',
                    versionCode: 1.5,
                }),
            ),
        ).toThrow('names no version')
        expect(() =>
            parseRelease(
                JSON.stringify({
                    format: 1,
                    versionName: '1.0.0',
                    versionCode: -1,
                }),
            ),
        ).toThrow('names no version')
    })
})

describe('readRelease', () => {
    test('has nothing for a value without a version', () => {
        expect(readRelease(undefined)).toBeUndefined()
        expect(readRelease(null)).toBeUndefined()
        expect(readRelease({})).toBeUndefined()
        expect(readRelease([])).toBeUndefined()
    })
})

describe('updateFileUrl', () => {
    test('gives the file of the newest release of a repository on GitHub', () => {
        expect(updateFileUrl('https://github.com/duskcord/duskcord')).toBe(
            'https://github.com/duskcord/duskcord/releases/latest/download/update.json',
        )
        expect(updateFileUrl('https://github.com/duskcord/duskcord/')).toBe(
            'https://github.com/duskcord/duskcord/releases/latest/download/update.json',
        )
    })

    test('has no address for anything else', () => {
        for (const repository of [
            undefined,
            '',
            'http://github.com/duskcord/duskcord',
            'https://gitlab.com/duskcord/duskcord',
            'https://github.com/duskcord',
            'https://github.com/duskcord/duskcord/tree/main',
            'https://github.com/duskcord/duskcord?x=1',
            'https://github.com/duskcord/duskcord#x',
            'https://github.com/duskcord/..',
            'https://user@github.com/duskcord/duskcord',
            'https://github.com.example.com/duskcord/duskcord',
        ])
            expect(updateFileUrl(repository)).toBeUndefined()
    })
})

describe('releasesPageUrl', () => {
    test('gives the page of the newest release', () => {
        expect(releasesPageUrl('https://github.com/duskcord/duskcord')).toBe(
            'https://github.com/duskcord/duskcord/releases/latest',
        )
    })

    test('has no page for a repository that is not on GitHub', () => {
        expect(releasesPageUrl('https://example.com/a/b')).toBeUndefined()
        expect(releasesPageUrl(undefined)).toBeUndefined()
    })
})

describe('changes of an entry', () => {
    test('counts the changes of every group', () => {
        expect(countChanges({ new: ['A', 'B'], fixed: ['C'] })).toBe(3)
        expect(countChanges({})).toBe(0)
        expect(countChanges(undefined)).toBe(0)
    })

    test('gives the changes in the language, or in English', () => {
        const changes = { en: { new: ['A'] }, tr: { new: ['B'] } }

        expect(changesIn(changes, 'tr')).toEqual({ new: ['B'] })
        expect(changesIn(changes, 'de')).toEqual({ new: ['A'] })
        expect(changesIn(undefined, 'tr')).toBeUndefined()
    })
})

describe('entries of the changelog', () => {
    test('finds the entry of a version', () => {
        expect(findEntry(changelog, '1.14.0')?.version).toBe('1.14.0')
        expect(findEntry(changelog, '1.14')?.version).toBe('1.14.0')
        expect(findEntry(changelog, '1.11.0')).toBeUndefined()
    })

    test('lists what the user has not seen, up to the installed version', () => {
        const versions = (seen: string, installed: string) =>
            unseenEntries(changelog, seen, installed).map(e => e.version)

        expect(versions('1.14.0', '1.15.0')).toEqual(['1.15.0'])
        expect(versions('1.12.0', '1.15.0')).toEqual([
            '1.15.0',
            '1.14.0',
            '1.13.0',
        ])
        expect(versions('1.12.0', '1.14.0')).toEqual(['1.14.0', '1.13.0'])
        expect(versions('1.15.0', '1.15.0')).toEqual([])
        expect(versions('1.15.0', '1.14.0')).toEqual([])
    })
})
