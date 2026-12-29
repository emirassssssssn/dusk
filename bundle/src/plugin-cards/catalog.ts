import {
    listRepoPlugins,
    listRepos,
    repoEvents,
} from '@duskcord/plugins/_/repositories'
import { folderOf, isInFolder } from './links'
import type { RepoPluginListing } from '@duskcord/plugins/_/repositories'

/** A version of a plugin in a repository that the user added. */
export interface CardOffer {
    /** ID of the plugin. */
    id: string
    /** Address of the file. A link has to be exactly this. */
    url: string
    version: string
    repoUrl: string
    repoName: string | null
    listing: RepoPluginListing
}

/** A list older than this is read again when a row asks for it. */
const StaleAfterMs = 10 * 60 * 1000

/** Offers by the address of their file. Only repositories that the user added and has turned on. */
let offers = new Map<string, CardOffer>()
let loadedAt = 0
let loading: Promise<void> | undefined
/** Whether something asked for the list while it was being read, so that it is read once more. */
let isAskedAgain = false

async function readOffers() {
    const next = new Map<string, CardOffer>()

    for (const repo of await listRepos()) {
        // A link alone must not make the app trust a source, and built-in plugins have no file
        if (!repo.enabled || repo.internal) continue

        // A repository only gets cards for the files in its own folder, never for links to other places
        const folder = folderOf(repo.url)
        if (!folder) continue

        let listings: RepoPluginListing[]
        try {
            listings = await listRepoPlugins(repo.url)
        } catch {
            // Not read from its server yet
            continue
        }

        for (const listing of listings)
            for (const [version, { url }] of Object.entries(listing.versions)) {
                // The first repository wins, as it has the higher priority
                if (!url || next.has(url) || !isInFolder(url, folder)) continue

                next.set(url, {
                    id: listing.id,
                    url,
                    version,
                    repoUrl: repo.url,
                    repoName: repo.name,
                    listing,
                })
            }
    }

    return next
}

/**
 * Reads what the user's repositories offer, from what the loader already has of them.
 * Asks no server. Never rejects.
 */
export function loadCatalog() {
    if (loading) {
        // What is being read can be older than the change that asks now
        isAskedAgain = true
        return loading
    }

    loading = (async () => {
        try {
            do {
                isAskedAgain = false

                try {
                    offers = await readOffers()
                } catch {
                    // Keeps the list that it had
                }
            } while (isAskedAgain)
        } finally {
            loadedAt = Date.now()
            loading = undefined
        }
    })()

    return loading
}

/**
 * Returns whether any repository of the user offers anything.
 * Reads the list again in the background when it is old, also while it is empty.
 */
export function hasOffers() {
    if (Date.now() - loadedAt > StaleAfterMs) loadCatalog()
    return offers.size > 0
}

/** Returns the offer whose file is at {@link link}. */
export const findOffer = (link: string) => offers.get(link)

/** Returns whether a repository that is turned on still offers {@link offer}. Cards can be older than the list. */
export function isOffered(offer: CardOffer) {
    return offers.get(offer.url)?.repoUrl === offer.repoUrl
}

/** Keeps the list in step with the repositories. */
export function watchCatalog() {
    loadCatalog()

    // A repository was read from its server
    repoEvents.on('repoState', event => {
        if (event.state === 'ready') loadCatalog()
    })
    // A repository was added, removed, turned on or turned off
    repoEvents.on('listChanged', () => {
        loadCatalog()
    })
}
