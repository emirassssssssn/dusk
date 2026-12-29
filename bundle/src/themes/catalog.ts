/**
 * Themes that the user's repositories offer, read from what the loader already has of them.
 *
 * A repository lists its themes next to its plugins, see `docs/plugins.md`. Each one is read here the same way as a
 * theme from the clipboard, so a repository can't give a theme anything that a pasted one couldn't have.
 */

import {
    isMissingNativeMethod,
    listRepos,
    listRepoThemes,
    refreshAllRepos,
    repoEvents,
} from '@duskcord/plugins/_/repositories'
import { createStore } from 'zustand/vanilla'
import { isSameTheme, parseTheme } from './parse'
import type { ThemeSource, ThemesState } from './store'
import type { Theme } from './types'

/** A theme in a repository that the user added and turned on. */
export interface ThemeOffer {
    theme: Theme
    repoUrl: string
    repoName: string | null
    /** The address of the theme's file, which links in chat can have. */
    url?: string
    /** When the theme last changed, as an ISO 8601 date. */
    updated?: string
}

/** An entry that a repository has, but that Duskcord can't read. */
export interface ThemeProblem {
    repoUrl: string
    id: string
    error: string
}

export interface CatalogState {
    /** Every theme that the repositories offer, in their order. Two repositories can offer the same ID. */
    offers: readonly ThemeOffer[]
    problems: readonly ThemeProblem[]
    /** Whether the app is older than themes in repositories, so it can't list them. */
    isUnsupported: boolean
    isLoading: boolean
    /** When the list was read, 0 before. */
    loadedAt: number
}

export const catalogStore = createStore<CatalogState>(() => ({
    offers: [],
    problems: [],
    isUnsupported: false,
    isLoading: false,
    loadedAt: 0,
}))

type ReadCatalog = Pick<CatalogState, 'offers' | 'problems' | 'isUnsupported'>

/** Reads one repository's entries. Each one that Duskcord can't read becomes a problem. */
function readEntries(
    text: string,
    repo: { url: string; name: string | null },
    offers: ThemeOffer[],
    problems: ThemeProblem[],
) {
    const entries: unknown = JSON.parse(text)
    if (typeof entries !== 'object' || entries === null) return

    for (const [id, entry] of Object.entries(entries)) {
        try {
            if (typeof entry !== 'object' || entry === null)
                throw new Error('The entry is no object.')

            const {
                theme: value,
                url,
                updated,
            } = entry as Record<string, unknown>
            const theme = parseTheme(value)
            if (theme.id !== id)
                throw new Error(`The theme has the ID "${theme.id}".`)

            offers.push({
                theme,
                repoUrl: repo.url,
                repoName: repo.name,
                ...(typeof url === 'string' && { url }),
                ...(typeof updated === 'string' && { updated }),
            })
        } catch (e) {
            problems.push({
                repoUrl: repo.url,
                id,
                error: e instanceof Error ? e.message : String(e),
            })
        }
    }
}

async function readCatalog(): Promise<ReadCatalog> {
    const offers: ThemeOffer[] = []
    const problems: ThemeProblem[] = []

    for (const repo of await listRepos()) {
        // Built-in plugins come with no themes
        if (!repo.enabled || repo.internal) continue

        let text: string
        try {
            text = await listRepoThemes(repo.url)
        } catch (e) {
            if (isMissingNativeMethod(e))
                return { offers: [], problems: [], isUnsupported: true }
            // Not read from its server yet
            continue
        }

        try {
            readEntries(text, repo, offers, problems)
        } catch (e) {
            console.error(`Failed to read the themes of ${repo.url}`, e)
        }
    }

    return { offers, problems, isUnsupported: false }
}

let loading: Promise<void> | undefined
/** Whether something asked for the list while it was being read, so that it is read once more. */
let isAskedAgain = false

/** Reads the list from what the loader has of the repositories. Asks no server. Never rejects. */
export function loadThemeCatalog(): Promise<void> {
    if (loading) {
        // What is being read can be older than the change that asks now
        isAskedAgain = true
        return loading
    }

    catalogStore.setState({ isLoading: true })
    loading = (async () => {
        try {
            do {
                isAskedAgain = false

                try {
                    catalogStore.setState(await readCatalog())
                } catch (e) {
                    // Keeps the list that it had
                    console.error(
                        'Failed to read the themes of repositories',
                        e,
                    )
                }
            } while (isAskedAgain)
        } finally {
            loading = undefined
            catalogStore.setState({ isLoading: false, loadedAt: Date.now() })
        }
    })()

    return loading
}

/**
 * Asks the servers of the repositories for their newest lists, then reads them.
 *
 * @returns The repositories that failed, and why
 */
export async function refreshThemeCatalog() {
    const { errors } = await refreshAllRepos()
    await loadThemeCatalog()
    return errors
}

/** Keeps the list in step with the repositories. */
export function watchThemeCatalog() {
    // A repository was read from its server
    repoEvents.on('repoState', event => {
        if (event.state === 'ready') loadThemeCatalog()
    })
    // A repository was added, removed, turned on or turned off
    repoEvents.on('listChanged', () => {
        loadThemeCatalog()
    })
}

/** Compares two versions of themes, such as `1.2` and `1.10.0`. Missing parts count as 0. */
export function compareThemeVersions(a: string, b: string) {
    const left = a.split('.').map(Number)
    const right = b.split('.').map(Number)
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
        const difference = (left[i] ?? 0) - (right[i] ?? 0)
        if (difference) return Math.sign(difference)
    }
    return 0
}

type AddedThemes = Pick<ThemesState, 'installed' | 'sources'>

/** The offer of the repository that an added theme came from. */
function offerOfSource(
    id: string,
    themes: AddedThemes,
    offers: readonly ThemeOffer[],
) {
    const source = themes.sources[id]
    if (source?.kind !== 'repository') return

    return offers.find(
        offer => offer.theme.id === id && offer.repoUrl === source.url,
    )
}

/**
 * The offers to show, one for each theme ID: for an added theme, the one of the repository that it came from, and
 * otherwise the one of the first repository, which has the higher priority.
 */
export function listThemeOffers(
    themes: AddedThemes,
    { offers }: Pick<CatalogState, 'offers'> = catalogStore.getState(),
): ThemeOffer[] {
    const shown = new Map<string, ThemeOffer>()
    for (const offer of offers) {
        const { id } = offer.theme
        if (shown.has(id)) continue
        shown.set(id, offerOfSource(id, themes, offers) ?? offer)
    }
    return [...shown.values()]
}

/** The offer of a theme by its ID, as {@link listThemeOffers} picks it. */
export const findThemeOffer = (
    id: string,
    themes: AddedThemes,
    catalog: Pick<CatalogState, 'offers'> = catalogStore.getState(),
) =>
    offerOfSource(id, themes, catalog.offers) ??
    catalog.offers.find(offer => offer.theme.id === id)

/** The offer whose file is at the address, for links in chat. The first repository wins. */
export const findThemeOfferByUrl = (
    url: string,
    { offers }: Pick<CatalogState, 'offers'> = catalogStore.getState(),
) => offers.find(offer => offer.url === url)

export interface ThemeUpdate {
    installed: Theme
    offer: ThemeOffer
}

/**
 * Newer versions of added themes, from the repository that each one came from. A theme from somewhere else gets
 * none, as a theme with the same ID in a repository can be another one.
 */
export function getThemeUpdates(
    themes: AddedThemes,
    { offers }: Pick<CatalogState, 'offers'> = catalogStore.getState(),
): ThemeUpdate[] {
    const updates: ThemeUpdate[] = []
    for (const installed of themes.installed) {
        const offer = offerOfSource(installed.id, themes, offers)
        if (
            offer &&
            compareThemeVersions(offer.theme.version, installed.version) > 0
        )
            updates.push({ installed, offer })
    }
    return updates
}

/** Whether two places are the same repository. Other places have no address, so they never are. */
export const isSameRepository = (a: ThemeSource | undefined, b: ThemeSource) =>
    a?.kind === 'repository' && b.kind === 'repository' && a.url === b.url

/** What a theme that shows somewhere is to the added ones, which its buttons follow. */
export interface ThemeStanding {
    /** The added theme with the same ID */
    added?: Theme
    /** Whether it is on: this theme, or another version of it from the same place */
    isActive: boolean
    /** Whether it is a newer version of the added theme, from the repository that the added one came from */
    isNewer: boolean
    /**
     * Whether the added theme with the same ID differs from it and came from somewhere else, so it can be another
     * theme. Adding this one replaces it.
     */
    isOther: boolean
}

export function getThemeStanding(
    theme: Theme,
    source: ThemeSource,
    {
        active,
        installed,
        sources,
    }: Pick<ThemesState, 'active' | 'installed' | 'sources'>,
): ThemeStanding {
    const added = installed.find(other => other.id === theme.id)
    const isOther =
        !!added &&
        !isSameTheme(added, theme) &&
        !isSameRepository(sources[theme.id], source)

    return {
        added,
        isActive:
            active?.id === theme.id &&
            (added ? !isOther : isSameTheme(active, theme)),
        isNewer:
            !!added &&
            !isOther &&
            compareThemeVersions(theme.version, added.version) > 0,
        isOther,
    }
}
