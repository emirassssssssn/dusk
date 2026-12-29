// What a release says about itself, and how versions compare. Nothing here draws or uses the network,
// so it runs in tests as it is.

/** A version as Android has it. The code grows with every release. */
export interface VersionInfo {
    versionName: string
    versionCode: number
}

export const ChangeGroups = ['new', 'improved', 'fixed'] as const

export type ChangeGroup = (typeof ChangeGroups)[number]

/** What changed in a release, as short sentences without markup. */
export type Changes = { [G in ChangeGroup]?: string[] }

/** Changes by language code. English is always there. */
export type ChangesByLanguage = Record<string, Changes>

/** A release of the changelog that comes with the app. */
export interface ChangelogEntry {
    version: string
    /** Day of the release, as `YYYY-MM-DD`. */
    date: string
    changes: ChangesByLanguage
}

/** The newest release, as its `update.json` describes it. The launcher checks the files, not the app. */
export interface ReleaseInfo extends VersionInfo {
    date?: string
    /** From Duskcord 1.15.0 on. */
    changes?: ChangesByLanguage
    launcher?: VersionInfo
    discord?: VersionInfo
}

/** Format of `update.json` that this code reads. */
export const ReleaseFormat = 1

export const MaxChangeItems = 30
export const MaxChangeLength = 500
const MaxNameLength = 40

const DateRegex = /^\d{4}-\d{2}-\d{2}$/
const LanguageRegex = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/

/** Returns the numbers of a version like `1.15.0`, or nothing for any other text. */
export function parseVersion(name: string): number[] | undefined {
    if (!/^\d{1,9}(\.\d{1,9}){0,3}$/.test(name)) return
    return name.split('.').map(Number)
}

/**
 * Compares two version names.
 *
 * @returns A negative number if {@link a} is older, a positive one if it is newer, and zero if they are the same.
 */
export function compareVersions(a: string, b: string): number {
    const first = parseVersion(a)
    const second = parseVersion(b)
    // Names without numbers have no order, so only the same text is the same version
    if (!first || !second) return a === b ? 0 : a < b ? -1 : 1

    for (let i = 0; i < Math.max(first.length, second.length); i++) {
        const diff = (first[i] ?? 0) - (second[i] ?? 0)
        if (diff) return diff
    }

    return 0
}

/** Returns the code that Duskcord's build gives a version name: `1.15.0` is `11500`. */
export function versionCodeOf(name: string): number | undefined {
    const parts = parseVersion(name)
    if (parts?.length !== 3) return

    const [major, minor, patch] = parts as [number, number, number]
    if (minor > 99 || patch > 99) return

    return major * 10000 + minor * 100 + patch
}

/** Returns whether {@link release} is newer than the installed version. */
export function isNewerRelease(release: VersionInfo, installed: string) {
    const code = versionCodeOf(installed)
    // The launcher also goes by the code, so the app says the same as the launcher
    if (code !== undefined) return release.versionCode > code

    return compareVersions(release.versionName, installed) > 0
}

function readText(value: unknown, max: number): string | undefined {
    if (typeof value !== 'string') return

    const text = value.trim()
    if (text && text.length <= max) return text
}

function readVersion(value: unknown): VersionInfo | undefined {
    const { versionName, versionCode } = (value ?? {}) as Partial<VersionInfo>
    const name = readText(versionName, MaxNameLength)

    if (name && Number.isSafeInteger(versionCode) && versionCode! > 0)
        return { versionName: name, versionCode: versionCode! }
}

/** Keeps the sentences of {@link value} that are plain texts. Returns nothing if none is left. */
export function readChanges(value: unknown): Changes | undefined {
    if (typeof value !== 'object' || value === null) return

    const changes: Changes = {}
    for (const group of ChangeGroups) {
        const items = (value as Record<string, unknown>)[group]
        if (!Array.isArray(items)) continue

        const texts = items
            .map(item => readText(item, MaxChangeLength))
            .filter((text): text is string => text !== undefined)
            .slice(0, MaxChangeItems)
        if (texts.length) changes[group] = texts
    }

    return countChanges(changes) ? changes : undefined
}

function readChangesByLanguage(value: unknown): ChangesByLanguage | undefined {
    if (typeof value !== 'object' || value === null) return

    const all: ChangesByLanguage = {}
    for (const [language, given] of Object.entries(value)) {
        const changes = LanguageRegex.test(language) && readChanges(given)
        if (changes) all[language] = changes
    }

    return all.en ? all : undefined
}

/** Keeps what {@link value} says about a release. Returns nothing if it names no version. */
export function readRelease(value: unknown): ReleaseInfo | undefined {
    const version = readVersion(value)
    if (!version) return

    const data = value as Record<string, unknown>
    const release: ReleaseInfo = version

    const date = readText(data.date, 10)
    if (date && DateRegex.test(date)) release.date = date

    const changes = readChangesByLanguage(data.changes)
    if (changes) release.changes = changes

    const launcher = readVersion(data.launcher)
    if (launcher) release.launcher = launcher

    const discord = readVersion(data.discord)
    if (discord) release.discord = discord

    return release
}

/**
 * Reads an `update.json`.
 *
 * @throws If the text is no release in a format that this code knows.
 */
export function parseRelease(text: string): ReleaseInfo {
    let data: unknown
    try {
        data = JSON.parse(text)
    } catch {
        throw new Error('The update file is no JSON')
    }

    if (typeof data !== 'object' || data === null)
        throw new Error('The update file is no object')

    const { format } = data as { format?: unknown }
    if (format !== ReleaseFormat)
        throw new Error(`The update file has the unknown format ${format}`)

    const release = readRelease(data)
    if (!release) throw new Error('The update file names no version')

    return release
}

const RepositoryRegex =
    /^https:\/\/github\.com\/[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/

/**
 * Returns where the update file of the newest release of {@link repository} is.
 * Nothing for a repository that is not on GitHub, as only its releases have that address.
 */
export function updateFileUrl(repository: string | undefined) {
    const address = repository?.replace(/\/+$/, '')
    if (!address || !RepositoryRegex.test(address)) return

    const name = address.slice(address.lastIndexOf('/') + 1)
    if (name === '.' || name === '..') return

    return `${address}/releases/latest/download/update.json`
}

/** Returns the page of {@link repository} that lists its releases, for a phone without the launcher. */
export function releasesPageUrl(repository: string | undefined) {
    const file = updateFileUrl(repository)
    return file?.slice(0, file.indexOf('/releases/')).concat('/releases/latest')
}

export function countChanges(changes: Changes | undefined) {
    let count = 0
    if (changes)
        for (const group of ChangeGroups) count += changes[group]?.length ?? 0
    return count
}

/** Returns the changes in {@link language}, or in English where that language has none. */
export function changesIn(
    changes: ChangesByLanguage | undefined,
    language: string,
): Changes | undefined {
    return changes?.[language] ?? changes?.en
}

/** Returns the entry of {@link version}, if the changelog has one. */
export function findEntry(
    changelog: readonly ChangelogEntry[],
    version: string,
) {
    return changelog.find(
        entry => compareVersions(entry.version, version) === 0,
    )
}

/**
 * Returns the entries that a user who last saw {@link seen} has not seen, up to {@link installed}.
 * Newest first, like the changelog.
 */
export function unseenEntries(
    changelog: readonly ChangelogEntry[],
    seen: string,
    installed: string,
) {
    return changelog.filter(
        ({ version }) =>
            compareVersions(version, seen) > 0 &&
            compareVersions(version, installed) <= 0,
    )
}
