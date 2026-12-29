import { styles } from '@duskcord/components/_'
import Page from '@duskcord/components/Page'
import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import {
    AlertActionCreators,
    ToastActionCreators,
} from '@duskcord/discord/actions'
import { Design } from '@duskcord/discord/design'
import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { lookupGeneratedIconComponent } from '@duskcord/utils/discord'
import { inLanguage } from '@duskcord/utils/intl'
import { useLanguage } from '@duskcord/utils/intl/react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ScrollView, useWindowDimensions } from 'react-native'
import { entryText, reportText, stateOf, toEntries } from '~/crashes/entries'
import { clearCrashes, getCrashes } from '~/crashes/native'
import { t } from '../messages'
import type { CrashEntry } from '~/crashes/entries'
import type { CrashList } from '~/crashes/native'

const {
    AlertActionButton,
    AlertModal,
    Card,
    Stack,
    TableRow,
    TableRowGroup,
    Text,
} = Design

const CopyIcon = lookupGeneratedIconComponent('CopyIcon')
const ErrorIcon = lookupGeneratedIconComponent('CircleErrorIcon')

const DetailsAlertKey = 'duskcord-crash-details'
const ClearAlertKey = 'duskcord-crash-clear'

export default function DuskcordCrashLogSettingScreen() {
    const language = useLanguage()
    const { list, error, refresh } = useCrashList()
    // Entries have texts, so they are made again for another language
    // biome-ignore lint/correctness/useExhaustiveDependencies: see above
    const entries = useMemo(
        () => (list ? toEntries(list) : []),
        [list, language],
    )

    if (!list)
        return (
            <Page>
                <Text variant="text-md/medium">
                    {error ?? t.loadingCrashLog}
                </Text>
            </Page>
        )

    const problems = entries.filter(entry => entry.problem).length

    return (
        <Page spacing={0}>
            <ScrollView style={styles.flex}>
                <Stack spacing={16} style={{ paddingBottom: 32 }}>
                    <Card>
                        <Stack spacing={8}>
                            <Text
                                variant="text-md/semibold"
                                color="text-strong"
                            >
                                {t.whyDiscordClosed}
                            </Text>
                            <Text variant="text-sm/medium" color="text-default">
                                {t.crashLogIntro}
                            </Text>
                            {!list.exitsSupported && (
                                <Text
                                    variant="text-sm/medium"
                                    color="text-muted"
                                >
                                    {t.crashLogOldAndroid}
                                </Text>
                            )}
                        </Stack>
                    </Card>
                    <TableRowGroup
                        hasIcons
                        title={
                            problems
                                ? t.historyWithProblems(problems)
                                : t.history
                        }
                    >
                        {entries.length ? (
                            entries.map(entry => (
                                <EntryRow
                                    key={entry.key}
                                    entry={entry}
                                    list={list}
                                />
                            ))
                        ) : (
                            <TableRow
                                icon={
                                    <TableRowAssetIcon name="CircleCheckIcon" />
                                }
                                label={t.nothingYet}
                                subLabel={t.nothingYetDescription}
                            />
                        )}
                    </TableRowGroup>
                    <TableRowGroup hasIcons title={t.actions}>
                        <TableRow
                            icon={<TableRowAssetIcon name="RefreshIcon" />}
                            label={t.refresh}
                            onPress={refresh}
                        />
                        <TableRow
                            icon={<TableRowAssetIcon name="CopyIcon" />}
                            label={t.copyReport}
                            subLabel={t.copyReportDescription}
                            onPress={() => copy(englishReport(list))}
                        />
                        <TableRow
                            icon={
                                <TableRowAssetIcon
                                    name="TrashIcon"
                                    variant="danger"
                                />
                            }
                            label={t.clear}
                            variant="danger"
                            disabled={!entries.length}
                            onPress={() => confirmClear(refresh)}
                        />
                    </TableRowGroup>
                </Stack>
            </ScrollView>
        </Page>
    )
}

function useCrashList() {
    const [list, setList] = useState<CrashList | null>(null)
    const [error, setError] = useState<string | null>(null)

    const refresh = useCallback(async () => {
        try {
            setList(await getCrashes())
            setError(null)
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e))
        }
    }, [])

    useEffect(() => {
        refresh()
    }, [refresh])

    return { list, error, refresh }
}

/**
 * The report is for the developers, so it is in English whatever the language is.
 *
 * @param key Only this entry, with its full stacks.
 */
function englishReport(list: CrashList, key?: string) {
    return inLanguage('en', () => {
        const entries = toEntries(list)
        if (key === undefined) return reportText(list, entries, formatTime)

        const entry = entries.find(entry => entry.key === key)
        return entry ? entryText(entry, formatTime) : ''
    })
}

function EntryRow({ entry, list }: { entry: CrashEntry; list: CrashList }) {
    const state = stateOf(entry)
    const when = state
        ? `${formatTime(entry.time)}, ${state}`
        : formatTime(entry.time)

    return (
        <TableRow
            icon={
                <TableRowAssetIcon
                    name={
                        entry.problem
                            ? 'CircleErrorIcon'
                            : 'CircleInformationIcon'
                    }
                    variant={entry.problem ? 'danger' : undefined}
                />
            }
            label={entry.title}
            subLabel={[when, entry.summary, entry.cause]
                .filter(Boolean)
                .join('\n')}
            subLabelLineClamp={4}
            arrow
            onPress={() =>
                AlertActionCreators.openAlert(
                    DetailsAlertKey,
                    <DetailsAlert entry={entry} list={list} />,
                )
            }
        />
    )
}

function DetailsAlert({ entry, list }: { entry: CrashEntry; list: CrashList }) {
    const { height } = useWindowDimensions()
    const text = entryText(entry, formatTime)

    return (
        <AlertModal
            title={entry.title}
            content={
                <ScrollView
                    fadingEdgeLength={32}
                    style={{ maxHeight: height * 0.6 }}
                >
                    <Text
                        variant="text-xs/medium"
                        color="text-default"
                        selectable
                        style={{ fontFamily: 'monospace', textAlign: 'left' }}
                    >
                        {text}
                    </Text>
                </ScrollView>
            }
            actions={
                <>
                    <AlertActionButton
                        text={t.copy}
                        variant="primary"
                        onPress={() => copy(englishReport(list, entry.key))}
                    />
                    <AlertActionButton text={t.close} variant="secondary" />
                </>
            }
        />
    )
}

function confirmClear(refresh: () => Promise<void>) {
    AlertActionCreators.openAlert(
        ClearAlertKey,
        <AlertModal
            title={t.clearCrashLogTitle}
            content={t.clearCrashLogDescription}
            actions={
                <>
                    <AlertActionButton
                        text={t.clear}
                        variant="destructive"
                        onPress={async () => {
                            try {
                                await clearCrashes()
                            } catch (e) {
                                ToastActionCreators.open(
                                    'DUSKCORD_CRASH_LOG_ERROR',
                                    {
                                        text:
                                            e instanceof Error
                                                ? e.message
                                                : String(e),
                                        icon: ErrorIcon,
                                    },
                                )
                            }
                            await refresh()
                        }}
                    />
                    <AlertActionButton text={t.cancel} variant="secondary" />
                </>
            }
        />,
    )
}

function copy(text: string) {
    Clipboard.setString(text)
    ToastActionCreators.open('DUSKCORD_CRASH_LOG_COPIED', {
        text: t.copied,
        icon: CopyIcon,
    })
}

function formatTime(time: number) {
    return new Date(time).toLocaleString()
}
