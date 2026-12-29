import { styles } from '@duskcord/components/_'
import Page from '@duskcord/components/Page'
import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { ToastActionCreators } from '@duskcord/discord/actions'
import { Design } from '@duskcord/discord/design'
import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { lookupGeneratedIconComponent } from '@duskcord/utils/discord'
import { useLanguage } from '@duskcord/utils/intl/react'
import { useCallback, useEffect, useState } from 'react'
import { ScrollView } from 'react-native'
import { t, translateReason } from '../messages'
import {
    getNetworkReport,
    getNetworkReportText,
    recheckNetwork,
    setNetworkEngineEnabled,
    setSecureDnsAllowed,
} from '../network'
import type {
    NetworkCheck,
    NetworkEngineStatus,
    NetworkMethod,
    NetworkProxyStatus,
    NetworkReport,
} from '../network'

const { Stack, TableRow, TableRowGroup, TableSwitchRow, Text } = Design

const CopyIcon = lookupGeneratedIconComponent('CopyIcon')
const ErrorIcon = lookupGeneratedIconComponent('CircleErrorIcon')

const PollIntervalMs = 1000

const statusLabel = (status: NetworkEngineStatus) =>
    (
        ({
            initializing: t.statusInitializing,
            active: t.statusActive,
            disabled: t.statusDisabled,
            'permission-required': t.statusPermissionRequired,
            'connection-failed': t.statusConnectionFailed,
            'unsupported-network': t.statusUnsupportedNetwork,
        }) satisfies Record<NetworkEngineStatus, string>
    )[status]

const proxyLabel = (status: NetworkProxyStatus) =>
    (
        ({
            on: t.proxyOn,
            off: t.proxyOff,
            replaced: t.proxyReplaced,
            failed: t.proxyFailed,
        }) satisfies Record<NetworkProxyStatus, string>
    )[status]

export default function DuskcordNetworkSettingScreen() {
    useLanguage()
    const { report, error, run } = useNetworkReport()

    if (!report)
        return (
            <Page>
                <Text variant="text-md/medium">
                    {error ?? t.loadingDiagnostics}
                </Text>
            </Page>
        )

    const enabled = report.consent === 'granted'
    const methods = report.methods ?? []

    return (
        <Page spacing={0}>
            <ScrollView style={styles.flex}>
                <Stack spacing={16} style={{ paddingBottom: 32 }}>
                    <TableRowGroup title={t.engine}>
                        <TableRow
                            label={statusLabel(report.status)}
                            subLabel={translateReason(report.reason)}
                        />
                        <TableSwitchRow
                            label={t.connectOnBlocked}
                            subLabel={t.connectOnBlockedDescription}
                            value={enabled}
                            onValueChange={value =>
                                run(setNetworkEngineEnabled(value))
                            }
                        />
                        <TableSwitchRow
                            label={t.allowSecureDns}
                            subLabel={t.allowSecureDnsDescription}
                            disabled={!enabled}
                            value={report.secureDnsAllowed}
                            onValueChange={value =>
                                run(setSecureDnsAllowed(value))
                            }
                        />
                    </TableRowGroup>
                    <TableRowGroup title={t.connection}>
                        <CheckRow
                            label={t.dnsResolution}
                            check={report.lookup}
                        />
                        <CheckRow label="Discord API" check={report.api} />
                        <CheckRow
                            label="Gateway WebSocket"
                            check={report.gateway}
                        />
                        <CheckRow label={t.mediaCdn} check={report.cdn} />
                        <InfoRow
                            label={t.lastCheck}
                            value={formatTime(report.checkedAt)}
                        />
                        <InfoRow
                            label={t.lastSuccess}
                            value={formatTime(report.lastSuccessAt)}
                        />
                    </TableRowGroup>
                    <TableRowGroup title={t.details}>
                        <InfoRow
                            label={t.network}
                            value={report.network ?? t.none}
                        />
                        <InfoRow
                            label={t.method}
                            subLabel={
                                report.alternatives.length
                                    ? t.alsoWorksHere(
                                          report.alternatives.join(', '),
                                      )
                                    : undefined
                            }
                            value={report.strategy}
                        />
                        <InfoRow
                            label="DNS"
                            value={report.dnsServer ?? t.system}
                        />
                        <InfoRow
                            label={t.firstConnection}
                            subLabel={t.firstConnectionDescription}
                            value={formatDuration(report.firstConnectionMs)}
                        />
                        <InfoRow
                            label={t.firstCheck}
                            subLabel={t.firstCheckDescription}
                            value={formatDuration(report.initDurationMs)}
                        />
                        <InfoRow
                            label={t.appProxy}
                            subLabel={t.appProxyDescription}
                            value={proxyLabel(report.proxy)}
                        />
                        <InfoRow
                            label={t.connections}
                            subLabel={t.connectionsDescription(
                                report.proxiedConnections,
                                report.retriedConnections,
                            )}
                            value={t.connectionsValue(
                                report.connections,
                                report.adjustedConnections,
                                report.failedConnections,
                            )}
                        />
                    </TableRowGroup>
                    {enabled && methods.length > 0 && (
                        <TableRowGroup title={t.methodsOnNetwork}>
                            {methods.map(method => (
                                <InfoRow
                                    key={method.id}
                                    label={method.id}
                                    subLabel={t.methodAnswers(
                                        method.answered,
                                        method.unanswered,
                                    )}
                                    value={describeMethod(
                                        method,
                                        report.strategy,
                                    )}
                                />
                            ))}
                        </TableRowGroup>
                    )}
                    <TableRowGroup hasIcons title={t.actions}>
                        <TableRow
                            icon={<TableRowAssetIcon name="RefreshIcon" />}
                            label={t.checkAgain}
                            disabled={report.status === 'initializing'}
                            onPress={() => run(recheckNetwork())}
                        />
                        <TableRow
                            icon={<TableRowAssetIcon name="CopyIcon" />}
                            label={t.copyDiagnostics}
                            subLabel={t.copyDiagnosticsDescription}
                            onPress={() => run(copyReport())}
                        />
                    </TableRowGroup>
                    <TableRowGroup title={t.log}>
                        {[...report.log].reverse().map((entry, index) => (
                            <TableRow
                                // biome-ignore lint/suspicious/noArrayIndexKey: entries have no identity
                                key={index}
                                label={entry.message}
                                labelLineClamp={4}
                                subLabel={formatLogTime(entry.time)}
                            />
                        ))}
                    </TableRowGroup>
                </Stack>
            </ScrollView>
        </Page>
    )
}

/** Polls the report while the screen is mounted. */
function useNetworkReport() {
    const [report, setReport] = useState<NetworkReport | null>(null)
    const [error, setError] = useState<string | null>(null)

    const refresh = useCallback(async () => {
        try {
            const next = await getNetworkReport()
            setReport(next)
            setError(next ? null : t.engineNotRunning)
        } catch (e) {
            setReport(null)
            setError(e instanceof Error ? e.message : String(e))
        }
    }, [])

    useEffect(() => {
        refresh()
        const id = setInterval(refresh, PollIntervalMs)
        return () => clearInterval(id)
    }, [refresh])

    const run = useCallback(
        async (action: Promise<unknown>) => {
            try {
                await action
            } catch (e) {
                ToastActionCreators.open('DUSKCORD_NETWORK_ERROR', {
                    text: e instanceof Error ? e.message : String(e),
                    icon: ErrorIcon,
                })
            }
            refresh()
        },
        [refresh],
    )

    return { report, error, run }
}

function CheckRow({
    label,
    check,
}: {
    label: string
    check: NetworkCheck | null
}) {
    return (
        <InfoRow
            label={label}
            subLabel={check?.detail && translateReason(check.detail)}
            value={
                check ? t.checkResult(check.ok, check.durationMs) : t.notChecked
            }
        />
    )
}

function InfoRow({
    label,
    subLabel,
    value,
}: {
    label: string
    subLabel?: string
    value: string
}) {
    return (
        <TableRow
            label={label}
            subLabel={subLabel}
            trailing={
                <Text variant="text-sm/medium" color="text-muted">
                    {value}
                </Text>
            }
        />
    )
}

function formatDuration(duration: number | null) {
    return duration === null ? t.noneYet : `${duration} ms`
}

function formatTime(time: number | null) {
    return time === null ? t.noneYet : new Date(time).toLocaleTimeString()
}

/** The log goes back for days, so entries from earlier ones say which. */
function formatLogTime(time: number) {
    const date = new Date(time)
    const isToday = date.toDateString() === new Date().toDateString()
    const clock = date.toLocaleTimeString()

    return isToday ? clock : `${date.toLocaleDateString()} ${clock}`
}

function describeMethod(method: NetworkMethod, inUse: string) {
    const state =
        method.score > 0
            ? t.methodWorks
            : method.score < 0
              ? t.methodFails
              : t.methodNotKnown

    return method.id === inUse ? t.methodInUse(state) : state
}

async function copyReport() {
    const text = await getNetworkReportText()
    if (text === null) return

    Clipboard.setString(text)
    ToastActionCreators.open('DUSKCORD_NETWORK_COPIED', {
        text: t.copied,
        icon: CopyIcon,
    })
}
