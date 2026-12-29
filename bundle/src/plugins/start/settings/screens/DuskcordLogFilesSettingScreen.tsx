import { styles } from '@duskcord/components/_'
import Page from '@duskcord/components/Page'
import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { Design } from '@duskcord/discord/design'
import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { confirm, showActionsSheet, showAlert, showToast } from '@duskcord/ui'
import { useLanguage } from '@duskcord/utils/intl/react'
import { useCallback, useEffect, useState } from 'react'
import { ScrollView, useWindowDimensions } from 'react-native'
import { t } from '~/console/messages'
import {
    clearLogFiles,
    deleteLogFile,
    exportLogFile,
    listLogFiles,
    readLogFile,
} from '~/console/native'
import {
    describeFileError,
    describeFileName,
    formatSize,
    MaxCopyChars,
} from '~/console/view'
import { preferences } from '~/preferences'
import { t as settingsTexts } from '../messages'
import type { LogFileInfo } from '~/console/native'

const { Card, Stack, TableRow, TableRowGroup, Text } = Design

/** Most of a file that the page shows, as a long text is slow to draw. */
const MaxShownChars = 60_000

export default function DuskcordLogFilesSettingScreen() {
    useLanguage()
    const saving = preferences.use('saveLogs')
    const { files, error, refresh } = useLogFiles()

    if (!files)
        return (
            <Page>
                <Text variant="text-md/medium">{error ?? t.loading}</Text>
            </Page>
        )

    return (
        <Page spacing={0}>
            <ScrollView style={styles.flex}>
                <Stack spacing={16} style={{ paddingBottom: 32 }}>
                    <Card>
                        <Stack spacing={8}>
                            <Text variant="text-sm/medium" color="text-default">
                                {t.logFilesIntro}
                            </Text>
                            <Text variant="text-sm/medium" color="text-muted">
                                {t.privacy}
                            </Text>
                            {!saving && (
                                <Text
                                    variant="text-sm/medium"
                                    color="text-feedback-warning"
                                >
                                    {t.switchIsOff}
                                </Text>
                            )}
                        </Stack>
                    </Card>
                    <TableRowGroup hasIcons title={t.files}>
                        {files.length ? (
                            files.map(file => (
                                <TableRow
                                    key={file.name}
                                    icon={<TableRowAssetIcon name="FileIcon" />}
                                    label={describeFileName(file.name)}
                                    subLabel={[
                                        file.current ? t.beingWritten : null,
                                        t.fileDetails(
                                            formatSize(file.size),
                                            formatTime(file.modified),
                                        ),
                                    ]
                                        .filter(Boolean)
                                        .join('\n')}
                                    arrow
                                    onPress={() =>
                                        showFileActions(file, refresh)
                                    }
                                />
                            ))
                        ) : (
                            <TableRow
                                icon={
                                    <TableRowAssetIcon name="CircleCheckIcon" />
                                }
                                label={t.noLogFiles}
                            />
                        )}
                    </TableRowGroup>
                    <TableRowGroup hasIcons title={settingsTexts.actions}>
                        <TableRow
                            icon={<TableRowAssetIcon name="RefreshIcon" />}
                            label={t.refresh}
                            onPress={refresh}
                        />
                        <TableRow
                            icon={
                                <TableRowAssetIcon
                                    name="TrashIcon"
                                    variant="danger"
                                />
                            }
                            label={t.deleteAll}
                            variant="danger"
                            disabled={!files.length}
                            onPress={() => deleteAll(refresh)}
                        />
                    </TableRowGroup>
                </Stack>
            </ScrollView>
        </Page>
    )
}

function useLogFiles() {
    const [files, setFiles] = useState<LogFileInfo[] | null>(null)
    const [error, setError] = useState<string | null>(null)

    const refresh = useCallback(async () => {
        try {
            setFiles(await listLogFiles())
            setError(null)
        } catch (e) {
            setError(messageOf(e))
        }
    }, [])

    useEffect(() => {
        refresh()
    }, [refresh])

    return { files, error, refresh }
}

function showFileActions(file: LogFileInfo, refresh: () => Promise<void>) {
    showActionsSheet({
        title: describeFileName(file.name),
        actions: [
            {
                label: t.view,
                icon: 'EyeIcon',
                onPress: () => attempt(() => viewFile(file.name)),
            },
            {
                label: t.saveToDownloads,
                subLabel: t.saveToDownloadsDescription,
                icon: 'DownloadIcon',
                onPress: () => saveFile(file.name),
            },
            {
                label: t.copyFile,
                icon: 'CopyIcon',
                onPress: () => attempt(() => copyFile(file.name)),
            },
            {
                label: t.deleteFile,
                icon: 'TrashIcon',
                kind: 'danger',
                onPress: () =>
                    attempt(async () => {
                        await deleteLogFile(file.name)
                        await refresh()
                    }),
            },
        ],
    })
}

async function viewFile(name: string) {
    const text = await readLogFile(name)
    if (text === null) throw new Error(t.fileGone)

    const cut = text.length > MaxShownChars
    showAlert({
        key: 'duskcord-log-file',
        title: describeFileName(name),
        content: (
            <FileText
                text={cut ? text.slice(text.length - MaxShownChars) : text}
                cut={cut || text.startsWith('... (')}
            />
        ),
        buttons: [{ text: t.close, kind: 'secondary' }],
    })
}

function FileText({ text, cut }: { text: string; cut: boolean }) {
    const { height } = useWindowDimensions()

    return (
        <ScrollView fadingEdgeLength={32} style={{ maxHeight: height * 0.6 }}>
            {cut && (
                <Text variant="text-sm/medium" color="text-muted">
                    {t.shownEnd}
                </Text>
            )}
            <Text
                variant="text-xs/medium"
                color="text-default"
                selectable
                style={{ fontFamily: 'monospace', textAlign: 'left' }}
            >
                {text}
            </Text>
        </ScrollView>
    )
}

async function saveFile(name: string) {
    try {
        showToast({
            key: 'duskcord-log-file-saved',
            text: t.savedTo(await exportLogFile(name)),
            kind: 'success',
        })
    } catch (e) {
        showToast({
            key: 'duskcord-log-file-saved',
            text: t.saveFailed(messageOf(e)),
            kind: 'danger',
        })
    }
}

async function copyFile(name: string) {
    const text = await readLogFile(name)
    if (text === null) throw new Error(t.fileGone)

    const cut = text.length > MaxCopyChars
    Clipboard.setString(cut ? text.slice(text.length - MaxCopyChars) : text)
    showToast({
        key: 'duskcord-log-file-copied',
        text: cut || text.startsWith('... (') ? t.copiedEnd : t.copied,
        icon: 'CopyIcon',
    })
}

async function deleteAll(refresh: () => Promise<void>) {
    const sure = await confirm({
        title: t.deleteAllTitle,
        content: t.deleteAllDescription,
        confirmText: t.delete,
        cancelText: t.cancel,
        isDangerous: true,
    })
    if (!sure) return

    await attempt(clearLogFiles)
    await refresh()
}

/** Runs an action and shows its error in a toast. */
async function attempt(action: () => Promise<unknown>) {
    try {
        await action()
    } catch (e) {
        showToast({
            key: 'duskcord-log-file-failed',
            text: t.actionFailed(messageOf(e)),
            kind: 'danger',
        })
    }
}

/** One line for a toast, as native errors hold a whole stack trace. */
function messageOf(e: unknown) {
    return describeFileError(e, t.storagePermission)
}

function formatTime(time: number) {
    return new Date(time).toLocaleString()
}
