import { Languages } from '@duskcord/utils/intl'
import { describe, expect, test } from 'vitest'
import pkg from '../../../package.json'
import { Changelog } from '../changelog'
import data from '../changelog.json'
import {
    ChangeGroups,
    compareVersions,
    countChanges,
    findEntry,
    parseVersion,
    readChanges,
} from '../release'

const languages = Object.keys(Languages)

describe('the changelog that comes with the app', () => {
    test('is in a format that the app reads', () => {
        expect(data.format).toBe(1)
        expect(Changelog.length).toBeGreaterThan(0)
    })

    test('has an entry for the version that is built', () => {
        expect(findEntry(Changelog, pkg.version)).toBeDefined()
    })

    test('has the built version as its newest entry', () => {
        expect(Changelog[0]!.version).toBe(pkg.version)
    })

    test('lists the releases newest first, each once', () => {
        for (let i = 1; i < Changelog.length; i++)
            expect(
                compareVersions(
                    Changelog[i - 1]!.version,
                    Changelog[i]!.version,
                ),
            ).toBeGreaterThan(0)
    })

    test('names versions with three numbers', () => {
        for (const { version } of Changelog)
            expect(parseVersion(version)).toHaveLength(3)
    })

    test('has days that exist and never go forward', () => {
        let last = '9999-12-31'

        for (const { version, date } of Changelog) {
            expect(date, version).toMatch(/^\d{4}-\d{2}-\d{2}$/)
            expect(new Date(`${date}T00:00:00Z`).toISOString(), version).toBe(
                `${date}T00:00:00.000Z`,
            )
            expect(date <= last, version).toBe(true)
            last = date
        }
    })

    test('has every release in every language of the app', () => {
        for (const { version, changes } of Changelog)
            expect(Object.keys(changes).sort(), version).toEqual(
                [...languages].sort(),
            )
    })

    test('says the same number of things in every language', () => {
        for (const { version, changes } of Changelog)
            for (const language of languages)
                for (const group of ChangeGroups)
                    expect(
                        changes[language]![group]?.length ?? 0,
                        `${version} ${language} ${group}`,
                    ).toBe(changes.en![group]?.length ?? 0)
    })

    test('has only texts that the app shows as they are', () => {
        for (const { version, changes } of Changelog)
            for (const language of languages) {
                const given = changes[language]!

                expect(countChanges(given), version).toBeGreaterThan(0)
                expect(readChanges(given), `${version} ${language}`).toEqual(
                    given,
                )
            }
    })

    test('has no group that the app does not know', () => {
        for (const { version, changes } of Changelog)
            for (const language of languages)
                for (const group of Object.keys(changes[language]!))
                    expect(ChangeGroups, `${version} ${language}`).toContain(
                        group,
                    )
    })

    test('keeps every release small enough for the update file', () => {
        // Every launcher reads at most 64 KB of the update file, which has more than this in it
        const limit = 16 * 1024

        for (const { version, date, changes } of Changelog) {
            // As the release script writes it, with six characters for each letter outside of ASCII
            const text = JSON.stringify({ date, changes }, null, 2).replace(
                /[^\x20-\x7e\n]/g,
                '\\u0000',
            )
            expect(text.length, version).toBeLessThan(limit)
        }
    })

    test('has no marks that the texts of the app leave out', () => {
        // Long dashes, arrows and line drawing
        const marks = /[\u2013\u2014\u2190-\u21ff\u2500-\u257f]/

        for (const { version, changes } of Changelog)
            expect(JSON.stringify(changes), version).not.toMatch(marks)
    })
})
