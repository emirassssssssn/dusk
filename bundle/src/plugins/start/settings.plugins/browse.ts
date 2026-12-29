// The order and the tags of the Browse page. Nothing here draws, so it runs in tests as it is.

import type { RepoPluginListing } from '@duskcord/plugins/_/repositories'

/** What the order and the tags read of an entry. */
interface Entry {
    listing: Pick<RepoPluginListing, 'tags' | 'updated'>
}

/**
 * Orders by the day that the repository last changed the plugin, the newest first. Plugins without one go last,
 * as do plugins of repositories that are older than days.
 */
export function compareNewest(a: Entry, b: Entry) {
    // Days and full times both start with the day, so their texts sort like them
    return (b.listing.updated ?? '').localeCompare(a.listing.updated ?? '')
}

/** The tags of the entries, the most common first, then by their letters. */
export function tagsOf(entries: readonly Entry[]) {
    const counts = new Map<string, number>()
    for (const { listing } of entries)
        for (const tag of new Set(listing.tags ?? []))
            counts.set(tag, (counts.get(tag) ?? 0) + 1)

    return [...counts]
        .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
        .map(([tag]) => tag)
}

/** Whether {@link entry} has {@link tag}, or there is no tag to look for. */
export const hasTag = (entry: Entry, tag: string | null) =>
    tag === null || (entry.listing.tags?.includes(tag) ?? false)

/** Only `https` pictures, which the loader already keeps to the repository's own folder. */
export const screenshotsOf = (
    listing: Pick<RepoPluginListing, 'screenshots'>,
) => (listing.screenshots ?? []).filter(url => url.startsWith('https://'))
