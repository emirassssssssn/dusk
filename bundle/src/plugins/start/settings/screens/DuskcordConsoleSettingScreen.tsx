import { getAssetIdByName } from '@duskcord/assets'
import { styles } from '@duskcord/components/_'
import Hint from '@duskcord/components/Hint'
import Page from '@duskcord/components/Page'
import SearchInput from '@duskcord/components/SearchInput'
import { Tokens } from '@duskcord/discord/common/tokens'
import { Design } from '@duskcord/discord/design'
import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { showActionsSheet, showAlert, showToast } from '@duskcord/ui'
import { debounce } from '@duskcord/utils/callback'
import { useLanguage } from '@duskcord/utils/intl/react'
import { useNavigation } from '@react-navigation/native'
import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import {
    FlatList,
    Platform,
    Pressable,
    ScrollView,
    useWindowDimensions,
    View,
} from 'react-native'
import { t } from '~/console/messages'
import { consoleLog, logFile } from '~/console/state'
import {
    copyText,
    countLevels,
    filterEntries,
    formatClock,
    LevelFilters,
} from '~/console/view'
import defer * as Inspector from '~/inspector'
import { t as inspectorTexts } from '~/inspector/messages'
import { RouteNames, Setting } from '../constants'
import type { NavigationProp } from '@react-navigation/core'
import type { LogEntry, LogLevel } from '~/console/buffer'
import type { LevelFilter } from '~/console/view'

const { Button, IconButton, Stack, Text } = Design

const PauseIcon = getAssetIdByName('PauseIcon')!
const PlayIcon = getAssetIdByName('PlayIcon')!
const MoreIcon = getAssetIdByName('MoreHorizontalIcon')!

const SearchDebounceTime = 150

const isAndroid = Platform.OS === 'android'

const FilterLabels: Record<LevelFilter, () => string> = {
    all: () => t.all,
    error: () => t.errors,
    warn: () => t.warnings,
    info: () => t.info,
    debug: () => t.debug,
}

const LevelLabels: Record<LogLevel, () => string> = {
    error: () => t.levelError,
    warn: () => t.levelWarning,
    info: () => t.levelInfo,
    debug: () => t.levelDebug,
}

const TextColors = {
    error: 'text-feedback-critical',
    warn: 'text-feedback-warning',
    info: 'text-default',
    debug: 'text-muted',
} as const

const useRowStyles = Design.createStyles({
    row: {
        flexDirection: 'row',
        gap: 8,
        paddingVertical: 6,
    },
    bar: {
        width: 3,
        borderRadius: 2,
    },
    error: { backgroundColor: Tokens.default.colors.TEXT_FEEDBACK_CRITICAL },
    warn: { backgroundColor: Tokens.default.colors.TEXT_FEEDBACK_WARNING },
    info: { backgroundColor: Tokens.default.colors.TEXT_BRAND },
    debug: { backgroundColor: Tokens.default.colors.TEXT_MUTED },
    text: {
        fontFamily: 'monospace',
    },
})

export default function DuskcordConsoleSettingScreen() {
    useLanguage()
    const navigation = useNavigation<NavigationProp<any>>()

    const live = useLiveEntries()
    const [frozen, setFrozen] = useState<readonly LogEntry[] | null>(null)
    const entries = frozen ?? live
    const waiting = frozen
        ? (live[live.length - 1]?.id ?? 0) -
          (frozen[frozen.length - 1]?.id ?? 0)
        : 0

    const [level, setLevel] = useState<LevelFilter>('all')
    const [search, setSearch] = useState('')
    const debouncedSetSearch = useCallback(
        debounce(setSearch, SearchDebounceTime),
        [],
    )

    const matching = useMemo(
        () => filterEntries(entries, 'all', search),
        [entries, search],
    )
    const counts = useMemo(() => countLevels(matching), [matching])
    const shown = useMemo(
        () => filterEntries(matching, level, ''),
        [matching, level],
    )
    // Newest first, as the list is drawn from the bottom up
    const data = useMemo(() => [...shown].reverse(), [shown])

    const fileState = useFileState()
    const openEntry = useCallback((entry: LogEntry) => showEntry(entry), [])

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
                    icon={frozen ? PlayIcon : PauseIcon}
                    accessibilityLabel={frozen ? t.resume : t.pause}
                    variant={frozen ? 'primary' : 'tertiary'}
                    onPress={() => setFrozen(frozen ? null : consoleLog.list())}
                />
                <IconButton
                    icon={MoreIcon}
                    accessibilityLabel={t.more}
                    variant="tertiary"
                    onPress={() =>
                        showMoreActions(
                            shown,
                            () =>
                                navigation.navigate(
                                    RouteNames[Setting.DuskcordLogFiles],
                                ),
                            () => setFrozen(null),
                        )
                    }
                />
            </Stack>
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ flexGrow: 0 }}
            >
                <Stack direction="horizontal" spacing={8}>
                    {LevelFilters.map(filter => (
                        <Button
                            key={filter}
                            size="sm"
                            variant={filter === level ? 'primary' : 'secondary'}
                            text={t.withCount(
                                FilterLabels[filter](),
                                counts[filter],
                            )}
                            onPress={() => setLevel(filter)}
                        />
                    ))}
                </Stack>
            </ScrollView>
            <Hint>{t.privacy}</Hint>
            {frozen && <Hint>{t.paused(waiting)}</Hint>}
            {fileState.kind === 'failed' && (
                <Text variant="text-sm/medium" color="text-feedback-critical">
                    {t.fileFailed(fileState.error)}
                </Text>
            )}
            {data.length ? (
                <FlatList
                    style={styles.flex}
                    data={data}
                    inverted
                    keyExtractor={entry => String(entry.id)}
                    renderItem={({ item }) => (
                        <EntryRow entry={item} onPress={openEntry} />
                    )}
                    initialNumToRender={24}
                    windowSize={11}
                    // Stays at the newest line while you are there, and holds still while you read older ones
                    maintainVisibleContentPosition={{
                        minIndexForVisible: 0,
                        autoscrollToTopThreshold: 48,
                    }}
                    contentContainerStyle={{ paddingVertical: 8 }}
                />
            ) : (
                <View style={[styles.flex, { paddingTop: 24 }]}>
                    <Text variant="text-md/medium" color="text-muted">
                        {entries.length ? t.noMatch : t.nothingLogged}
                    </Text>
                </View>
            )}
        </Page>
    )
}

function showMoreActions(
    lines: readonly LogEntry[],
    openFiles: () => void,
    onClear: () => void,
) {
    showActionsSheet({
        title: t.console,
        actions: [
            {
                label: t.copyShown,
                subLabel: t.copyShownDescription,
                icon: 'CopyIcon',
                isDisabled: !lines.length,
                onPress: () => copyLines(lines),
            },
            {
                label: inspectorTexts.inspector,
                subLabel: inspectorTexts.inspectorDescription,
                icon: 'MagnifyingGlassIcon',
                onPress: () => Inspector.openInspector(),
            },
            ...(isAndroid
                ? [
                      {
                          label: t.logFiles,
                          subLabel: t.logFilesDescription,
                          icon: 'FileIcon',
                          onPress: openFiles,
                      },
                  ]
                : []),
            {
                label: t.clearConsole,
                subLabel: t.clearConsoleDescription,
                icon: 'TrashIcon',
                kind: 'danger',
                onPress: () => {
                    consoleLog.clear()
                    onClear()
                },
            },
        ],
    })
}

/** Every entry, drawn again as new ones come in. */
function useLiveEntries() {
    const [entries, setEntries] = useState(() => consoleLog.list())

    useEffect(() => {
        setEntries(consoleLog.list())
        return consoleLog.subscribe(() => setEntries(consoleLog.list()))
    }, [])

    return entries
}

function useFileState() {
    const [state, setState] = useState(() => logFile.state)

    useEffect(() => {
        setState(logFile.state)
        return logFile.subscribe(() => setState(logFile.state))
    }, [])

    return state
}

const EntryRow = memo(function EntryRow({
    entry,
    onPress,
}: {
    entry: LogEntry
    onPress: (entry: LogEntry) => void
}) {
    const rowStyles = useRowStyles()
    const source = entry.tag ?? (entry.source === 'crash' ? t.crash : '')

    return (
        <Pressable
            style={rowStyles.row}
            onPress={() => onPress(entry)}
            onLongPress={() => copyLines([entry])}
            accessibilityRole="button"
        >
            <View style={[rowStyles.bar, rowStyles[entry.level]]} />
            <View style={styles.flex}>
                <Text variant="text-xs/medium" color="text-muted">
                    {[
                        formatClock(entry.time),
                        LevelLabels[entry.level](),
                        source,
                    ]
                        .filter(Boolean)
                        .join('  ')}
                </Text>
                <Text
                    variant="text-sm/medium"
                    color={TextColors[entry.level]}
                    numberOfLines={6}
                    style={rowStyles.text}
                >
                    {entry.text}
                </Text>
            </View>
        </Pressable>
    )
})

function showEntry(entry: LogEntry) {
    showAlert({
        key: 'duskcord-console-entry',
        title: t.entryTitle(
            LevelLabels[entry.level](),
            formatClock(entry.time),
        ),
        content: <EntryDetails entry={entry} />,
        buttons: [
            { text: t.copy, onPress: () => copyLines([entry]) },
            { text: t.close, kind: 'secondary' },
        ],
    })
}

function EntryDetails({ entry }: { entry: LogEntry }) {
    const { height } = useWindowDimensions()
    const source = entry.tag ?? (entry.source === 'crash' ? t.crash : null)

    return (
        <ScrollView fadingEdgeLength={32} style={{ maxHeight: height * 0.6 }}>
            {source && (
                <Text variant="text-sm/semibold" color="text-strong">
                    {source}
                </Text>
            )}
            <Text
                variant="text-xs/medium"
                color="text-default"
                selectable
                style={{ fontFamily: 'monospace', textAlign: 'left' }}
            >
                {entry.text}
            </Text>
        </ScrollView>
    )
}

function copyLines(lines: readonly LogEntry[]) {
    const { text, count, cut } = copyText(lines)
    Clipboard.setString(text)
    showToast({
        key: 'duskcord-console-copied',
        text: cut ? t.copiedNewest(count) : t.copied,
        icon: 'CopyIcon',
    })
}
