import { getAssetIdByName } from '@duskcord/assets'
import Chip from '@duskcord/components/Chip'
import Hint from '@duskcord/components/Hint'
import SearchInput from '@duskcord/components/SearchInput'
import { Design } from '@duskcord/discord/design'
import { showActionsSheet, showAlert, showToast } from '@duskcord/ui'
import { debounce } from '@duskcord/utils/callback'
import { useLanguage } from '@duskcord/utils/intl/react'
import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import {
    FlatList,
    Pressable,
    RefreshControl,
    ScrollView,
    StyleSheet,
    View,
} from 'react-native'
import { useStore } from 'zustand/react'
import {
    catalogStore,
    listThemeOffers,
    loadThemeCatalog,
    refreshThemeCatalog,
} from '~/themes/catalog'
import { translateTheme } from '~/themes/messages'
import { themesStore } from '~/themes/store'
import { t } from '~/themes/ui/messages'
import {
    openThemeDetails,
    repositoryName,
    useThemeActions,
} from '~/themes/ui/ThemeDetailsSheet'
import { ThemePreview } from '~/themes/ui/ThemePreview'
import type { ThemeOffer } from '~/themes/catalog'

const { Button, Card, IconButton, Stack, Text } = Design

const FiltersHorizontalIcon = getAssetIdByName('FiltersHorizontalIcon', 'png')!

const SearchDebounceTime = 100

type SortKey = 'name' | 'newest'

const compareNames = (a: ThemeOffer, b: ThemeOffer) =>
    a.theme.name.localeCompare(b.theme.name, undefined, {
        sensitivity: 'base',
    })

const Sorts: Record<SortKey, (a: ThemeOffer, b: ThemeOffer) => number> = {
    name: compareNames,
    // Themes without a date go last
    newest: (a, b) =>
        (b.updated ?? '').localeCompare(a.updated ?? '') || compareNames(a, b),
}

/** Tags of the offers, the most common first. */
function tagsOf(offers: readonly ThemeOffer[]) {
    const counts = new Map<string, number>()
    for (const { theme } of offers)
        for (const tag of theme.tags ?? [])
            counts.set(tag, (counts.get(tag) ?? 0) + 1)

    return [...counts]
        .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
        .map(([tag]) => tag)
}

function matches(offer: ThemeOffer, query: string) {
    if (!query) return true
    const { name, description, author, id, tags } = offer.theme
    return [name, description, author, id, ...(tags ?? [])].some(text =>
        text?.toLowerCase().includes(query),
    )
}

export default function DuskcordThemeStoreSettingScreen() {
    useLanguage()
    const catalog = useStore(catalogStore)
    const themes = useStore(themesStore)
    const [search, setSearch] = useState('')
    const debouncedSetSearch = useCallback(
        debounce(setSearch, SearchDebounceTime),
        [],
    )
    const [tag, setTag] = useState<string | null>(null)
    const [sort, setSort] = useState<SortKey>('name')
    const [isRefreshing, setRefreshing] = useState(false)

    const refresh = useCallback(async () => {
        setRefreshing(true)
        try {
            const errors = await refreshThemeCatalog()
            if (errors.length)
                showToast({ text: t.refreshFailed(errors.length) })
        } catch (e) {
            showToast({
                text: e instanceof Error ? e.message : String(e),
                kind: 'danger',
            })
        } finally {
            setRefreshing(false)
        }
    }, [])

    useEffect(() => {
        // What the loader has shows at once, and the newest lists follow
        loadThemeCatalog()
        refreshThemeCatalog().catch(() => {})
    }, [])

    const offers = useMemo(
        () => listThemeOffers(themes, catalog),
        [themes, catalog],
    )
    const tags = useMemo(() => tagsOf(offers), [offers])
    // A tag that no theme has anymore, such as after a repository went off, filters nothing
    const shownTag = tag !== null && tags.includes(tag) ? tag : null

    const visible = useMemo(() => {
        const query = search.trim().toLowerCase()
        return offers
            .filter(
                offer =>
                    (!shownTag || offer.theme.tags?.includes(shownTag)) &&
                    matches(offer, query),
            )
            .sort(Sorts[sort])
    }, [offers, search, shownTag, sort])

    const chooseSort = () =>
        showActionsSheet({
            title: t.sortBy,
            actions: [
                { label: t.sortName, onPress: () => setSort('name') },
                { label: t.sortNewest, onPress: () => setSort('newest') },
            ],
        })

    const showProblems = () =>
        showAlert({
            title: t.problems(catalog.problems.length),
            content: catalog.problems
                .map(({ id, error }) => `${id}: ${error}`)
                .join('\n\n'),
        })

    const empty = catalog.isUnsupported
        ? t.unsupported
        : catalog.loadedAt === 0
          ? t.loading
          : offers.length
            ? t.noMatches
            : t.noThemes

    return (
        <FlatList
            data={visible}
            keyExtractor={offer => `${offer.repoUrl}\n${offer.theme.id}`}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            refreshControl={
                <RefreshControl refreshing={isRefreshing} onRefresh={refresh} />
            }
            ListHeaderComponent={
                <Stack spacing={12}>
                    <Stack direction="horizontal">
                        <View style={styles.grow}>
                            <SearchInput
                                onChange={debouncedSetSearch}
                                placeholder={t.search}
                                size="md"
                                clearable
                            />
                        </View>
                        <IconButton
                            icon={FiltersHorizontalIcon}
                            variant={sort === 'name' ? 'tertiary' : 'primary'}
                            accessibilityLabel={t.sortBy}
                            onPress={chooseSort}
                        />
                    </Stack>
                    {tags.length > 0 && (
                        <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={styles.chips}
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
                </Stack>
            }
            ListEmptyComponent={
                <View style={styles.empty}>
                    <Hint>{empty}</Hint>
                </View>
            }
            ListFooterComponent={
                catalog.problems.length > 0 ? (
                    <Pressable
                        accessibilityRole="button"
                        onPress={showProblems}
                        style={styles.problems}
                    >
                        <Text
                            variant="text-sm/medium"
                            color="text-feedback-warning"
                        >
                            {t.problems(catalog.problems.length)}
                        </Text>
                    </Pressable>
                ) : null
            }
            renderItem={({ item }) => <OfferCard offer={item} />}
        />
    )
}

const OfferCard = memo(function OfferCard({ offer }: { offer: ThemeOffer }) {
    const { theme } = offer
    const { isActive, isNewer, isOther, added, isBusy, primary } =
        useThemeActions(theme, { kind: 'repository', url: offer.repoUrl })
    const showDetails = () => openThemeDetails({ theme, offer })
    const byline = [
        theme.author && t.themeBy(theme.author),
        isNewer && added
            ? t.updateFrom(added.version, theme.version)
            : theme.version,
        repositoryName(offer),
    ]
        .filter(Boolean)
        .join(' · ')

    return (
        <Card style={styles.card}>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={theme.name}
                accessibilityHint={t.details}
                android_ripple={Ripple}
                onPress={showDetails}
                style={styles.cardContent}
            >
                <ThemePreview theme={theme} height={120} />
                <Stack direction="horizontal" spacing={8} style={styles.title}>
                    <View style={styles.grow}>
                        <Text
                            variant="heading-lg/semibold"
                            color="text-strong"
                            lineClamp={1}
                        >
                            {theme.name}
                        </Text>
                        <Text
                            variant="text-sm/medium"
                            color="text-muted"
                            lineClamp={1}
                        >
                            {byline}
                        </Text>
                    </View>
                    <Button
                        size="sm"
                        text={primary.text}
                        variant={isActive && !isNewer ? 'secondary' : 'primary'}
                        loading={isBusy}
                        disabled={isBusy || !primary.onPress}
                        // The sheet says what the theme replaces, before the user does it
                        onPress={isOther ? showDetails : primary.onPress}
                    />
                </Stack>
                {theme.description ? (
                    <Text variant="text-md/medium" lineClamp={2}>
                        {translateTheme(theme.description)}
                    </Text>
                ) : null}
                {theme.tags?.length ? (
                    <View style={styles.tags}>
                        {theme.tags.map(name => (
                            <Chip key={name} label={name} size="sm" />
                        ))}
                    </View>
                ) : null}
            </Pressable>
        </Card>
    )
})

const Ripple = { borderless: false }

const styles = StyleSheet.create({
    list: {
        padding: 16,
        gap: 12,
    },
    grow: {
        flex: 1,
    },
    chips: {
        gap: 8,
    },
    empty: {
        paddingVertical: 32,
        alignItems: 'center',
    },
    problems: {
        paddingVertical: 12,
    },
    card: {
        padding: 0,
        overflow: 'hidden',
    },
    cardContent: {
        padding: 12,
        gap: 8,
    },
    title: {
        alignItems: 'center',
    },
    tags: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
    },
})
