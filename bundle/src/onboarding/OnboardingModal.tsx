import { getAssetIdByName } from '@duskcord/assets'
import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { ToastActionCreators } from '@duskcord/discord/actions'
import { Tokens } from '@duskcord/discord/common/tokens'
import { Design } from '@duskcord/discord/design'
import { ReactNativeSafeAreaContext } from '@duskcord/externals/react-native-safe-area-context'
import { reloadApp } from '@duskcord/modules/native/app'
import {
    disablePluginInActiveSlot,
    enablePluginInActiveSlot,
    isPluginEnabledInActiveSlot,
    pList,
    runPluginLate,
} from '@duskcord/plugins/_'
import { usePluginEnabledById } from '@duskcord/plugins/_/react'
import { lookupGeneratedIconComponent } from '@duskcord/utils/discord'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
    Animated,
    Image,
    Linking,
    Pressable,
    ScrollView,
    View,
} from 'react-native'
import { useStore } from 'zustand/react'
import { createStore } from 'zustand/vanilla'
import { translatePlugin } from '~/plugins/messages'
import {
    getNetworkReport,
    setNetworkEngineEnabled,
} from '~/plugins/start/settings/network'
import { BuiltInThemes } from '~/themes/builtin'
import { chooseTheme, previewTheme, themesStore } from '~/themes/store'
import DuskcordLogo from '~assets/DuskcordLogo'
import { t } from './messages'
import { closeOnboarding, getModalParts } from './modal'
import { RecommendedPlugins } from './steps'
import { saveOnboardingResult } from './storage'
import type { AnyPlugin } from '@duskcord/plugins/_'
import type { ReactNode } from 'react'
import type { StoreApi } from 'zustand/vanilla'
import type { NetworkReport } from '~/plugins/start/settings/network'
import type { Theme } from '~/themes/types'
import type { OnboardingProps } from './modal'
import type { StepId } from './steps'

interface FlowState {
    index: number
    /** The active theme when the guide opened. */
    initialThemeId: string | null
    network: NetworkReport | null
    plugins: AnyPlugin[]
}

type Flow = StoreApi<FlowState>

const ScreenName = 'DUSKCORD_ONBOARDING'

/** The same colors as the swatches on the Themes page, plus text. */
const PreviewColors = [
    'BACKGROUND_BASE_LOWER',
    'BACKGROUND_SURFACE_HIGHEST',
    'CONTROL_PRIMARY_BACKGROUND_DEFAULT',
    'TEXT_DEFAULT',
    'TEXT_MUTED',
]

/** Duskcord's colors, the same as on its settings card: the lavender and the peach of the mark. */
const BrandGradient = 'linear-gradient(135deg, #c9bfe6, #f3c3ac)'
/** A deeper lavender than the mark's, so that it also shows on a light theme. */
const BrandColor = '#a594dd'
/** The dark blue behind the mark, for what is drawn on the gradient. */
const BrandInk = '#2b283a'

const CardRipple = { borderless: false }

const settingsPath = (page?: string) =>
    [t.settings, 'Duskcord', page].filter(Boolean).join(' > ')

export default function OnboardingModal({ steps, network }: OnboardingProps) {
    const { Modal } = getModalParts()
    const [flow] = useState(() =>
        createStore<FlowState>(() => ({
            index: 0,
            initialThemeId: themesStore.getState().active?.id ?? null,
            network,
            plugins: RecommendedPlugins.map(id => pList.get(id)).filter(
                (plugin): plugin is AnyPlugin => plugin !== undefined,
            ),
        })),
    )

    // Discord makes the page new if this changes, so it stays the same
    const screens = useMemo(
        () => ({
            [ScreenName]: {
                title: t.title,
                headerRight: () => <SkipButton flow={flow} steps={steps} />,
                render: () => <StepPager flow={flow} steps={steps} />,
            },
        }),
        [flow, steps],
    )

    if (!Modal) return null
    return <Modal initialRouteName={ScreenName} screens={screens} />
}

function leave(result: 'finished' | 'skipped') {
    closeOnboarding()
    saveOnboardingResult(result).catch(e =>
        console.error('Failed to save the setup guide result', e),
    )
}

function skip() {
    leave('skipped')
    ToastActionCreators.open('DUSKCORD_ONBOARDING_SKIPPED', {
        text: t.openAgain(settingsPath()),
        icon: lookupGeneratedIconComponent('CircleInformationIcon'),
    })
}

function showError(e: unknown) {
    ToastActionCreators.open('DUSKCORD_ONBOARDING_ERROR', {
        text: e instanceof Error ? e.message : String(e),
        icon: lookupGeneratedIconComponent('CircleErrorIcon'),
    })
}

function SkipButton({ flow, steps }: { flow: Flow; steps: StepId[] }) {
    const index = useStore(flow, state => state.index)
    const Skip = useMemo(
        () => getModalParts().getHeaderTextButton!(t.skip, skip),
        [],
    )

    // The first step has its own button, and the last one has nothing to skip
    const step = steps[index]
    return step === 'welcome' || step === 'done' ? null : <Skip />
}

function StepPager({ flow, steps }: { flow: Flow; steps: StepId[] }) {
    const { Button, Stack } = Design
    const styles = useStyles()
    const index = useStore(flow, state => state.index)
    const { bottom } = ReactNativeSafeAreaContext.useSafeAreaInsets()
    const scroll = useRef<ScrollView>(null)
    const appear = useAppear(index)

    // biome-ignore lint/correctness/useExhaustiveDependencies: Runs for each new step
    useEffect(() => {
        scroll.current?.scrollTo({ y: 0, animated: false })
    }, [index])

    const step = steps[index]!
    const go = (next: number) => flow.setState({ index: next })

    return (
        <View style={styles.screen}>
            <ScrollView
                ref={scroll}
                style={styles.flex}
                contentContainerStyle={styles.content}
            >
                <Progress index={index} total={steps.length} />
                <Animated.View style={appear}>
                    <StepContent step={step} steps={steps} flow={flow} />
                </Animated.View>
            </ScrollView>
            <View style={[styles.footer, { paddingBottom: bottom + 16 }]}>
                {/* In rows, so `grow` makes the buttons as wide as they can be */}
                {step === 'welcome' ? (
                    <Stack spacing={8}>
                        <View style={styles.row}>
                            <Button
                                grow
                                size="lg"
                                variant="primary"
                                text={t.getStarted}
                                onPress={() => go(index + 1)}
                            />
                        </View>
                        <View style={styles.row}>
                            <Button
                                grow
                                size="lg"
                                variant="secondary"
                                text={t.skipSetup}
                                onPress={skip}
                            />
                        </View>
                    </Stack>
                ) : (
                    <View style={styles.row}>
                        <Button
                            size="lg"
                            variant="secondary"
                            text={t.back}
                            onPress={() => go(index - 1)}
                        />
                        <Button
                            grow
                            size="lg"
                            variant="primary"
                            text={step === 'done' ? t.done : t.continue}
                            onPress={() =>
                                step === 'done'
                                    ? leave('finished')
                                    : go(index + 1)
                            }
                        />
                    </View>
                )}
            </View>
        </View>
    )
}

function StepContent({
    step,
    steps,
    flow,
}: {
    step: StepId
    steps: StepId[]
    flow: Flow
}) {
    switch (step) {
        case 'welcome':
            return <WelcomeStep steps={steps} />
        case 'theme':
            return <ThemeStep />
        case 'plugins':
            return <PluginsStep flow={flow} />
        case 'network':
            return <NetworkStep flow={flow} />
        case 'done':
            return <DoneStep steps={steps} flow={flow} />
    }
}

/** Fades the step in and moves it up a bit, each time the step changes. */
function useAppear(key: number) {
    const [value] = useState(() => new Animated.Value(0))

    // biome-ignore lint/correctness/useExhaustiveDependencies: Runs for each new step
    useEffect(() => {
        value.setValue(0)
        Animated.timing(value, {
            toValue: 1,
            duration: 220,
            useNativeDriver: true,
        }).start()
    }, [key, value])

    return {
        opacity: value,
        transform: [
            {
                translateY: value.interpolate({
                    inputRange: [0, 1],
                    outputRange: [12, 0],
                }),
            },
        ],
    }
}

function Progress({ index, total }: { index: number; total: number }) {
    const { Text } = Design
    const styles = useStyles()

    return (
        <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={t.step(index + 1, total)}
            accessibilityValue={{ min: 1, max: total, now: index + 1 }}
            style={styles.progress}
        >
            <View style={styles.segments}>
                {Array.from({ length: total }, (_, i) => (
                    <View
                        // biome-ignore lint/suspicious/noArrayIndexKey: The segments never move
                        key={i}
                        style={[
                            styles.segment,
                            i <= index && styles.segmentDone,
                        ]}
                    />
                ))}
            </View>
            <Text variant="text-xs/semibold" color="text-muted">
                {t.step(index + 1, total)}
            </Text>
        </View>
    )
}

function Hero({
    icon,
    title,
    description,
}: {
    icon: string
    title: string
    description: string
}) {
    const { Stack, Text } = Design
    const styles = useStyles()

    return (
        <Stack spacing={12} align="center" style={styles.hero}>
            <View style={styles.heroIcon}>
                <Image
                    source={getAssetIdByName(icon, 'png')!}
                    style={styles.heroImage}
                />
            </View>
            <Text
                variant="heading-xl/bold"
                color="text-strong"
                style={styles.center}
            >
                {title}
            </Text>
            <Text
                variant="text-md/medium"
                color="text-muted"
                style={styles.center}
            >
                {description}
            </Text>
        </Stack>
    )
}

function Note({ icon, children }: { icon: string; children: ReactNode }) {
    const { Text } = Design
    const styles = useStyles()

    return (
        <View style={styles.note}>
            <Image
                source={getAssetIdByName(icon, 'png')!}
                style={styles.noteIcon}
            />
            <Text
                variant="text-sm/medium"
                color="text-muted"
                style={styles.flex}
            >
                {children}
            </Text>
        </View>
    )
}

/** Texts are functions, as they are read when they are shown. */
const Features: Record<
    Exclude<StepId, 'welcome' | 'done'>,
    { icon: string; label: () => string; subLabel: () => string }
> = {
    theme: {
        icon: 'PaintPaletteIcon',
        label: () => t.themes,
        subLabel: () => t.themesDescription,
    },
    plugins: {
        icon: 'PuzzlePieceIcon',
        label: () => t.plugins,
        subLabel: () => t.pluginsDescription,
    },
    network: {
        icon: 'GlobeEarthIcon',
        label: () => t.networkHelp,
        subLabel: () => t.networkHelpDescription,
    },
}

function WelcomeStep({ steps }: { steps: StepId[] }) {
    const { Stack, Text, TableRow, TableRowGroup } = Design
    const styles = useStyles()
    const features = steps.filter(
        (step): step is keyof typeof Features => step in Features,
    )

    return (
        <Stack spacing={24}>
            <Stack spacing={12} align="center" style={styles.hero}>
                <View style={styles.logoRing}>
                    <Image source={DuskcordLogo} style={styles.logo} />
                </View>
                <Text
                    variant="heading-xxl/bold"
                    color="text-strong"
                    style={styles.center}
                >
                    {t.welcome}
                </Text>
                <Text
                    variant="text-md/medium"
                    color="text-muted"
                    style={styles.center}
                >
                    {t.welcomeDescription(settingsPath())}
                </Text>
            </Stack>
            {features.length > 0 && (
                <TableRowGroup hasIcons title={t.whatYouCanSetUp}>
                    {features.map(step => (
                        <TableRow
                            key={step}
                            icon={
                                <TableRowAssetIcon name={Features[step].icon} />
                            }
                            label={Features[step].label()}
                            subLabel={Features[step].subLabel()}
                        />
                    ))}
                </TableRowGroup>
            )}
        </Stack>
    )
}

function ThemeStep() {
    const { Stack } = Design
    const styles = useStyles()
    const { active, installed } = useStore(themesStore)
    const themes = [...BuiltInThemes, ...installed]

    const choose = (theme: Theme | null) => {
        if ((theme?.id ?? null) === (active?.id ?? null)) return
        chooseTheme(theme).catch(showError)
    }

    return (
        <Stack spacing={24}>
            <Hero
                icon="PaintPaletteIcon"
                title={t.pickTheme}
                description={t.pickThemeDescription}
            />
            <View style={styles.grid}>
                <ThemeCard
                    theme={null}
                    selected={!active}
                    onPress={() => choose(null)}
                />
                {themes.map(theme => (
                    <ThemeCard
                        key={theme.id}
                        theme={theme}
                        selected={active?.id === theme.id}
                        onPress={() => choose(theme)}
                    />
                ))}
            </View>
            <Note icon="CircleInformationIcon">{t.themeNote}</Note>
        </Stack>
    )
}

/** A small chat in the colors of a theme. `null` stands for Discord's own colors. */
function ThemeCard({
    theme,
    selected,
    onPress,
}: {
    theme: Theme | null
    selected: boolean
    onPress: () => void
}) {
    const { Text } = Design
    const styles = useStyles()
    const name = theme?.name ?? 'Discord'
    const [background, surface, accent, text, muted] = useMemo(
        () => (theme ? previewTheme(theme, PreviewColors) : []),
        [theme],
    )

    return (
        <Pressable
            accessibilityRole="radio"
            accessibilityLabel={name}
            accessibilityState={{ checked: selected }}
            android_ripple={CardRipple}
            onPress={onPress}
            style={({ pressed }) => [
                styles.themeCard,
                selected && styles.themeCardSelected,
                pressed && styles.pressed,
            ]}
        >
            {theme ? (
                <View
                    style={[
                        styles.themePreview,
                        background ? { backgroundColor: background } : null,
                    ]}
                >
                    <View style={styles.message}>
                        <View
                            style={[
                                styles.avatar,
                                accent ? { backgroundColor: accent } : null,
                            ]}
                        />
                        <View style={styles.flex}>
                            <View
                                style={[
                                    styles.line,
                                    styles.lineShort,
                                    text ? { backgroundColor: text } : null,
                                ]}
                            />
                            <View
                                style={[
                                    styles.line,
                                    muted ? { backgroundColor: muted } : null,
                                ]}
                            />
                        </View>
                    </View>
                    <View
                        style={[
                            styles.input,
                            surface ? { backgroundColor: surface } : null,
                        ]}
                    />
                </View>
            ) : (
                <View style={[styles.themePreview, styles.discordPreview]}>
                    <Image
                        source={getAssetIdByName('Discord', 'png')!}
                        style={styles.discordLogo}
                    />
                </View>
            )}
            <View style={styles.themeLabel}>
                <Text
                    variant="text-sm/semibold"
                    color="text-strong"
                    lineClamp={1}
                    style={styles.flex}
                >
                    {name}
                </Text>
                {selected && (
                    <Image
                        source={getAssetIdByName('CircleCheckIcon', 'png')!}
                        style={styles.themeCheck}
                    />
                )}
            </View>
        </Pressable>
    )
}

function PluginsStep({ flow }: { flow: Flow }) {
    const { Stack, TableRowGroup } = Design
    const plugins = useStore(flow, state => state.plugins)

    return (
        <Stack spacing={24}>
            <Hero
                icon="PuzzlePieceIcon"
                title={t.turnOnExtras}
                description={t.turnOnExtrasDescription}
            />
            <TableRowGroup hasIcons>
                {plugins.map(plugin => (
                    <PluginRow key={plugin.manifest.id} plugin={plugin} />
                ))}
            </TableRowGroup>
            <Note icon="CompassIcon">
                {t.findPlugins(settingsPath(t.pluginsPage))}
            </Note>
        </Stack>
    )
}

const getPluginIcon = (plugin: AnyPlugin) =>
    plugin.manifest.icon && !plugin.manifest.icon.startsWith('data:')
        ? plugin.manifest.icon
        : 'PuzzlePieceIcon'

function PluginRow({ plugin }: { plugin: AnyPlugin }) {
    const { TableSwitchRow } = Design
    const enabled = usePluginEnabledById(plugin.manifest.id)
    const [busy, setBusy] = useState(false)

    const toggle = async (value: boolean) => {
        if (busy || isPluginEnabledInActiveSlot(plugin) === value) return

        setBusy(true)
        try {
            if (value) {
                await enablePluginInActiveSlot(plugin, true)
                await runPluginLate(plugin)
            } else await disablePluginInActiveSlot(plugin)
        } catch (e) {
            showError(e)
        } finally {
            setBusy(false)
        }
    }

    return (
        <TableSwitchRow
            icon={<TableRowAssetIcon name={getPluginIcon(plugin)} />}
            label={translatePlugin(plugin.manifest.name)}
            subLabel={translatePlugin(plugin.manifest.description)}
            disabled={busy}
            value={enabled}
            onValueChange={toggle}
        />
    )
}

function NetworkStep({ flow }: { flow: Flow }) {
    const { Stack, TableRow, TableRowGroup, TableSwitchRow } = Design
    const report = useStore(flow, state => state.network)
    const [pending, setPending] = useState<boolean | null>(null)

    const toggle = async (value: boolean) => {
        if (pending !== null) return

        setPending(value)
        try {
            await setNetworkEngineEnabled(value)
            const next = await getNetworkReport()
            if (next) flow.setState({ network: next })
        } catch (e) {
            showError(e)
        } finally {
            setPending(null)
        }
    }

    return (
        <Stack spacing={24}>
            <Hero
                icon="GlobeEarthIcon"
                title={t.connectWhereBlocked}
                description={t.connectWhereBlockedDescription}
            />
            <TableRowGroup hasIcons title={t.goodToKnow}>
                <TableRow
                    icon={<TableRowAssetIcon name="ShieldIcon" />}
                    label={t.onlyInsideDiscord}
                    subLabel={t.onlyInsideDiscordDescription}
                />
                <TableRow
                    icon={<TableRowAssetIcon name="LockIcon" />}
                    label={t.staysEncrypted}
                    subLabel={t.staysEncryptedDescription}
                />
                <TableRow
                    icon={<TableRowAssetIcon name="ServerIcon" />}
                    label={t.serverNames}
                    subLabel={t.serverNamesDescription}
                />
            </TableRowGroup>
            <TableRowGroup>
                <TableSwitchRow
                    label={t.connectOnBlocked}
                    subLabel={t.connectOnBlockedDescription}
                    disabled={pending !== null}
                    value={pending ?? report?.consent === 'granted'}
                    onValueChange={toggle}
                />
            </TableRowGroup>
            <Note icon="CircleInformationIcon">
                {t.networkNote(settingsPath(t.networkPage))}
            </Note>
        </Stack>
    )
}

function DoneStep({ steps, flow }: { steps: StepId[]; flow: Flow }) {
    const { Stack, TableRow, TableRowGroup, Text } = Design
    const { active } = useStore(themesStore)
    const { initialThemeId, network, plugins } = useStore(flow)
    // The plugins step is gone by now, so nothing changes them while this shows
    const pluginsOn = plugins.filter(isPluginEnabledInActiveSlot).length
    const themeChanged = (active?.id ?? null) !== initialThemeId

    const trailing = (text: string) => (
        <Text variant="text-md/medium" color="text-muted">
            {text}
        </Text>
    )

    return (
        <Stack spacing={24}>
            <Hero
                icon="CheckmarkLargeIcon"
                title={t.allSet}
                description={t.allSetDescription(settingsPath())}
            />
            <TableRowGroup hasIcons title={t.yourSetup}>
                {steps.includes('theme') && (
                    <TableRow
                        icon={<TableRowAssetIcon name="PaintPaletteIcon" />}
                        label={t.theme}
                        trailing={trailing(active?.name ?? 'Discord')}
                    />
                )}
                {steps.includes('plugins') && (
                    <TableRow
                        icon={<TableRowAssetIcon name="PuzzlePieceIcon" />}
                        label={t.plugins}
                        trailing={trailing(
                            pluginsOn ? t.turnedOn(pluginsOn) : t.none,
                        )}
                    />
                )}
                {steps.includes('network') && (
                    <TableRow
                        icon={<TableRowAssetIcon name="GlobeEarthIcon" />}
                        label={t.networkHelp}
                        trailing={trailing(
                            network?.consent === 'granted' ? t.on : t.off,
                        )}
                    />
                )}
            </TableRowGroup>
            {themeChanged && (
                <TableRowGroup hasIcons>
                    <TableRow
                        arrow
                        icon={<TableRowAssetIcon name="RetryIcon" />}
                        label={t.restartNow}
                        subLabel={t.restartNowDescription}
                        onPress={restart}
                    />
                </TableRowGroup>
            )}
            <SupportCard />
        </Stack>
    )
}

function restart() {
    closeOnboarding()
    saveOnboardingResult('finished')
        .catch(e => console.error('Failed to save the setup guide result', e))
        .finally(() => reloadApp())
}

function SupportCard() {
    const { Button, Card, Stack, Text } = Design
    const styles = useStyles()

    return (
        <Card style={styles.supportCard}>
            <View style={styles.supportGlow} />
            <Stack spacing={12} style={styles.supportBody}>
                <Stack spacing={12} direction="horizontal" align="center">
                    <Image source={DuskcordLogo} style={styles.supportLogo} />
                    <Stack spacing={2} style={styles.flex}>
                        <Text variant="text-md/bold" color="text-strong">
                            {t.server}
                        </Text>
                        <Text variant="text-sm/medium" color="text-muted">
                            {t.serverDescription}
                        </Text>
                    </Stack>
                </Stack>
                <View style={styles.row}>
                    <Button
                        grow
                        size="md"
                        variant="secondary"
                        icon={getAssetIdByName('Discord')}
                        text={t.joinServer}
                        onPress={() => {
                            Linking.openURL(__BUILD_DISCORD_SERVER_URL__).catch(
                                showError,
                            )
                        }}
                    />
                </View>
            </Stack>
        </Card>
    )
}

function makeStyles() {
    const { colors } = Tokens.default

    return Design.createStyles({
        flex: { flex: 1 },
        row: { flexDirection: 'row', gap: 8 },
        center: { textAlign: 'center' },
        screen: { flex: 1 },
        content: {
            paddingHorizontal: 16,
            paddingTop: 8,
            paddingBottom: 32,
        },
        footer: {
            paddingHorizontal: 16,
            paddingTop: 12,
            borderTopWidth: 1,
            borderTopColor: colors.BORDER_SUBTLE,
        },
        progress: {
            gap: 8,
            marginBottom: 24,
        },
        segments: {
            flexDirection: 'row',
            gap: 6,
        },
        segment: {
            flex: 1,
            height: 4,
            borderRadius: 2,
            backgroundColor: colors.BACKGROUND_MOD_NORMAL,
        },
        segmentDone: {
            backgroundColor: BrandColor,
        },
        hero: {
            paddingHorizontal: 8,
        },
        heroIcon: {
            width: 64,
            height: 64,
            borderRadius: 20,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: BrandColor,
            experimental_backgroundImage: BrandGradient,
        },
        heroImage: {
            width: 32,
            height: 32,
            tintColor: BrandInk,
        },
        logoRing: {
            width: 112,
            height: 112,
            borderRadius: 56,
            alignItems: 'center',
            justifyContent: 'center',
            experimental_backgroundImage:
                'radial-gradient(circle, rgba(255, 106, 69, 0.35), rgba(255, 106, 69, 0))',
        },
        logo: {
            width: 88,
            height: 88,
        },
        note: {
            flexDirection: 'row',
            gap: 10,
            padding: 12,
            borderRadius: 12,
            backgroundColor: colors.BACKGROUND_MOD_SUBTLE,
        },
        noteIcon: {
            width: 18,
            height: 18,
            marginTop: 1,
            tintColor: colors.TEXT_MUTED,
        },
        grid: {
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            rowGap: 12,
        },
        themeCard: {
            width: '48.5%',
            padding: 6,
            borderRadius: 16,
            borderWidth: 2,
            borderColor: colors.BORDER_SUBTLE,
            backgroundColor: colors.BACKGROUND_SURFACE_HIGH,
            overflow: 'hidden',
        },
        pressed: {
            opacity: 0.8,
        },
        themeCardSelected: {
            borderColor: BrandColor,
        },
        themePreview: {
            height: 72,
            padding: 10,
            borderRadius: 10,
            justifyContent: 'space-between',
            overflow: 'hidden',
            backgroundColor: colors.BACKGROUND_BASE_LOWER,
        },
        discordPreview: {
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: '#5865f2',
        },
        discordLogo: {
            width: 32,
            height: 32,
            tintColor: '#ffffff',
        },
        message: {
            flexDirection: 'row',
            gap: 6,
        },
        avatar: {
            width: 16,
            height: 16,
            borderRadius: 8,
            backgroundColor: colors.TEXT_MUTED,
        },
        line: {
            height: 5,
            borderRadius: 3,
            marginTop: 2,
            marginBottom: 3,
            backgroundColor: colors.TEXT_MUTED,
        },
        lineShort: {
            width: '55%',
        },
        input: {
            height: 12,
            borderRadius: 6,
            backgroundColor: colors.BACKGROUND_SURFACE_HIGHEST,
        },
        themeLabel: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 4,
            paddingTop: 8,
            paddingBottom: 2,
        },
        themeCheck: {
            width: 16,
            height: 16,
            tintColor: BrandColor,
        },
        supportCard: {
            padding: 0,
            overflow: 'hidden',
        },
        supportGlow: {
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            opacity: 0.5,
            experimental_backgroundImage:
                'linear-gradient(166deg, rgba(201, 191, 230, 0.33), rgba(201, 191, 230, 0)), ' +
                'linear-gradient(45deg, rgba(243, 195, 172, 0), rgba(243, 195, 172, 0.5))',
        },
        supportBody: {
            padding: 16,
        },
        supportLogo: {
            width: 44,
            height: 44,
        },
    })
}

let useCreatedStyles: ReturnType<typeof makeStyles> | undefined

/** Made on first use, as Discord's design is not ready when Duskcord starts. */
const useStyles = () => (useCreatedStyles ??= makeStyles())()
