// What the update check remembers between starts, and what follows from it. Nothing here draws or uses
// the network, so it runs in tests as it is.

import {
    compareVersions,
    findEntry,
    isNewerRelease,
    parseVersion,
    readRelease,
    unseenEntries,
    versionCodeOf,
} from './release'
import type { ChangelogEntry, ReleaseInfo } from './release'

/** The file `duskcord/updates.json`. */
export interface SavedState {
    format: 1
    /** Time of the last check that got an answer. */
    checkedAt?: number
    /** The newest release at that time. `null` if the repository had none. */
    latest?: ReleaseInfo | null
    /** Version that the user got a notice for. */
    notified?: string
    /** Version whose changes the user saw, or the version of the first start. */
    seen?: string
}

/** The check by itself runs once in this time. */
export const CheckIntervalMs = 24 * 60 * 60 * 1000

/** Releases that the window after an update shows. The page lists the others. */
export const MaxWhatsNewEntries = 4

const MaxVersionLength = 40

function readVersionName(value: unknown) {
    if (typeof value === 'string' && value && value.length <= MaxVersionLength)
        return value
}

/** Reads the saved file. A file that is missing or broken gives an empty state. */
export function readSavedState(text: string | undefined): SavedState {
    const state: SavedState = { format: 1 }
    if (!text) return state

    let data: Record<string, unknown>
    try {
        data = JSON.parse(text)
    } catch {
        return state
    }

    if (typeof data !== 'object' || data === null || data.format !== 1)
        return state

    const checkedAt =
        Number.isSafeInteger(data.checkedAt) && (data.checkedAt as number) > 0
            ? (data.checkedAt as number)
            : undefined
    const latest = data.latest === null ? null : readRelease(data.latest)

    // A time without an answer or an answer without a time is half a check
    if (checkedAt !== undefined && latest !== undefined) {
        state.checkedAt = checkedAt
        state.latest = latest
    }

    const notified = readVersionName(data.notified)
    if (notified) state.notified = notified

    const seen = readVersionName(data.seen)
    if (seen) state.seen = seen

    return state
}

/** Returns whether the check by itself should run at {@link now}. */
export function isCheckDue(state: SavedState, now: number) {
    const { checkedAt } = state
    if (checkedAt === undefined) return true

    // A clock that went back must not hold the check off for long
    return checkedAt > now || now - checkedAt >= CheckIntervalMs
}

/** Returns the newest release if it is newer than the {@link installed} version. */
export function availableUpdate(state: SavedState, installed: string) {
    const { latest } = state
    if (latest && isNewerRelease(latest, installed)) return latest
}

/**
 * Returns whether the {@link installed} version is newer than the newest release, as a test build is. Test builds
 * are pre-releases, and GitHub never makes one of them the newest release.
 */
export function isTestBuild(state: SavedState, installed: string) {
    const { latest } = state
    if (!latest) return false

    const code = versionCodeOf(installed)
    // The launcher also goes by the code
    if (code !== undefined) return code > latest.versionCode

    // Names without numbers have no order
    if (!parseVersion(installed) || !parseVersion(latest.versionName))
        return false

    return compareVersions(installed, latest.versionName) > 0
}

/** Returns the release to show a notice for. Each release gets one notice. */
export function updateToNotify(state: SavedState, installed: string) {
    const update = availableUpdate(state, installed)
    if (update && update.versionName !== state.notified) return update
}

/**
 * Returns the releases to show after an update, newest first.
 *
 * @param isFirstStart Whether Duskcord never started on this phone before, as far as it can tell.
 */
export function whatsNewEntries(
    changelog: readonly ChangelogEntry[],
    state: SavedState,
    installed: string,
    isFirstStart: boolean,
): ChangelogEntry[] {
    const { seen } = state

    if (seen === undefined) {
        // A new user has nothing to compare with
        if (isFirstStart) return []

        // Came from a version that did not save what the user saw
        const entry = findEntry(changelog, installed)
        return entry ? [entry] : []
    }

    // Also empty after a step back to an older version
    if (compareVersions(seen, installed) >= 0) return []

    return unseenEntries(changelog, seen, installed).slice(
        0,
        MaxWhatsNewEntries,
    )
}
