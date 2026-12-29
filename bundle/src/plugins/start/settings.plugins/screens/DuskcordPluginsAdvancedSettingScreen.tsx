import { getAssetIdByName } from '@duskcord/assets'
import { FormSwitch } from '@duskcord/components'
import { styles } from '@duskcord/components/_'
import Page from '@duskcord/components/Page'
import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { ToastActionCreators } from '@duskcord/discord/actions'
import { Tokens } from '@duskcord/discord/common/tokens'
import { Design } from '@duskcord/discord/design'
import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import {
    callPluginSystemMethod,
    getInternalPluginMeta,
    pList,
    resyncPluginSources,
} from '@duskcord/plugins/_'
import {
    listRepos,
    refreshRepo,
    repoEvents,
    setRepos,
} from '@duskcord/plugins/_/repositories'
import { noop } from '@duskcord/utils/callback'
import { lookupGeneratedIconComponent } from '@duskcord/utils/discord'
import { useLanguage } from '@duskcord/utils/intl/react'
import { useNavigation } from '@react-navigation/native'
import { useCallback, useEffect, useReducer, useState } from 'react'
import { Image, Platform, ScrollView, View } from 'react-native'
import { useStore } from 'zustand/react'
import { api } from '..'
import { PluginIcon } from '../components/PluginIcon'
import { RouteNames, Setting } from '../constants'
import { t } from '../messages'
import { addDefaultRepoIfNeeded, toConfig } from '../repos'
import { showErrorToast, showRemoveRepoConfirmation } from '../utils/alerts'
import { formatBytes, messageOf } from '../utils/strings'
import { loadUpdates, nameOf, updatesStore } from '../utils/updates'
import type {
    DownloadProgressEvent,
    Repo,
    RepoConfigEntry,
    RepoStateEvent,
} from '@duskcord/plugins/_/repositories'
import type { NavigationProp } from '@react-navigation/core'

const {
    Button,
    ContextMenu,
    IconButton,
    Stack,
    TableRow,
    TableRowGroup,
    TableSwitchRow,
    Text,
    TextInput,
} = Design

const MoreIcon = getAssetIdByName('MoreVerticalIcon')!
const UpIconComponent = lookupGeneratedIconComponent('ArrowSmallUpIcon')!
const DownIconComponent = lookupGeneratedIconComponent('ArrowSmallDownIcon')!
const TrashIconComponent = lookupGeneratedIconComponent('TrashIcon')!

interface UserRepoRowProps {
    repo: Repo
    state?: RepoStateEvent['state']
    onMove: (repo: Repo, delta: number) => void
    onRemove: (repo: Repo) => void
    onToggle: (repo: Repo, enabled: boolean) => void
}

const useRepoRowStyles = Design.createStyles({
    labelText: {
        flexShrink: 1,
    },
    icon: {
        width: 14,
        height: 14,
        tintColor: Tokens.default.colors.TEXT_SUBTLE,
    },
    iconError: {
        tintColor: Tokens.default.colors.TEXT_FEEDBACK_CRITICAL,
    },
})

function UserRepoRow({
    repo,
    state,
    onMove,
    onRemove,
    onToggle,
}: UserRepoRowProps) {
    const styles_ = useRepoRowStyles()

    const menuItems = [
        [
            {
                label: t.moveUp,
                IconComponent: UpIconComponent,
                action: () => onMove(repo, -1),
            },
            {
                label: t.moveDown,
                IconComponent: DownIconComponent,
                action: () => onMove(repo, 1),
            },
        ],
        [
            {
                label: t.refresh,
                IconComponent: lookupGeneratedIconComponent('RefreshIcon')!,
                action: () =>
                    refreshRepo(repo.url).catch(e => {
                        showErrorToast(messageOf(e), 'REFRESH_ERROR')
                    }),
            },
            {
                label: t.copyUrl,
                IconComponent: lookupGeneratedIconComponent('CopyIcon')!,
                action: () => {
                    Clipboard.setString(repo.url)
                },
            },
            {
                label: t.remove,
                IconComponent: TrashIconComponent,
                variant: 'destructive' as const,
                action: () =>
                    showRemoveRepoConfirmation(repo, () => onRemove(repo)),
            },
        ],
    ]

    return (
        <TableRow
            icon={
                <PluginIcon
                    size={24}
                    icon={repo.icon || 'GlobeEarthIcon'}
                    defaultIcon={getAssetIdByName('GlobeEarthIcon')}
                />
            }
            label={
                <Stack direction="horizontal" spacing={8}>
                    <Text
                        variant="text-md/medium"
                        color="text-strong"
                        style={styles_.labelText}
                    >
                        {repo.name ?? repo.url}
                    </Text>
                    {state !== 'ready' && state !== undefined && (
                        <Image
                            source={
                                getAssetIdByName(
                                    state === 'error'
                                        ? 'CircleErrorIcon'
                                        : 'RefreshIcon',
                                )!
                            }
                            style={[
                                styles_.icon,
                                state === 'error' && styles_.iconError,
                            ]}
                        />
                    )}
                </Stack>
            }
            subLabel={repo.description || repo.url}
            trailing={
                <Stack
                    direction="horizontal"
                    spacing={8}
                    style={{ alignItems: 'center' }}
                >
                    <ContextMenu
                        items={menuItems}
                        title={repo.name ?? repo.url}
                    >
                        {props => (
                            <IconButton
                                {...props}
                                icon={MoreIcon}
                                size="sm"
                                variant="secondary"
                            />
                        )}
                    </ContextMenu>
                    <FormSwitch
                        value={repo.enabled}
                        onValueChange={enabled => onToggle(repo, enabled)}
                    />
                </Stack>
            }
        />
    )
}

export default function DuskcordPluginsAdvancedSettingScreen() {
    useLanguage()
    const navigation = useNavigation<NavigationProp<any>>()
    // Internal repositories are native-managed and not part of the config.
    const [repos, setReposState] = useState<Repo[]>([])
    const [url, setUrl] = useState('')
    const [error, setError] = useState<string | null>(null)
    const busy = useStore(
        updatesStore,
        state => state.checking || state.installing,
    )
    const updates = useStore(updatesStore, state => state.updates)
    const [repoStates, setRepoStates] = useState<
        Record<string, RepoStateEvent['state']>
    >({})
    const [progress, setProgress] = useState<DownloadProgressEvent | null>(null)
    const [n, forceUpdate] = useReducer(x => ~x, 0)

    useEffect(() => {
        const onRepoState = (event: RepoStateEvent) => {
            setRepoStates(states => ({ ...states, [event.url]: event.state }))
        }
        const onProgress = (event: DownloadProgressEvent) => {
            setProgress(event.received >= event.total ? null : event)
        }

        repoEvents.on('repoState', onRepoState)
        repoEvents.on('downloadProgress', onProgress)
        return () => {
            repoEvents.off('repoState', onRepoState)
            repoEvents.off('downloadProgress', onProgress)
        }
    }, [])

    const settings = api.jsonStorage.use()

    const refresh = useCallback(() => {
        listRepos().then(setReposState, e =>
            showErrorToast(messageOf(e), 'LIST_REPOS_ERROR'),
        )
    }, [])

    // biome-ignore lint/correctness/useExhaustiveDependencies: forceUpdate so we can refresh the screen
    useEffect(refresh, [refresh, n])

    const commit = useCallback(
        async (config: RepoConfigEntry[]) => {
            try {
                await setRepos(config)
            } catch (e) {
                showErrorToast(messageOf(e), 'SET_REPOS_ERROR')
            }
            refresh()
        },
        [refresh],
    )

    const userRepos = repos.filter(repo => !repo.internal)

    const move = useCallback(
        (repo: Repo, delta: number) => {
            const config = toConfig(userRepos)
            const from = config.findIndex(entry => entry.url === repo.url)
            const to = from + delta
            if (from < 0 || to < 0 || to >= config.length) return
            ;[config[from], config[to]] = [config[to], config[from]]
            commit(config)
        },
        [commit, userRepos],
    )

    const addRepo = useCallback(async () => {
        const added = url.trim()
        await commit([...toConfig(userRepos), { url: added, enabled: true }])
        setUrl('')

        try {
            // Refresh the new repository right away so its plugins show up
            await refreshRepo(added)
        } catch (e) {
            showErrorToast(messageOf(e), 'REFRESH_ERROR')
        }
        refresh()
    }, [commit, refresh, url, userRepos])

    const removeRepo = useCallback(
        async (repo: Repo) => {
            await commit(toConfig(userRepos.filter(r => r.url !== repo.url)))

            // Plugins installed from the removed repository turn Sideloaded
            resyncPluginSources().catch(noop)
        },
        [commit, userRepos],
    )

    const toggleRepo = useCallback(
        (repo: Repo, enabled: boolean) => {
            commit(
                toConfig(userRepos).map(entry =>
                    entry.url === repo.url ? { ...entry, enabled } : entry,
                ),
            )
        },
        [commit, userRepos],
    )

    const checkForUpdates = useCallback(async () => {
        setError(null)
        try {
            if (!(await loadUpdates(true))) setError(t.refreshSomeFailed)
        } catch {
            setError(t.checkFailed)
        } finally {
            refresh()
        }
    }, [refresh])

    const lastCheckedSubLabel =
        error ||
        (busy
            ? t.checkingForUpdates
            : updates !== null && !updates.length
              ? t.allUpToDate
              : settings?.lastUpdateCheck !== undefined &&
                t.lastChecked(
                    new Date(settings.lastUpdateCheck).toLocaleString(),
                ))

    const pausedAmount = getPausedAmount()

    return (
        <Page spacing={0}>
            <ScrollView keyboardShouldPersistTaps="handled" style={styles.flex}>
                <Stack spacing={16} style={{ paddingBottom: 32 }}>
                    <Stack direction="horizontal" spacing={8}>
                        <View style={styles.grow}>
                            <TextInput
                                label={t.repositoryUrl}
                                onChange={setUrl}
                                placeholder="https://plugins.local/index.json"
                                size="md"
                                value={url}
                            />
                        </View>
                    </Stack>
                    <Button
                        disabled={!url.trim()}
                        onPress={addRepo}
                        text={t.addRepository}
                        variant="primary"
                    />
                    <TableRowGroup hasIcons title={t.repositories}>
                        {repos.map(repo =>
                            repo.internal ? (
                                <TableRow
                                    icon={<TableRowAssetIcon name="LockIcon" />}
                                    key={repo.url}
                                    label={repo.name ?? repo.url}
                                    subLabel={repo.description ?? repo.url}
                                />
                            ) : (
                                <UserRepoRow
                                    key={repo.url}
                                    repo={repo}
                                    state={repoStates[repo.url]}
                                    onMove={move}
                                    onRemove={removeRepo}
                                    onToggle={toggleRepo}
                                />
                            ),
                        )}
                    </TableRowGroup>
                    <TableRowGroup
                        title={t.updates}
                        description={
                            pausedAmount
                                ? t.updatesPausedFor(pausedAmount)
                                : undefined
                        }
                    >
                        <TableSwitchRow
                            label={t.autoUpdate}
                            subLabel={t.autoUpdateDescription}
                            onValueChange={autoUpdate => {
                                api.jsonStorage.set({ autoUpdate })
                            }}
                            value={settings?.autoUpdate ?? true}
                        />
                        <TableSwitchRow
                            label={t.skipMetered}
                            subLabel={t.skipMeteredDescription}
                            disabled={!(settings?.autoUpdate ?? true)}
                            onValueChange={skipUpdatesOnExpensiveNetwork => {
                                api.jsonStorage.set({
                                    skipUpdatesOnExpensiveNetwork,
                                })
                            }}
                            value={
                                settings?.skipUpdatesOnExpensiveNetwork ?? false
                            }
                        />
                        <TableRow
                            icon={<TableRowAssetIcon name="RefreshIcon" />}
                            label={t.checkForUpdates}
                            subLabel={lastCheckedSubLabel}
                            disabled={busy || !userRepos.length}
                            onPress={checkForUpdates}
                        />
                        {progress ? (
                            <TableRow
                                icon={<TableRowAssetIcon name="<EMPTY>" />}
                                label={t.downloading(
                                    nameOf(progress.id),
                                    progress.version,
                                )}
                                subLabel={t.downloadProgress(
                                    formatBytes(progress.received),
                                    formatBytes(progress.total),
                                    progress.index,
                                    progress.count,
                                )}
                            />
                        ) : null}
                        {updates?.length ? (
                            <TableRow
                                icon={<TableRowAssetIcon name="DownloadIcon" />}
                                label={t.viewUpdates}
                                subLabel={t.updatesAvailable(updates.length)}
                                arrow
                                disabled={busy}
                                onPress={() =>
                                    navigation.navigate(
                                        RouteNames[
                                            Setting.DuskcordPluginsUpdates
                                        ],
                                    )
                                }
                            />
                        ) : null}
                    </TableRowGroup>
                    <TableRowGroup hasIcons title={t.advanced}>
                        {Platform.OS !== 'ios' ? (
                            <TableRow
                                icon={<TableRowAssetIcon name="DownloadIcon" />}
                                label={t.installFromFile}
                                onPress={() =>
                                    callPluginSystemMethod(
                                        'duskcord.plugins.installFile',
                                        [],
                                    ).catch(e =>
                                        showErrorToast(
                                            messageOf(e),
                                            'INSTALL_FILE_ERROR',
                                        ),
                                    )
                                }
                            />
                        ) : (
                            <></>
                        )}
                        <TableRow
                            icon={<TableRowAssetIcon name="GlobeEarthIcon" />}
                            label={t.restoreDefaultRepository}
                            onPress={async () => {
                                try {
                                    const restored =
                                        await addDefaultRepoIfNeeded(true)
                                    if (!restored) {
                                        ToastActionCreators.open(
                                            'DUSKCORD_DEFAULT_REPO_NO_ACTION',
                                            {
                                                text: t.nothingToRestore,
                                                icon: lookupGeneratedIconComponent(
                                                    'FileWarningIcon',
                                                ),
                                            },
                                        )

                                        return
                                    }

                                    forceUpdate()
                                } catch (e) {
                                    showErrorToast(
                                        messageOf(e),
                                        'RESTORE_DEFAULT_REPO_ERROR',
                                    )
                                }
                            }}
                        />
                    </TableRowGroup>
                </Stack>
            </ScrollView>
        </Page>
    )
}

function getPausedAmount() {
    return [...pList.values()].filter(
        p => getInternalPluginMeta(p).source?.held,
    ).length
}
