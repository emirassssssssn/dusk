import { styles } from '@duskcord/components/_'
import Hint from '@duskcord/components/Hint'
import Page from '@duskcord/components/Page'
import { Design } from '@duskcord/discord/design'
import { confirm } from '@duskcord/ui'
import { useLanguage } from '@duskcord/utils/intl/react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { ScrollView } from 'react-native'
import { isDevToolsRunning, subscribeDevTools } from '~/devtools/session'
import { normalizeCode, readAddress } from '~/link/address'
import { connectLink, link, relinkLink } from '~/link/instance'
import { describeProblem, describeStatus } from '~/link/labels'
import { t } from '~/link/messages'
import { getLinkPlugins, subscribeLinkPlugins } from '~/link/plugins'

const { Button, Stack, TableRow, TableRowGroup, Text, TextInput } = Design

const formatTime = (time: number) =>
    new Date(time).toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
    })

export default function DuskcordLinkSettingScreen() {
    useLanguage()
    const status = useSyncExternalStore(link.subscribe, link.getStatus)
    const runs = useSyncExternalStore(link.subscribe, link.getRuns)
    const devTools = useSyncExternalStore(subscribeDevTools, isDevToolsRunning)
    const plugins = useSyncExternalStore(subscribeLinkPlugins, getLinkPlugins)
    const [address, setAddress] = useState(() =>
        status.state === 'idle' ? '' : (status.address ?? ''),
    )
    const [code, setCode] = useState('')
    const [problem, setProblem] = useState<string>()

    const isActive =
        status.state === 'connecting' ||
        status.state === 'checking' ||
        status.state === 'linked'

    // A secret of this link only, so it leaves the field once the link stands
    useEffect(() => {
        if (status.state === 'linked') setCode('')
    }, [status.state])

    async function start() {
        const read = readAddress(address)
        if (typeof read === 'string')
            return setProblem(
                describeProblem(read === 'invalid' ? 'invalid-address' : read),
            )
        if (!normalizeCode(code))
            return setProblem(describeProblem('invalid-code'))
        setProblem(undefined)

        const isSure = await confirm({
            title: t.confirmTitle,
            content: t.confirmBody(address.trim()),
            confirmText: t.connect,
            cancelText: t.cancel,
            isDangerous: true,
        })
        if (!isSure) return

        const failed = connectLink(address, code)
        if (failed) setProblem(describeProblem(failed))
    }

    function relink() {
        setProblem(undefined)
        const failed = relinkLink()
        if (failed) setProblem(describeProblem(failed))
    }

    return (
        <Page spacing={0}>
            <ScrollView keyboardShouldPersistTaps="handled" style={styles.flex}>
                <Stack spacing={16} style={{ paddingBottom: 32 }}>
                    <Hint>{t.intro}</Hint>
                    <TableRowGroup title={t.status}>
                        <TableRow
                            label={describeStatus(status)}
                            subLabel={
                                status.state === 'linked'
                                    ? `${t.since(formatTime(status.since))}, ${t.runs(runs)}`
                                    : undefined
                            }
                        />
                    </TableRowGroup>
                    {status.state === 'linked' &&
                        (devTools || plugins.size > 0) && (
                            <TableRowGroup title={t.fromComputer}>
                                {devTools && (
                                    <TableRow
                                        label={t.devTools}
                                        subLabel={t.devToolsRunning}
                                    />
                                )}
                                {[...plugins].map(([id, name]) => (
                                    <TableRow
                                        key={id}
                                        label={name}
                                        subLabel={t.pluginFromComputer(id)}
                                    />
                                ))}
                            </TableRowGroup>
                        )}
                    {isActive ? (
                        <Button
                            text={
                                status.state === 'linked'
                                    ? t.disconnect
                                    : t.cancel
                            }
                            variant="destructive"
                            onPress={() => link.disconnect()}
                        />
                    ) : (
                        <Stack spacing={12}>
                            <TextInput
                                label={t.address}
                                onChange={setAddress}
                                placeholder="192.168.1.20:4041"
                                size="md"
                                value={address}
                            />
                            <TextInput
                                label={t.code}
                                onChange={setCode}
                                placeholder="XXXX-XXXX-XXXX"
                                size="md"
                                value={code}
                            />
                            {problem && (
                                <Text
                                    color="text-feedback-critical"
                                    variant="text-sm/medium"
                                >
                                    {problem}
                                </Text>
                            )}
                            <Button
                                disabled={!address.trim() || !code.trim()}
                                onPress={start}
                                text={t.connect}
                                variant="primary"
                            />
                            {status.state === 'closed' && status.canRelink && (
                                <Button
                                    onPress={relink}
                                    text={t.relink}
                                    variant="secondary"
                                />
                            )}
                        </Stack>
                    )}
                    <Stack spacing={4}>
                        {[t.stepRun, t.stepType, t.stepUse].map(
                            (step, index) => (
                                <Text
                                    color="text-muted"
                                    key={step}
                                    variant="text-sm/medium"
                                >
                                    {`${index + 1}. ${step}`}
                                </Text>
                            ),
                        )}
                    </Stack>
                    <Text
                        color="text-feedback-warning"
                        variant="text-sm/semibold"
                    >
                        {t.warning}
                    </Text>
                </Stack>
            </ScrollView>
        </Page>
    )
}
