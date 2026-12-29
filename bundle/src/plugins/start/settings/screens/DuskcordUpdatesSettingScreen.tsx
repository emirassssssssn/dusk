import { styles } from '@duskcord/components/_'
import Page from '@duskcord/components/Page'
import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { Design } from '@duskcord/discord/design'
import { textOf } from '@duskcord/settings'
import { showAlert, showToast } from '@duskcord/ui'
import { useLanguage } from '@duskcord/utils/intl/react'
import { useNavigation } from '@react-navigation/native'
import { useCallback, useEffect, useState } from 'react'
import { Image, Linking, Platform, ScrollView, View } from 'react-native'
import { useStore } from 'zustand/react'
import {
    RouteNames as PluginRouteNames,
    Setting as PluginSetting,
} from '~/plugins/start/settings.plugins/constants'
import {
    loadUpdates as loadPluginUpdates,
    updatesStore as pluginUpdatesStore,
} from '~/plugins/start/settings.plugins/utils/updates'
import { PreferencesSchema, preferences } from '~/preferences'
import { Changelog } from '~/updates/changelog'
import {
    checkForUpdates,
    InstalledVersion,
    loadUpdatesState,
    saveUpdatesState,
    updateCheckStore,
} from '~/updates/check'
import ChangeList from '~/updates/components/ChangeList'
import { formatDay, formatMoment } from '~/updates/format'
import { t } from '~/updates/messages'
import { openLauncher } from '~/updates/native'
import {
    changesIn,
    compareVersions,
    countChanges,
    findEntry,
    releasesPageUrl,
} from '~/updates/release'
import { availableUpdate, isTestBuild } from '~/updates/state'
import { openWhatsNew } from '~/updates/whats-new'
import DuskcordLogo from '~assets/DuskcordLogo'
import type { NavigationProp } from '@react-navigation/native'
import type { CheckFailure, UpdatesState } from '~/updates/check'
import type { ReleaseInfo } from '~/updates/release'

const { Button, Card, Stack, TableRow, TableRowGroup, TableSwitchRow, Text } =
    Design

/** Only the Android loader knows the launcher. */
const hasLauncher = Platform.OS === 'android'

export default function DuskcordUpdatesSettingScreen() {
    const language = useLanguage()
    const navigation = useNavigation<NavigationProp<any>>()
    const state = useStore(updateCheckStore)
    const pluginUpdates = useStore(pluginUpdatesStore, s => s.updates)
    const isAutomatic = preferences.use('checkForUpdates')
    const [isRefreshing, setRefreshing] = useState(false)

    useEffect(() => {
        loadUpdatesState()
        // Lists what the repositories already said. A failure only leaves the count out.
        loadPluginUpdates(false).catch(() => {})
    }, [])

    const check = useCallback(async () => {
        setRefreshing(true)
        try {
            await Promise.all([
                checkForUpdates(),
                loadPluginUpdates(true).catch(() => false),
            ])

            // The page shows the release, so the notice for it is not needed any more
            const { saved } = updateCheckStore.getState()
            const found = availableUpdate(saved, InstalledVersion)
            if (found && saved.notified !== found.versionName)
                await saveUpdatesState({ notified: found.versionName })
        } catch (e) {
            showToast({ text: messageOf(e), kind: 'danger' })
        } finally {
            setRefreshing(false)
        }
    }, [])

    const update = availableUpdate(state.saved, InstalledVersion)
    const current = findEntry(Changelog, InstalledVersion)
    const currentChanges = changesIn(current?.changes, language)
    const earlier = Changelog.filter(
        entry => compareVersions(entry.version, InstalledVersion) < 0,
    )

    return (
        <Page spacing={0}>
            <ScrollView style={styles.flex}>
                <Stack spacing={16} style={{ paddingBottom: 32 }}>
                    <StatusCard
                        state={state}
                        update={update}
                        language={language}
                        isBusy={isRefreshing || state.isChecking}
                        onCheck={check}
                    />
                    {update && (
                        <ReleaseCard update={update} language={language} />
                    )}
                    <TableRowGroup hasIcons title={t.plugins}>
                        <TableRow
                            icon={<TableRowAssetIcon name="PuzzlePieceIcon" />}
                            label={t.pluginUpdates}
                            subLabel={
                                pluginUpdates === null
                                    ? t.pluginsUnknown
                                    : pluginUpdates.length
                                      ? t.pluginUpdatesCount(
                                            pluginUpdates.length,
                                        )
                                      : t.pluginsUpToDate
                            }
                            arrow
                            onPress={() =>
                                navigation.navigate(
                                    PluginRouteNames[
                                        PluginSetting.DuskcordPluginsUpdates
                                    ],
                                )
                            }
                        />
                    </TableRowGroup>
                    <Card>
                        <Stack spacing={12}>
                            <Stack spacing={2}>
                                <Text
                                    variant="text-md/semibold"
                                    color="text-strong"
                                >
                                    {t.thisVersion}
                                </Text>
                                <Text
                                    variant="text-xs/medium"
                                    color="text-muted"
                                >
                                    {current
                                        ? `Duskcord ${InstalledVersion}, ${formatDay(current.date, language)}`
                                        : `Duskcord ${InstalledVersion}`}
                                </Text>
                            </Stack>
                            {currentChanges ? (
                                <ChangeList changes={currentChanges} />
                            ) : (
                                <Text
                                    variant="text-sm/medium"
                                    color="text-muted"
                                >
                                    {t.noChangelog}
                                </Text>
                            )}
                        </Stack>
                    </Card>
                    {earlier.length > 0 && (
                        <TableRowGroup hasIcons title={t.earlierVersions}>
                            {earlier.map(entry => (
                                <TableRow
                                    key={entry.version}
                                    icon={
                                        <TableRowAssetIcon name="ClockIcon" />
                                    }
                                    label={`Duskcord ${entry.version}`}
                                    subLabel={`${formatDay(entry.date, language)}, ${t.changesCount(
                                        countChanges(
                                            changesIn(entry.changes, language),
                                        ),
                                    )}`}
                                    arrow
                                    onPress={() => openWhatsNew([entry])}
                                />
                            ))}
                        </TableRowGroup>
                    )}
                    <TableRowGroup title={t.settings}>
                        <TableSwitchRow
                            label={textOf(
                                PreferencesSchema.checkForUpdates.label,
                            )}
                            subLabel={textOf(
                                PreferencesSchema.checkForUpdates.description,
                            )}
                            value={isAutomatic}
                            onValueChange={value =>
                                preferences.set('checkForUpdates', value)
                            }
                        />
                    </TableRowGroup>
                </Stack>
            </ScrollView>
        </Page>
    )
}

function StatusCard({
    state,
    update,
    language,
    isBusy,
    onCheck,
}: {
    state: UpdatesState
    update: ReleaseInfo | undefined
    language: string
    isBusy: boolean
    onCheck(): void
}) {
    const { saved, failure } = state
    const latest = saved.latest
    const isTest = !update && isTestBuild(saved, InstalledVersion)

    return (
        <Card>
            <Stack spacing={12}>
                <Stack direction="horizontal" spacing={12} align="center">
                    <Image
                        source={DuskcordLogo}
                        style={{ width: 44, height: 44 }}
                    />
                    <Stack spacing={2} style={styles.flex}>
                        <Text variant="text-md/semibold" color="text-strong">
                            {update
                                ? t.updateOut(update.versionName)
                                : t.installed(InstalledVersion)}
                        </Text>
                        <Text
                            variant="text-sm/medium"
                            color={
                                failure && !isBusy
                                    ? 'text-feedback-critical'
                                    : 'text-default'
                            }
                        >
                            {isBusy
                                ? t.checking
                                : failure
                                  ? t.checkFailed(failureText(failure))
                                  : update
                                    ? t.installed(InstalledVersion)
                                    : saved.checkedAt === undefined
                                      ? t.notCheckedYet
                                      : isTest && latest
                                        ? t.testBuild(latest.versionName)
                                        : t.upToDate}
                        </Text>
                    </Stack>
                </Stack>
                {update && (
                    <Text variant="text-sm/medium" color="text-default">
                        {hasLauncher ? t.howToUpdate : t.launcherMissingBody}
                    </Text>
                )}
                {isTest && hasLauncher && (
                    <Text variant="text-sm/medium" color="text-default">
                        {t.testBuildBody}
                    </Text>
                )}
                {saved.checkedAt !== undefined && (
                    <Text variant="text-xs/medium" color="text-muted">
                        {t.lastChecked(formatMoment(saved.checkedAt, language))}
                    </Text>
                )}
                <Stack direction="horizontal" spacing={8}>
                    {update && (
                        <View style={styles.flex}>
                            <Button
                                size="md"
                                variant="primary"
                                text={
                                    hasLauncher
                                        ? t.openLauncher
                                        : t.openReleasesPage
                                }
                                onPress={
                                    hasLauncher ? launch : openReleasesPage
                                }
                            />
                        </View>
                    )}
                    <View style={styles.flex}>
                        <Button
                            size="md"
                            variant={update ? 'secondary' : 'primary'}
                            text={t.checkNow}
                            loading={isBusy}
                            disabled={isBusy}
                            onPress={onCheck}
                        />
                    </View>
                </Stack>
            </Stack>
        </Card>
    )
}

/** What the newer release brings, as its update file says. */
function ReleaseCard({
    update,
    language,
}: {
    update: ReleaseInfo
    language: string
}) {
    const changes = changesIn(update.changes, language)

    return (
        <Card>
            <Stack spacing={12}>
                <Stack spacing={2}>
                    <Text variant="text-md/semibold" color="text-strong">
                        {t.whatsNewIn(update.versionName)}
                    </Text>
                    {update.date && (
                        <Text variant="text-xs/medium" color="text-muted">
                            {t.releasedOn(formatDay(update.date, language))}
                        </Text>
                    )}
                </Stack>
                {changes ? (
                    <ChangeList changes={changes} />
                ) : (
                    <Text variant="text-sm/medium" color="text-muted">
                        {t.noNotes}
                    </Text>
                )}
            </Stack>
        </Card>
    )
}

function failureText({ reason, status }: CheckFailure) {
    switch (reason) {
        case 'timeout':
            return t.failureTimeout
        case 'http':
            return t.failureHttp(status ?? 0)
        case 'invalid':
        case 'too-large':
            return t.failureInvalid
        case 'unavailable':
        case 'refused':
            return t.failureUnavailable
        default:
            return t.failureNetwork
    }
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

function launch() {
    let isOpen: boolean
    try {
        isOpen = openLauncher()
    } catch (e) {
        showToast({ text: t.launcherFailed(messageOf(e)), kind: 'danger' })
        return
    }

    if (isOpen) return

    const page = releasesPageUrl(__BUILD_SOURCE_REPOSITORY_URL__)
    showAlert({
        title: t.launcherMissingTitle,
        content: t.launcherMissingBody,
        buttons: page
            ? [
                  { text: t.openReleasesPage, onPress: openReleasesPage },
                  { text: t.close, kind: 'secondary' },
              ]
            : [{ text: t.close }],
    })
}

/** Opens the page of the releases in the browser. Its address is part of this build. */
function openReleasesPage() {
    const page = releasesPageUrl(__BUILD_SOURCE_REPOSITORY_URL__)
    if (page) Linking.openURL(page).catch(() => {})
}
