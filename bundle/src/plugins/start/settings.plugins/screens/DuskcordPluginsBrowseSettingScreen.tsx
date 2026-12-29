import { getAssetIdByName } from '@duskcord/assets'
import { styles } from '@duskcord/components/_'
import Chip from '@duskcord/components/Chip'
import Page from '@duskcord/components/Page'
import SearchInput from '@duskcord/components/SearchInput'
import { ActionSheetActionCreators } from '@duskcord/discord/actions'
import { Design } from '@duskcord/discord/design'
import { getInternalPluginMeta, pEmitter, pList } from '@duskcord/plugins/_'
import {
    listRepoPlugins,
    listRepos,
    refreshAllRepos,
} from '@duskcord/plugins/_/repositories'
import { debounce, noop } from '@duskcord/utils/callback'
import { useLanguage } from '@duskcord/utils/intl/react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { translatePlugin } from '~/plugins/messages'
import { compareNewest, hasTag, tagsOf } from '../browse'
import { belongsOnPage, usePluginClaimsVersion } from '../claims'
import { BrowsePluginMasonryFlashList } from '../components/PluginList'
import PluginTooltipsProvider from '../components/TooltipProvider'
import { t } from '../messages'
import { installPluginRef, pickChannel, versionOfChannel } from '../utils/repos'
import { translationIncludes } from '../utils/strings'
import type { AnyPlugin, InternalPluginMeta } from '@duskcord/plugins/_'
import type { RepoPluginListing } from '@duskcord/plugins/_/repositories'
import type { BrowsePageProps, PluginMatchInfo } from '../api'
import type { BrowseSortKey } from '../components/BrowseFilterAndSortActionSheet'
import type { BrowseEntry } from '../components/PluginList'
import type { PluginRef, RepoOffer } from '../utils/repos'

const { Stack, IconButton, LayerScope } = Design

const FiltersHorizontalIcon = getAssetIdByName('FiltersHorizontalIcon', 'png')!

const SearchDebounceTime = 100

export default function DuskcordPluginsBrowseSettingScreen() {
    useLanguage()
    return <BrowsePage />
}

/**
 * The Browse page. Without {@link match}, lists every listing no other plugin claimed.
 * Dependents receive it with {@link match} as `pluginSettings.BrowsePage`.
 */
export function BrowsePage(props: Partial<BrowsePageProps>) {
    return (
        <LayerScope>
            <PluginTooltipsProvider>
                <Page spacing={16}>
                    <Screen {...props} />
                </Page>
            </PluginTooltipsProvider>
        </LayerScope>
    )
}

/** Extracts filterable metadata from {@link listing} using its default channel version. */
function matchInfoOfListing(listing: RepoPluginListing): PluginMatchInfo {
    const version = versionOfChannel(listing, pickChannel(listing))
    const dependencies: PluginMatchInfo['dependencies'] = {}
    for (const [id, { optional }] of Object.entries(
        (version && listing.versions[version]?.dependencies) || {},
    ))
        dependencies[id] = { optional }

    const { id, name, description, author } = listing
    return { id, name, description, author, dependencies }
}

/** One plugin and every repository serving it, by priority. */
interface BrowseGroup {
    id: string
    offers: RepoOffer[]
    installed?: readonly [AnyPlugin, InternalPluginMeta]
}

/** Displays `offer`, showing what its default channel points to. */
function toEntry(group: BrowseGroup, offer: RepoOffer): BrowseEntry {
    const { listing } = offer
    const channel = pickChannel(listing)
    const version = versionOfChannel(listing, channel) ?? ''

    return {
        key: group.id,
        listing,
        repoUrl: offer.url,
        repoName: offer.name,
        version,
        channel,
        size: listing.versions[version]?.size ?? 0,
        installed: group.installed,
    }
}

/** Compares by the names as they are shown. */
function compareNames(a: BrowseEntry, b: BrowseEntry) {
    return translatePlugin(a.listing.name).localeCompare(
        translatePlugin(b.listing.name),
        undefined,
        { sensitivity: 'base' },
    )
}

const Sorts: Record<BrowseSortKey, (a: BrowseEntry, b: BrowseEntry) => number> =
    {
        name: compareNames,
        size: (a, b) => a.size - b.size || compareNames(a, b),
        newest: (a, b) => compareNewest(a, b) || compareNames(a, b),
    }

function Screen({ match, empty }: Partial<BrowsePageProps>) {
    const language = useLanguage()
    const [groups, setGroups] = useState<BrowseGroup[]>([])

    // Re-evaluates plugins when claims change
    const claimsVersion = usePluginClaimsVersion()

    // Plugins installed prior to opening the page remain hidden; fresh installs stay visible until exit
    const [preinstalled] = useState(() => new Set(pList.keys()))

    const [search, setSearch] = useState('')
    const debouncedSetSearch = useCallback(
        debounce(setSearch, SearchDebounceTime),
        [],
    )

    // Unchecked repository URLs, so repos that appear later default to checked
    const [excluded, setExcluded] = useState<string[]>([])
    const [sort, setSort] = useState<BrowseSortKey>('name')
    const [reverse, setReverse] = useState(false)
    const [tag, setTag] = useState<string | null>(null)

    const hasFilter = useMemo(
        () => excluded.length > 0 || sort !== 'name' || reverse,
        [excluded, sort, reverse],
    )

    // biome-ignore lint/correctness/useExhaustiveDependencies: claimsVersion changes when claims do, which belongsOnPage reads
    const load = useCallback(async () => {
        const repos = (await listRepos()).filter(
            repo => !repo.internal && repo.enabled,
        )

        const listings = await Promise.all(
            repos.map(repo =>
                // No cached index yet is normal, ignore
                listRepoPlugins(repo.url).catch(() => []),
            ),
        )

        // List offers by priority
        const byId = new Map<string, BrowseGroup>()
        repos.forEach((repo, i) => {
            for (const listing of listings[i]!) {
                if (
                    preinstalled.has(listing.id) ||
                    !belongsOnPage(matchInfoOfListing(listing), match)
                )
                    continue

                let group = byId.get(listing.id)
                if (!group) {
                    const plugin = pList.get(listing.id)
                    group = {
                        id: listing.id,
                        offers: [],
                        installed: plugin
                            ? [plugin, getInternalPluginMeta(plugin)]
                            : undefined,
                    }
                    byId.set(listing.id, group)
                }

                group.offers.push({ url: repo.url, name: repo.name, listing })
            }
        })

        setGroups([...byId.values()])
    }, [preinstalled, match, claimsVersion])

    useEffect(() => {
        // Show cached indexes right away, then refresh everything
        load()
        refreshAllRepos().then(load, noop)
    }, [load])

    // Fresh installs register live, re-mark entries as installed when they do
    useEffect(() => {
        const handleUpdate = () => load()

        pEmitter.on('register', handleUpdate)
        pEmitter.on('unregister', handleUpdate)

        return () => {
            pEmitter.off('register', handleUpdate)
            pEmitter.off('unregister', handleUpdate)
        }
    }, [load])

    const install = useCallback(
        async (id: string, repo: string, ref: PluginRef) => {
            await installPluginRef(id, repo, ref)
            load()
        },
        [load],
    )

    // Repositories that currently have entries, for the filter sheet
    const repos = useMemo(() => {
        const seen = new Map<string, string | null>()
        for (const group of groups)
            for (const offer of group.offers)
                if (!seen.has(offer.url)) seen.set(offer.url, offer.name)

        return [...seen].map(([url, name]) => ({ url, name }))
    }, [groups])

    // The entries of the repositories that pass the filter, each from the one with the highest priority
    const entries = useMemo(
        () =>
            groups.flatMap(group => {
                const offer = group.offers.find(o => !excluded.includes(o.url))
                return offer ? [toEntry(group, offer)] : []
            }),
        [groups, excluded],
    )
    const tags = useMemo(() => tagsOf(entries), [entries])
    // A tag that no plugin has anymore, such as after a repository was left out, filters nothing
    const shownTag = tag !== null && tags.includes(tag) ? tag : null

    // biome-ignore lint/correctness/useExhaustiveDependencies: language changes when the shown names do, which the search and the order read
    const visible = useMemo(() => {
        const query = search.toLowerCase()

        const result = entries.filter(entry => {
            if (!hasTag(entry, shownTag)) return false
            if (!query) return true

            const { name, description, author, id, tags = [] } = entry.listing
            return (
                name.toLowerCase().includes(query) ||
                translationIncludes(name, search) ||
                description.toLowerCase().includes(query) ||
                translationIncludes(description, search) ||
                author.toLowerCase().includes(query) ||
                id.toLowerCase().includes(query) ||
                tags.some(name => name.includes(query))
            )
        })

        result.sort(Sorts[sort])
        if (reverse) result.reverse()

        return result
    }, [entries, shownTag, search, sort, reverse, language])

    return (
        <>
            <Stack direction="horizontal">
                <View style={styles.grow}>
                    <SearchInput
                        onChange={debouncedSetSearch}
                        size="md"
                        clearable
                    />
                </View>
                <IconButton
                    icon={FiltersHorizontalIcon}
                    variant={hasFilter ? 'primary' : 'tertiary'}
                    onPress={() =>
                        ActionSheetActionCreators.openLazy(
                            import(
                                '../components/BrowseFilterAndSortActionSheet'
                            ),
                            'browse-filter-and-sort',
                            {
                                repos,
                                checked: repos
                                    .map(repo => repo.url)
                                    .filter(url => !excluded.includes(url)),
                                setChecked: (urls: string[]) =>
                                    setExcluded(
                                        repos
                                            .map(repo => repo.url)
                                            .filter(url => !urls.includes(url)),
                                    ),
                                sort,
                                setSort,
                                reverse,
                                setReverse,
                            },
                        )
                    }
                />
            </Stack>
            {tags.length > 0 && (
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={chipStyles.chips}
                >
                    <Chip
                        label={t.allTags}
                        isSelected={shownTag === null}
                        onPress={() => setTag(null)}
                    />
                    {tags.map(name => (
                        <Chip
                            key={name}
                            label={name}
                            isSelected={shownTag === name}
                            onPress={() =>
                                setTag(shownTag === name ? null : name)
                            }
                        />
                    ))}
                </ScrollView>
            )}
            <BrowsePluginMasonryFlashList
                entries={visible}
                onInstall={install}
                empty={empty}
            />
        </>
    )
}

const chipStyles = StyleSheet.create({
    chips: {
        gap: 8,
    },
})
