import { getAssetIdByName } from '@duskcord/assets'
import { styles } from '@duskcord/components/_'
import ErrorBoundary from '@duskcord/components/ErrorBoundary'
import { Tokens } from '@duskcord/discord/common/tokens'
import { Design } from '@duskcord/discord/design'
import { ClientInfoModule } from '@duskcord/discord/native'
import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { ReactNativeSafeAreaContext } from '@duskcord/externals/react-native-safe-area-context'
import { reloadApp } from '@duskcord/modules/native/app'
import {
    getInternalPluginMeta,
    isDefaultsOnlyBoot,
    isPluginEnabledInActiveSlot,
    isPluginInternal,
    pList,
    requestNextBootDefaultsOnly,
} from '@duskcord/plugins/_'
import { formatVersion } from '@duskcord/plugins/utils'
import { showToast } from '@duskcord/ui'
import { getErrorStack } from '@duskcord/utils/error'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
    ActivityIndicator,
    Text as PlainText,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    View,
} from 'react-native'
import { FullVersion } from '~/constants'
import {
    buildErrorReport,
    classifyError,
    findSuspect,
    originOfError,
    parseStack,
    withoutErrorText,
} from '~/crashes/analysis'
import { runningPlugins } from '~/crashes/plugins'
import { getRNVersion } from '~plugins/start/settings/definitions/shared'
import {
    findStoppablePlugin,
    planFirstAid,
    recentAidFor,
    tellWhoWaits,
    turnOffPlugin,
    turnOnAgain,
    watchFirstAid,
} from '../first-aid'
import { t } from '../messages'
import type { AnyPlugin } from '@duskcord/plugins/_'
import type {
    BundleFiles,
    ErrorExplanation,
    Frame,
    FrameOrigin,
    Suspect,
    SuspectReason,
} from '~/crashes/analysis'
import type { Aid } from '../first-aid'

const { createStyles, Button, Card, Stack, Text } = Design

/** Frames of each stack in the details. The report has all of them. */
const MaxShownFrames = 40

const useErrorBoundaryStyles = createStyles({
    view: {
        backgroundColor: Tokens.default.colors.BACKGROUND_BASE_LOWER,
        flex: 1,
    },
})

const additionalStyles = StyleSheet.create({
    content: {
        paddingHorizontal: 16,
        paddingVertical: 24,
        gap: 16,
    },
    header: {
        gap: 4,
    },
    card: {
        gap: 8,
    },
    mono: {
        fontFamily: 'monospace',
    },
    center: {
        textAlign: 'center',
    },
    aid: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 16,
        padding: 24,
    },
    wayOut: {
        gap: 8,
        padding: 16,
    },
    plain: {
        flex: 1,
        justifyContent: 'center',
        gap: 16,
        padding: 24,
        backgroundColor: '#1c1d22',
    },
    plainText: {
        color: '#ffffff',
        fontSize: 15,
    },
    plainButton: {
        alignItems: 'center',
        borderRadius: 12,
        padding: 12,
        backgroundColor: '#5865f2',
    },
})

interface RenderError extends Error {
    componentStack?: string
}

export interface ErrorBoundaryScreenProps {
    error: RenderError | unknown
    /** Components around the broken one, as React tells them. */
    componentStack?: string | null
    rerender: () => void
    reload: () => void
    /** What stands for the page that broke. The same value for the same page, each time that it breaks. */
    page?: object
}

function fileOf(fn: (...args: never[]) => unknown) {
    try {
        return (HermesInternal as HermesInternalObject).getFunctionLocation(fn)
            .fileName
    } catch {
        return undefined
    }
}

// `alert` is a function of Discord's bundle
const Files: BundleFiles = {
    discord: fileOf(alert),
    duskcord: fileOf(ErrorBoundaryScreen),
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

interface Analysis {
    /** Text of the error, like `TypeError: x`. */
    message: string
    explanation?: ErrorExplanation
    stack: Frame[]
    components: Frame[]
    suspect?: Suspect
    origin: FrameOrigin
}

function analyze(error: unknown, componentStack: string | undefined): Analysis {
    const message = String(error)

    try {
        // The text of the error can have lines that read like frames
        const trace = withoutErrorText(
            error instanceof Error ? (error.stack ?? '') : '',
            message,
        )

        const stack = parseStack(trace, Files)
        const components = parseStack(componentStack, Files)

        return {
            message,
            explanation: classifyError(message),
            stack,
            components,
            suspect: findSuspect(stack, components),
            origin: originOfError(stack),
        }
    } catch {
        return { message, stack: [], components: [], origin: 'unknown' }
    }
}

function explain({ kind, detail }: ErrorExplanation) {
    switch (kind) {
        case 'invalid-element':
            return t.whyInvalidElement
        case 'object-as-child':
            return t.whyObjectAsChild
        case 'render-loop':
            return t.whyRenderLoop
        case 'hooks':
            return t.whyHooks
        case 'text-outside-text':
            return t.whyTextOutsideText
        case 'missing-native-view':
            return t.whyMissingNativeView
        case 'react-code':
            return t.whyReactCode(detail ?? '?')
        case 'read-property':
            return detail ? t.whyReadProperty(detail) : t.whyNotAnObject
        case 'not-a-function':
            return t.whyNotAFunction
        case 'not-defined':
            return t.whyNotDefined(detail ?? '?')
        case 'stack-overflow':
            return t.whyStackOverflow
        case 'not-an-object':
            return t.whyNotAnObject
        case 'read-only':
            return t.whyReadOnly
        case 'not-iterable':
            return t.whyNotIterable
        case 'bad-json':
            return t.whyBadJson
    }
}

const ReasonTexts: Record<SuspectReason, () => string> = {
    threw: () => t.causeThrew,
    called: () => t.causeCalled,
    rendered: () => t.causeRendered,
    around: () => t.causeAround,
}

function originText(origin: FrameOrigin) {
    if (origin === 'duskcord') return t.causeDuskcord
    if (origin === 'discord') return t.causeDiscord
    return t.causeUnknown
}

function labelOf(plugin: AnyPlugin) {
    return t.pluginVersion(
        plugin.manifest.name,
        formatVersion(plugin.manifest.version),
    )
}

function frameLines(frames: Frame[]) {
    const lines = frames.slice(0, MaxShownFrames).map(frame => {
        const from = frame.plugin ?? frame.origin
        return `[${from}] ${frame.name || '?'}`
    })
    if (frames.length > MaxShownFrames)
        lines.push(`+${frames.length - MaxShownFrames}`)

    return lines.join('\n')
}

/**
 * The page that shows in place of a part of the app that broke.
 * Tells what happened in plain words and which plugin is the likely cause, and turns that plugin off
 * by itself if the user allows it.
 */
export default function ErrorBoundaryScreen(props: ErrorBoundaryScreenProps) {
    return (
        <ErrorBoundary fallback={<PlainScreen {...props} />}>
            <RichScreen {...props} />
        </ErrorBoundary>
    )
}

function RichScreen({
    error,
    componentStack,
    rerender,
    reload,
    page,
}: ErrorBoundaryScreenProps) {
    const errorBoundaryStyles = useErrorBoundaryStyles()

    const stackOfComponents =
        (error as RenderError | null)?.componentStack ??
        componentStack ??
        undefined

    const analysis = useMemo(
        () => analyze(error, stackOfComponents),
        [error, stackOfComponents],
    )

    const { suspect, explanation } = analysis
    const plugin = suspect && pList.get(suspect.plugin)

    // Only asks what first aid would do. Nothing changes while the page draws, as React can draw it twice.
    const [plan] = useState(() =>
        suspect ? planFirstAid(suspect, page) : undefined,
    )
    const [isAiding, setIsAiding] = useState(plan !== undefined)
    const [hasWayOut, setHasWayOut] = useState(false)
    /** The plugin that first aid turned on again, with the names of the plugins that wait for the next start. */
    const [undone, setUndone] = useState<{ name: string; waiting: string[] }>()
    const [isBusy, setIsBusy] = useState(false)
    /** Whether a button of this page is at work, which draws the page again by itself when it is done. */
    const isActing = useRef(false)
    const [showsDetails, setShowsDetails] = useState(false)
    const [recent, setRecent] = useState(() => recentAidFor(page))

    // biome-ignore lint/correctness/useExhaustiveDependencies: Once, for the error that the page opened with
    useEffect(() => {
        if (!suspect) return

        return watchFirstAid(suspect, page, plan, {
            redraw: rerender,
            showWayOut: () => setHasWayOut(true),
            showPage(outcome) {
                if (outcome?.kind === 'undone') {
                    const { name } = outcome.aid
                    setUndone({ name, waiting: outcome.waiting })
                    // The page tells about the plugin itself
                    tellWhoWaits(
                        outcome.waiting.filter(other => other !== name),
                    )
                }

                if (outcome) setRecent(recentAidFor(page))
                setIsAiding(false)
            },
            isActing: () => isActing.current,
        })
    }, [])

    function enterRecoveryMode() {
        requestNextBootDefaultsOnly()
        reloadApp()
    }

    if (isAiding) {
        const name = plugin?.manifest.name ?? suspect?.plugin ?? ''

        return (
            <ReactNativeSafeAreaContext.SafeAreaView
                style={errorBoundaryStyles.view}
            >
                <View style={additionalStyles.aid}>
                    <ActivityIndicator size="large" />
                    <Text
                        variant="text-md/medium"
                        style={additionalStyles.center}
                    >
                        {plan === 'undo'
                            ? t.turningOnAgain(name)
                            : plan === 'check'
                              ? t.checking
                              : t.turningOff(name)}
                    </Text>
                </View>
                {hasWayOut && (
                    <View style={additionalStyles.wayOut}>
                        <Button
                            icon={getAssetIdByName('RefreshIcon')}
                            variant="secondary"
                            text={t.reload}
                            onPress={reload}
                        />
                        {!isDefaultsOnlyBoot && (
                            <Button
                                icon={getAssetIdByName('ShieldIcon')}
                                variant="secondary"
                                text={t.enterRecoveryMode}
                                onPress={enterRecoveryMode}
                            />
                        )}
                    </View>
                )}
            </ReactNativeSafeAreaContext.SafeAreaView>
        )
    }

    const Client = ClientInfoModule.getConstants()

    /** Runs {@link action} with the buttons off, and tells if it fails. */
    function run(
        action: () => Promise<unknown>,
        failed: (reason: string) => string,
    ) {
        setIsBusy(true)
        isActing.current = true
        action()
            .catch(e =>
                showToast({ text: failed(messageOf(e)), kind: 'danger' }),
            )
            .finally(() => {
                isActing.current = false
                setIsBusy(false)
            })
    }

    function copyReport() {
        const aid = recent
            ? `turned off ${recent.id}, the page broke again`
            : suspect && plugin && !isPluginEnabledInActiveSlot(plugin)
              ? 'the plugin is off'
              : undefined

        Clipboard.setString(
            buildErrorReport({
                error: analysis.message,
                versions: `Duskcord ${FullVersion}, Discord ${Client.Version} (${Client.Build}), React Native ${getRNVersion()}, ${Platform.OS} ${Platform.Version}`,
                explanation,
                suspect,
                suspectLabel: plugin
                    ? `${plugin.manifest.id} ${formatVersion(plugin.manifest.version)}`
                    : undefined,
                aid,
                plugins: runningPlugins(),
                stack: analysis.stack,
                components: analysis.components,
                raw: getErrorStack(error),
            }),
        )
        showToast({ text: t.reportCopied, kind: 'success' })
    }

    return (
        <ReactNativeSafeAreaContext.SafeAreaView
            style={errorBoundaryStyles.view}
        >
            <ScrollView contentContainerStyle={additionalStyles.content}>
                <View style={additionalStyles.header}>
                    <Text variant="heading-xl/bold">{t.pageBroke}</Text>
                    <Text variant="text-md/normal">
                        {t.pageBrokeDescription}
                    </Text>
                    <Text variant="text-sm/semibold" color="text-muted">
                        {Client.Version} ({Client.Build}) • RN {getRNVersion()}{' '}
                        • {FullVersion}
                    </Text>
                </View>

                <Card style={additionalStyles.card}>
                    <Text variant="heading-md/semibold">{t.whatHappened}</Text>
                    {explanation && (
                        <Text variant="text-md/medium">
                            {explain(explanation)}
                        </Text>
                    )}
                    <Text
                        selectable
                        variant="text-sm/medium"
                        color="text-muted"
                        style={additionalStyles.mono}
                    >
                        {analysis.message}
                    </Text>
                </Card>

                <Card style={additionalStyles.card}>
                    <Text variant="heading-md/semibold">{t.likelyCause}</Text>
                    {recent && (
                        <AidNote
                            aid={recent}
                            disabled={isBusy}
                            onTurnOn={() =>
                                run(async () => {
                                    tellWhoWaits(await turnOnAgain(recent))
                                    setRecent(undefined)
                                }, t.turnOnFailed)
                            }
                        />
                    )}
                    {undone && (
                        <Text
                            variant="text-md/medium"
                            color="text-feedback-warning"
                        >
                            {undone.waiting.includes(undone.name)
                                ? t.undoneWaiting(undone.name)
                                : t.undone(undone.name)}
                        </Text>
                    )}
                    {suspect ? (
                        <SuspectNote
                            suspect={suspect}
                            plugin={plugin}
                            disabled={isBusy}
                            // Turning it off was just tried, and did not help
                            canTurnOff={!undone}
                            onTurnOff={() =>
                                run(async () => {
                                    // Another page can have turned it off meanwhile
                                    const stoppable = findStoppablePlugin(
                                        suspect.plugin,
                                    )
                                    if (stoppable)
                                        await turnOffPlugin(
                                            stoppable,
                                            false,
                                            page,
                                        )

                                    rerender()
                                }, t.turnOffFailed)
                            }
                        />
                    ) : (
                        !recent && (
                            <Text variant="text-md/medium">
                                {originText(analysis.origin)}
                            </Text>
                        )
                    )}
                </Card>

                <Stack spacing={8}>
                    <Stack direction="horizontal" spacing={16}>
                        <Button
                            icon={getAssetIdByName('RetryIcon')}
                            style={styles.flex}
                            text={t.tryAgain}
                            disabled={isBusy}
                            onPress={rerender}
                        />
                        <Button
                            icon={getAssetIdByName('RefreshIcon')}
                            style={styles.flex}
                            variant="secondary"
                            text={t.reload}
                            onPress={reload}
                        />
                    </Stack>
                    {!isDefaultsOnlyBoot && (
                        <Button
                            icon={getAssetIdByName('ShieldIcon')}
                            variant="secondary"
                            text={t.enterRecoveryMode}
                            onPress={enterRecoveryMode}
                        />
                    )}
                    <Stack direction="horizontal" spacing={16}>
                        <Button
                            style={styles.flex}
                            variant="tertiary"
                            text={showsDetails ? t.hideDetails : t.details}
                            onPress={() => setShowsDetails(shown => !shown)}
                        />
                        <Button
                            icon={getAssetIdByName('CopyIcon')}
                            style={styles.flex}
                            variant="tertiary"
                            text={t.copyReport}
                            onPress={copyReport}
                        />
                    </Stack>
                </Stack>

                {showsDetails && (
                    <>
                        <FramesCard label={t.stack} frames={analysis.stack} />
                        <FramesCard
                            label={t.components}
                            frames={analysis.components}
                        />
                    </>
                )}
            </ScrollView>
        </ReactNativeSafeAreaContext.SafeAreaView>
    )
}

/** Tells that first aid turned a plugin off and the page broke again. */
function AidNote({
    aid,
    disabled,
    onTurnOn,
}: {
    aid: Aid
    disabled: boolean
    onTurnOn: () => void
}) {
    return (
        <>
            <Text variant="text-md/medium" color="text-feedback-warning">
                {t.turnedOffStillBroken(aid.name)}
            </Text>
            <Button
                size="md"
                variant="secondary"
                text={t.turnOnAgain(aid.name)}
                disabled={disabled}
                onPress={onTurnOn}
            />
        </>
    )
}

/** Tells which plugin is the likely cause, with a way to turn it off. */
function SuspectNote({
    suspect,
    plugin,
    disabled,
    canTurnOff,
    onTurnOff,
}: {
    suspect: Suspect
    plugin: AnyPlugin | undefined
    disabled: boolean
    canTurnOff: boolean
    onTurnOff: () => void
}) {
    const stoppable = canTurnOff
        ? findStoppablePlugin(suspect.plugin)
        : undefined

    let state: string | undefined
    if (!plugin) state = t.pluginNotInstalled
    else if (isPluginInternal(getInternalPluginMeta(plugin)))
        state = t.pluginOfDuskcord
    else if (!isPluginEnabledInActiveSlot(plugin)) state = t.pluginIsOff

    return (
        <>
            <Text variant="text-lg/semibold">
                {plugin ? labelOf(plugin) : suspect.plugin}
            </Text>
            <Text variant="text-md/medium">
                {ReasonTexts[suspect.reason]()}
            </Text>
            {state && (
                <Text variant="text-sm/medium" color="text-muted">
                    {state}
                </Text>
            )}
            {stoppable && (
                <Button
                    size="md"
                    variant="destructive"
                    icon={getAssetIdByName('PuzzlePieceIcon')}
                    text={t.turnOffAndRetry(stoppable.manifest.name)}
                    disabled={disabled}
                    onPress={onTurnOff}
                />
            )}
        </>
    )
}

function FramesCard({ label, frames }: { label: string; frames: Frame[] }) {
    if (!frames.length) return null

    return (
        <Card style={additionalStyles.card}>
            <Text variant="heading-md/semibold">{label}</Text>
            <Text
                selectable
                variant="text-xs/medium"
                color="text-muted"
                style={additionalStyles.mono}
            >
                {frameLines(frames)}
            </Text>
        </Card>
    )
}

/**
 * Shows if the page above breaks too. Uses nothing of Discord, so it draws whatever is broken.
 */
function PlainScreen({ error, reload }: ErrorBoundaryScreenProps) {
    return (
        <View style={additionalStyles.plain}>
            <PlainText style={additionalStyles.plainText}>
                {t.pageBroke}
            </PlainText>
            <PlainText selectable style={additionalStyles.plainText}>
                {String(error)}
            </PlainText>
            <Pressable style={additionalStyles.plainButton} onPress={reload}>
                <PlainText style={additionalStyles.plainText}>
                    {t.reload}
                </PlainText>
            </Pressable>
            <Pressable
                style={additionalStyles.plainButton}
                onPress={() => {
                    requestNextBootDefaultsOnly()
                    reloadApp()
                }}
            >
                <PlainText style={additionalStyles.plainText}>
                    {t.enterRecoveryMode}
                </PlainText>
            </Pressable>
        </View>
    )
}
