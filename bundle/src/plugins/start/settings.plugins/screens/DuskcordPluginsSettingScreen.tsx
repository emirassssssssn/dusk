import { getAssetByName, getAssetIdByName } from '@duskcord/assets'
import { styles } from '@duskcord/components/_'
import Page from '@duskcord/components/Page'
import SearchInput from '@duskcord/components/SearchInput'
import { ActionSheetActionCreators } from '@duskcord/discord/actions'
import { Tokens } from '@duskcord/discord/common/tokens'
import { Design } from '@duskcord/discord/design'
import { ReactNativeSafeAreaContext } from '@duskcord/externals/react-native-safe-area-context'
import { reloadApp } from '@duskcord/modules/native/app'
import {
    getInternalPluginMeta,
    isDefaultsOnlyBoot,
    isPluginEnabledInActiveSlot,
    isPluginEssential,
    isPluginInternal,
    isPluginPendingReload,
    isPluginPendingUpdate,
    PluginFlags,
    pEmitter,
    pList,
} from '@duskcord/plugins/_'
import { useHasFlagPluginCount } from '@duskcord/plugins/_/react'
import { debounce } from '@duskcord/utils/callback'
import { useLanguage } from '@duskcord/utils/intl/react'
import { useNavigation, useRoute } from '@react-navigation/native'
import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useState,
} from 'react'
import { Image, View } from 'react-native'
import { translatePlugin } from '~/plugins/messages'
import DuskcordIcon from '~assets/DuskcordIcon'
import {
    belongsOnPage,
    matchInfoOfManifest,
    usePluginClaimsVersion,
} from '../claims'
import { InstalledPluginMasonryFlashList } from '../components/PluginList'
import PluginTooltipsProvider from '../components/TooltipProvider'
import { RouteNames, Setting } from '../constants'
import { t } from '../messages'
import { translationIncludes } from '../utils/strings'
import type { ReactNavigationParamList } from '@duskcord/externals/react-navigation'
import type { AnyPlugin } from '@duskcord/plugins/_'
import type { NavigationProp, RouteProp } from '@react-navigation/core'
import type { PluginsPageProps } from '../api'
import type { FilterAndSortActionSheetProps } from '../components/FilterAndSortActionSheet'

const { Stack, IconButton, FloatingActionButton, LayerScope, Card, Text } =
    Design

const FiltersHorizontalIcon = getAssetIdByName('FiltersHorizontalIcon', 'png')!
const SettingsIcon = getAssetIdByName('SettingsIcon')!
const PlusLargeIcon = getAssetIdByName('PlusLargeIcon')!

export default function DuskcordPluginsSettingScreen() {
    useLanguage()
    return <PluginsPage />
}

/**
 * The Plugins page. Without {@link match}, lists every installed plugin no other plugin claimed.
 * Dependents receive it with {@link match} as `pluginSettings.PluginsPage`, without the header button.
 */
export function PluginsPage(props: Partial<PluginsPageProps>) {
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

const SearchDebounceTime = 100

// The keys are what the route's params hold. Texts are functions, as they are read when they are shown.
const Filters: FilterAndSortActionSheetProps['filters'] = {
    Enabled: {
        icon: getAssetIdByName('CircleCheckIcon')!,
        label: () => t.filterEnabled,
        filter: plugin => isPluginEnabledInActiveSlot(plugin),
    },
    Disabled: {
        icon: getAssetIdByName('CircleXIcon')!,
        label: () => t.filterDisabled,
        filter: plugin => !isPluginEnabledInActiveSlot(plugin),
    },
    'Has Errors': {
        icon: getAssetIdByName('CircleErrorIcon')!,
        label: () => t.filterHasErrors,
        filter: plugin => plugin.errors.length > 0,
    },
    'Pending Reload': {
        icon: getAssetIdByName('RetryIcon')!,
        label: () => t.filterPendingReload,
        filter: plugin => isPluginPendingReload(plugin),
    },
    'Pending Update': {
        icon: getAssetIdByName('RefreshIcon')!,
        label: () => t.filterPendingUpdate,
        filter: plugin => isPluginPendingUpdate(plugin),
    },
    Configurable: {
        icon: getAssetIdByName('SettingsIcon')!,
        label: () => t.filterConfigurable,
        desc: () => t.filterConfigurableDescription,
        filter: (plugin, meta) =>
            !isPluginEssential(meta) || plugin.SettingsComponent !== undefined,
    },
    Internal: {
        icon: DuskcordIcon,
        label: () => t.filterInternal,
        desc: () => t.filterInternalDescription,
        filter: (_, meta) => isPluginInternal(meta),
    },
} satisfies FilterAndSortActionSheetProps['filters']
const DefaultFilters: FilterAndSortActionSheetProps['filter'] = ['Configurable']

/** Compares by the names as they are shown. */
const compareNames = (a: AnyPlugin, b: AnyPlugin) =>
    translatePlugin(a.manifest.name).localeCompare(
        translatePlugin(b.manifest.name),
    )

const DefaultSort: keyof typeof Sorts = 'Name'
const Sorts = {
    Name: [getAssetIdByName('IdIcon')!, compareNames, () => t.sortName],
    'Enabled first': [
        getAssetIdByName('CircleCheckIcon')!,
        (a, b) =>
            isPluginEnabledInActiveSlot(a) === isPluginEnabledInActiveSlot(b)
                ? compareNames(a, b)
                : isPluginEnabledInActiveSlot(a)
                  ? -1
                  : 1,
        () => t.sortEnabledFirst,
    ],
} satisfies FilterAndSortActionSheetProps['sorts']

function HeaderButton() {
    const navigation = useNavigation<NavigationProp<any>>()

    return (
        <IconButton
            icon={SettingsIcon}
            onPress={() =>
                navigation.navigate(RouteNames[Setting.DuskcordPluginsAdvanced])
            }
            variant="tertiary"
        />
    )
}

function BrowseFloatingActionButton({
    disabled,
    onBrowse,
}: {
    disabled?: boolean
    onBrowse?: () => void
}) {
    const navigation = useNavigation<NavigationProp<any>>()
    const { bottom } = ReactNativeSafeAreaContext.useSafeAreaInsets()

    return (
        <FloatingActionButton
            disabled={disabled}
            positionBottom={16 + bottom}
            icon={PlusLargeIcon}
            accessibilityLabel={t.browsePluginsLabel}
            onPress={
                onBrowse ??
                (() =>
                    navigation.navigate(
                        RouteNames[Setting.DuskcordPluginsBrowse],
                    ))
            }
        />
    )
}

const ShieldIcon = getAssetByName('ShieldIcon')!
const RecoveryBannerTitleVariant = 'text-md/semibold'
// The icons are as high as the title. Should Discord rename its kinds of text again, the page still opens.
const RecoveryBannerIconHeight =
    Design.TextStyleSheet[RecoveryBannerTitleVariant]?.lineHeight ?? 20

const useRecoveryBannerStyles = Design.createStyles({
    icon: {
        tintColor: Tokens.default.colors.TEXT_DEFAULT,
        height: RecoveryBannerIconHeight,
        width: undefined,
        aspectRatio: (ShieldIcon.width ?? 1) / (ShieldIcon.height ?? 1),
    },
})

function RecoveryModeBanner() {
    const styles = useRecoveryBannerStyles()

    return (
        <Card style={{ marginHorizontal: 6, marginVertical: 6, boxShadow: '' }}>
            <Stack spacing={12}>
                <Stack direction="horizontal" spacing={8} align="center">
                    <Image
                        source={ShieldIcon.id}
                        resizeMode="contain"
                        style={styles.icon}
                    />
                    <Text variant={RecoveryBannerTitleVariant}>
                        {t.recoveryMode}
                    </Text>
                </Stack>
                <Text variant="text-sm/medium">
                    {t.recoveryModeDescription}
                </Text>
                <Stack spacing={8}>
                    <Design.Button
                        icon={getAssetIdByName('RetryIcon')}
                        size="sm"
                        text={t.exitRecoveryMode}
                        onPress={() => {
                            reloadApp()
                        }}
                    />
                </Stack>
            </Stack>
        </Card>
    )
}

const RetryIcon = getAssetByName('RetryIcon')!

const usePendingReloadBannerStyles = Design.createStyles({
    icon: {
        tintColor: Tokens.default.colors.TEXT_DEFAULT,
        height: RecoveryBannerIconHeight,
        width: undefined,
        aspectRatio: (RetryIcon.width ?? 1) / (RetryIcon.height ?? 1),
    },
})

function PendingReloadBanner() {
    const styles = usePendingReloadBannerStyles()
    const reloads = useHasFlagPluginCount(PluginFlags.PendingReload)
    const updates = useHasFlagPluginCount(PluginFlags.PendingUpdate)

    if (!reloads && !updates) return null

    return (
        <Card style={{ marginHorizontal: 6, marginVertical: 6, boxShadow: '' }}>
            <Stack spacing={12}>
                <Stack direction="horizontal" spacing={8} align="center">
                    <Image
                        source={RetryIcon.id}
                        resizeMode="contain"
                        style={styles.icon}
                    />
                    <Text variant={RecoveryBannerTitleVariant}>
                        {t.reloadToApply}
                    </Text>
                </Stack>
                <Text variant="text-sm/medium">
                    {t.pendingChanges(updates, reloads)}
                </Text>
                <Design.Button
                    icon={RetryIcon.id}
                    size="sm"
                    text={t.reloadNow}
                    onPress={() => {
                        reloadApp()
                    }}
                />
            </Stack>
        </Card>
    )
}

function ListHeader() {
    useLanguage()

    return (
        <>
            {isDefaultsOnlyBoot && <RecoveryModeBanner />}
            <PendingReloadBanner />
        </>
    )
}

function snapshotPlugins() {
    return [...pList.values()].map(
        plugin => [plugin, getInternalPluginMeta(plugin)] as const,
    )
}

function Screen({ match, onBrowse }: Partial<PluginsPageProps>) {
    const language = useLanguage()
    const navigation = useNavigation()
    const route =
        useRoute<
            RouteProp<
                ReactNavigationParamList,
                (typeof RouteNames)[typeof Setting.DuskcordPlugins]
            >
        >()

    const [search, setSearch] = useState('')
    const debouncedSetSearch = useCallback(
        debounce(setSearch, SearchDebounceTime),
        [],
    )

    // Our settings, not on pages of other plugins
    useLayoutEffect(() => {
        if (!match)
            navigation.setOptions({
                headerRight: () => <HeaderButton />,
            })
    }, [navigation, match])

    const filter = route.params?.filter ?? DefaultFilters
    const matchAll = route.params?.matchAll ?? true
    const reverse = route.params?.reverse ?? false
    const sort = route.params?.sort ?? DefaultSort

    const hasFilter = useMemo(
        () =>
            filter.length !== DefaultFilters.length ||
            filter.every(f => !DefaultFilters.includes(f)) ||
            matchAll !== true ||
            reverse !== false ||
            sort !== DefaultSort,
        [filter, matchAll, reverse, sort],
    )

    const [allPlugins, setAllPlugins] = useState(snapshotPlugins)
    const claimsVersion = usePluginClaimsVersion()

    useEffect(() => {
        const handleUpdate = () => setAllPlugins(snapshotPlugins())

        pEmitter.on('register', handleUpdate)
        pEmitter.on('unregister', handleUpdate)

        return () => {
            pEmitter.off('register', handleUpdate)
            pEmitter.off('unregister', handleUpdate)
        }
    }, [])

    // biome-ignore lint/correctness/useExhaustiveDependencies: claimsVersion changes when claims do, which belongsOnPage reads, and language when the shown names do
    const plugins = useMemo(
        () =>
            allPlugins
                .filter(([plugin]) =>
                    belongsOnPage(matchInfoOfManifest(plugin.manifest), match),
                )
                .filter(([plugin, meta]) => {
                    if (filter.length === 0) return true
                    if (matchAll)
                        return filter.every(f =>
                            Filters[f].filter(plugin, meta),
                        )

                    return filter.some(f => Filters[f].filter(plugin, meta))
                })
                .filter(([plugin]) => {
                    const { name, description, author } = plugin.manifest
                    const query = search.toLowerCase()
                    return (
                        name.toLowerCase().includes(query) ||
                        translationIncludes(name, search) ||
                        description.toLowerCase().includes(query) ||
                        translationIncludes(description, search) ||
                        author.toLowerCase().includes(query)
                    )
                })
                .sort(([a], [b]) => {
                    const result = Sorts[sort as keyof typeof Sorts][1](a, b)
                    return reverse ? -result : result
                }),
        [
            allPlugins,
            filter,
            matchAll,
            reverse,
            sort,
            search,
            match,
            claimsVersion,
            language,
        ],
    )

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
                            import('../components/FilterAndSortActionSheet'),
                            'filter-and-sort-plugins',
                            {
                                filters: Filters,
                                filter,
                                setFilter: filter =>
                                    navigation.setParams({ filter }),
                                matchAll,
                                setMatchAll: matchAll =>
                                    navigation.setParams({ matchAll }),
                                reverse,
                                setReverse: reverse =>
                                    navigation.setParams({ reverse }),
                                sorts: Sorts,
                                sort,
                                setSort: sort => navigation.setParams({ sort }),
                            },
                        )
                    }
                />
            </Stack>
            <InstalledPluginMasonryFlashList
                ListHeaderComponent={ListHeader}
                plugins={plugins}
            />
            <BrowseFloatingActionButton onBrowse={onBrowse} />
        </>
    )
}
