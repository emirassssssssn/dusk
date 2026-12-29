import { getAssetIdByName } from '@duskcord/assets'
import { styles } from '@duskcord/components/_'
import Hint from '@duskcord/components/Hint'
import Page from '@duskcord/components/Page'
import SearchInput from '@duskcord/components/SearchInput'
import { Design } from '@duskcord/discord/design'
import { debounce } from '@duskcord/utils/callback'
import { useLanguage } from '@duskcord/utils/intl/react'
import { useNavigation } from '@react-navigation/native'
import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { FlatList, Pressable, ScrollView, View } from 'react-native'
import { getModuleRegistry } from '~/module-browser'
import { StateLabels } from '~/module-browser/labels'
import { t } from '~/module-browser/messages'
import {
    buildSearchIndex,
    ModuleFilters,
    searchModules,
} from '~/module-browser/search'
import { RouteNames, Setting } from '../constants'
import type { NavigationProp } from '@react-navigation/core'
import type {
    ModuleFilter,
    SearchHit,
    SearchRecord,
} from '~/module-browser/search'

const { Button, IconButton, Stack, Text } = Design

const RefreshIcon = getAssetIdByName('RefreshIcon')!

const SearchDebounceTime = 200

const FilterLabels: Record<ModuleFilter, () => string> = {
    all: () => t.all,
    loaded: () => t.loaded,
    waiting: () => t.waiting,
    failed: () => t.failed,
}

const useRowStyles = Design.createStyles({
    row: {
        paddingVertical: 8,
        gap: 2,
    },
    path: {
        fontFamily: 'monospace',
    },
})

export default function DuskcordModulesSettingScreen() {
    useLanguage()
    const navigation = useNavigation<NavigationProp<any>>()

    const [records, setRecords] = useState<SearchRecord[] | null>(null)
    const [search, setSearch] = useState('')
    const [filter, setFilter] = useState<ModuleFilter>('all')
    const debouncedSetSearch = useCallback(
        debounce(setSearch, SearchDebounceTime),
        [],
    )

    const read = useCallback(() => {
        setRecords(null)
        // After the page drew, as reading every module takes a moment
        setTimeout(() => setRecords(buildSearchIndex(getModuleRegistry())), 16)
    }, [])

    useEffect(() => {
        read()
    }, [read])

    const result = useMemo(
        () =>
            records &&
            searchModules(records, search, filter, getModuleRegistry().stateOf),
        [records, search, filter],
    )

    const open = useCallback(
        (id: number) =>
            navigation.navigate(RouteNames[Setting.DuskcordModule], { id }),
        [navigation],
    )

    return (
        <Page spacing={12}>
            <Stack direction="horizontal" spacing={8}>
                <View style={styles.grow}>
                    <SearchInput
                        onChange={debouncedSetSearch}
                        size="md"
                        clearable
                    />
                </View>
                <IconButton
                    icon={RefreshIcon}
                    accessibilityLabel={t.readAgain}
                    variant="tertiary"
                    onPress={read}
                />
            </Stack>
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ flexGrow: 0 }}
            >
                <Stack direction="horizontal" spacing={8}>
                    {ModuleFilters.map(name => (
                        <Button
                            key={name}
                            size="sm"
                            variant={name === filter ? 'primary' : 'secondary'}
                            text={
                                result
                                    ? t.withCount(
                                          FilterLabels[name](),
                                          result.counts[name],
                                      )
                                    : FilterLabels[name]()
                            }
                            onPress={() => setFilter(name)}
                        />
                    ))}
                </Stack>
            </ScrollView>
            <Hint>{t.intro}</Hint>
            {!result ? (
                <Text variant="text-md/medium" color="text-muted">
                    {t.reading}
                </Text>
            ) : result.hits.length ? (
                <FlatList
                    style={styles.flex}
                    data={result.hits}
                    keyExtractor={hit => String(hit.id)}
                    renderItem={({ item }) => (
                        <ModuleRow hit={item} onPress={open} />
                    )}
                    initialNumToRender={20}
                    windowSize={11}
                    keyboardShouldPersistTaps="handled"
                    ListFooterComponent={
                        result.total > result.hits.length ? (
                            <Text
                                variant="text-sm/medium"
                                color="text-muted"
                                style={{ paddingVertical: 12 }}
                            >
                                {t.moreHits(result.hits.length, result.total)}
                            </Text>
                        ) : null
                    }
                />
            ) : (
                <Text variant="text-md/medium" color="text-muted">
                    {t.noMatch}
                </Text>
            )}
        </Page>
    )
}

const ModuleRow = memo(function ModuleRow({
    hit,
    onPress,
}: {
    hit: SearchHit
    onPress: (id: number) => void
}) {
    const rowStyles = useRowStyles()

    return (
        <Pressable
            style={rowStyles.row}
            onPress={() => onPress(hit.id)}
            accessibilityRole="button"
        >
            <Text
                variant="text-sm/semibold"
                color="text-strong"
                numberOfLines={2}
                style={rowStyles.path}
            >
                {hit.path ?? t.moduleNumber(hit.id)}
            </Text>
            <Text
                variant="text-xs/medium"
                color={
                    hit.state === 'failed'
                        ? 'text-feedback-critical'
                        : 'text-muted'
                }
                numberOfLines={1}
            >
                {[
                    `#${hit.id}`,
                    StateLabels[hit.state](),
                    hit.matched && t.has(hit.matched),
                ]
                    .filter(Boolean)
                    .join('  ')}
            </Text>
        </Pressable>
    )
})
