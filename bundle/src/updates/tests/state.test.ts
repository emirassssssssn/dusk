import { describe, expect, test } from 'vitest'
import {
    availableUpdate,
    CheckIntervalMs,
    isCheckDue,
    isTestBuild,
    MaxWhatsNewEntries,
    readSavedState,
    updateToNotify,
    whatsNewEntries,
} from '../state'
import type { ChangelogEntry, ReleaseInfo } from '../release'
import type { SavedState } from '../state'

const release = (versionName: string, versionCode: number): ReleaseInfo => ({
    versionName,
    versionCode,
})

const entry = (version: string): ChangelogEntry => ({
    version,
    date: '2026-12-25',
    changes: { en: { new: [`Change of ${version}`] } },
})

const changelog = [
    '1.15.0',
    '1.14.0',
    '1.13.0',
    '1.12.0',
    '1.11.1',
    '1.11.0',
    '1.10.0',
].map(entry)

const Now = 1_800_000_000_000

describe('readSavedState', () => {
    test('reads what was saved', () => {
        const saved: SavedState = {
            format: 1,
            checkedAt: Now,
            latest: {
                versionName: '1.16.0',
                versionCode: 11600,
                date: '2027-01-02',
                changes: { en: { new: ['A'] } },
            },
            notified: '1.16.0',
            seen: '1.15.0',
        }

        expect(readSavedState(JSON.stringify(saved))).toEqual(saved)
    })

    test('reads a check that found no release', () => {
        expect(
            readSavedState(
                JSON.stringify({ format: 1, checkedAt: Now, latest: null }),
            ),
        ).toEqual({ format: 1, checkedAt: Now, latest: null })
    })

    test('starts empty without a file, or with one that is broken', () => {
        for (const text of [
            undefined,
            '',
            '{',
            'null',
            '[]',
            '"text"',
            JSON.stringify({ format: 2, seen: '1.15.0' }),
        ])
            expect(readSavedState(text)).toEqual({ format: 1 })
    })

    test('drops half a check', () => {
        expect(
            readSavedState(JSON.stringify({ format: 1, checkedAt: Now })),
        ).toEqual({ format: 1 })
        expect(
            readSavedState(
                JSON.stringify({ format: 1, latest: release('1.16.0', 11600) }),
            ),
        ).toEqual({ format: 1 })
        expect(
            readSavedState(
                JSON.stringify({
                    format: 1,
                    checkedAt: Now,
                    latest: { versionName: 16 },
                    seen: '1.15.0',
                }),
            ),
        ).toEqual({ format: 1, seen: '1.15.0' })
    })

    test('drops values of the wrong kind', () => {
        expect(
            readSavedState(
                JSON.stringify({
                    format: 1,
                    checkedAt: 'yesterday',
                    latest: null,
                    notified: 1,
                    seen: ['1.15.0'],
                }),
            ),
        ).toEqual({ format: 1 })
        expect(
            readSavedState(JSON.stringify({ format: 1, seen: 'x'.repeat(41) })),
        ).toEqual({ format: 1 })
    })
})

describe('isCheckDue', () => {
    test('is due before the first check', () => {
        expect(isCheckDue({ format: 1 }, Now)).toBe(true)
    })

    test('is due once a day', () => {
        const state: SavedState = { format: 1, checkedAt: Now, latest: null }

        expect(isCheckDue(state, Now + 1)).toBe(false)
        expect(isCheckDue(state, Now + CheckIntervalMs - 1)).toBe(false)
        expect(isCheckDue(state, Now + CheckIntervalMs)).toBe(true)
    })

    test('is due after the clock went back', () => {
        expect(
            isCheckDue({ format: 1, checkedAt: Now + 5000, latest: null }, Now),
        ).toBe(true)
    })
})

describe('availableUpdate', () => {
    test('gives a release that is newer than the installed version', () => {
        const latest = release('1.16.0', 11600)

        expect(availableUpdate({ format: 1, latest }, '1.15.0')).toBe(latest)
    })

    test('has nothing if the installed version is the newest, or newer', () => {
        expect(
            availableUpdate(
                { format: 1, latest: release('1.15.0', 11500) },
                '1.15.0',
            ),
        ).toBeUndefined()
        expect(
            availableUpdate(
                { format: 1, latest: release('1.14.0', 11400) },
                '1.15.0',
            ),
        ).toBeUndefined()
    })

    test('has nothing before a check, or without a release', () => {
        expect(availableUpdate({ format: 1 }, '1.15.0')).toBeUndefined()
        expect(
            availableUpdate({ format: 1, latest: null }, '1.15.0'),
        ).toBeUndefined()
    })
})

describe('isTestBuild', () => {
    const latest = release('1.16.0', 11600)

    test('is a version that is newer than the newest release', () => {
        expect(isTestBuild({ format: 1, latest }, '1.16.1')).toBe(true)
        expect(isTestBuild({ format: 1, latest }, '1.17.0')).toBe(true)
        expect(isTestBuild({ format: 1, latest }, '1.16.0')).toBe(false)
        expect(isTestBuild({ format: 1, latest }, '1.15.0')).toBe(false)
    })

    test('goes by the code of the release, as the launcher does', () => {
        // The name of the release says otherwise
        const odd = release('9.0.0', 11600)
        expect(isTestBuild({ format: 1, latest: odd }, '1.16.1')).toBe(true)
        expect(isTestBuild({ format: 1, latest: odd }, '1.16.0')).toBe(false)
    })

    test('compares names that have no code of their own', () => {
        expect(isTestBuild({ format: 1, latest }, '1.16.0.1')).toBe(true)
        expect(isTestBuild({ format: 1, latest }, '1.15.9.9')).toBe(false)
        expect(isTestBuild({ format: 1, latest }, 'local')).toBe(false)
        expect(
            isTestBuild({ format: 1, latest: release('next', 1) }, '1.0.0.1'),
        ).toBe(false)
    })

    test('is never known before a check, or without a release', () => {
        expect(isTestBuild({ format: 1 }, '1.17.0')).toBe(false)
        expect(isTestBuild({ format: 1, latest: null }, '1.17.0')).toBe(false)
    })
})

describe('updateToNotify', () => {
    const latest = release('1.16.0', 11600)

    test('gives a newer release once', () => {
        expect(updateToNotify({ format: 1, latest }, '1.15.0')).toBe(latest)
        expect(
            updateToNotify({ format: 1, latest, notified: '1.16.0' }, '1.15.0'),
        ).toBeUndefined()
    })

    test('gives the next release after an older notice', () => {
        expect(
            updateToNotify({ format: 1, latest, notified: '1.15.0' }, '1.14.0'),
        ).toBe(latest)
    })

    test('has nothing once the release is installed', () => {
        expect(updateToNotify({ format: 1, latest }, '1.16.0')).toBeUndefined()
    })
})

describe('whatsNewEntries', () => {
    const versions = (
        state: SavedState,
        installed: string,
        isFirstStart = false,
    ) =>
        whatsNewEntries(changelog, state, installed, isFirstStart).map(
            e => e.version,
        )

    test('shows nothing to a new user', () => {
        expect(versions({ format: 1 }, '1.15.0', true)).toEqual([])
    })

    test('shows the installed version after an update from before the window', () => {
        expect(versions({ format: 1 }, '1.15.0')).toEqual(['1.15.0'])
        expect(versions({ format: 1 }, '1.16.0')).toEqual([])
    })

    test('shows what came after the version that the user saw', () => {
        expect(versions({ format: 1, seen: '1.14.0' }, '1.15.0')).toEqual([
            '1.15.0',
        ])
        expect(versions({ format: 1, seen: '1.13.0' }, '1.15.0')).toEqual([
            '1.15.0',
            '1.14.0',
        ])
    })

    test('shows the newest ones after many updates at once', () => {
        const shown = versions({ format: 1, seen: '1.9.0' }, '1.15.0')

        expect(shown).toHaveLength(MaxWhatsNewEntries)
        expect(shown[0]).toBe('1.15.0')
    })

    test('shows nothing without an update, or after a step back', () => {
        expect(versions({ format: 1, seen: '1.15.0' }, '1.15.0')).toEqual([])
        expect(versions({ format: 1, seen: '1.15.0' }, '1.14.0')).toEqual([])
        expect(versions({ format: 1, seen: '1.15.0' }, '1.15.0', true)).toEqual(
            [],
        )
    })
})
