import Hint from '@duskcord/components/Hint'
import Page from '@duskcord/components/Page'
import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { Design } from '@duskcord/discord/design'
import { reloadApp } from '@duskcord/modules/native/app'
import { useLanguage } from '@duskcord/utils/intl/react'
import { useEffect, useMemo, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useStore } from 'zustand/react'
import { openSettingsPage } from '~/navigation'
import { useSecondsLeft } from '~/styles/countdown'
import { stylesStore } from '~/styles/store'
import { BuiltInThemes } from '~/themes/builtin'
import {
    catalogStore,
    getThemeUpdates,
    loadThemeCatalog,
} from '~/themes/catalog'
import { translateTheme } from '~/themes/messages'
import {
    areThemesShown,
    chooseTheme,
    getUnkeptChange,
    isBuiltInTheme,
    themesStore,
} from '~/themes/store'
import {
    addFromClipboard,
    addFromFile,
    copyTheme,
    removeAddedTheme,
    run,
    updateAllThemes,
    updateTheme,
} from '~/themes/ui/actions'
import { keep, undo } from '~/themes/ui/keep'
import { t } from '~/themes/ui/messages'
import { ThemePreview, usePreviewColors } from '~/themes/ui/ThemePreview'
import { RouteNames, Setting } from '../constants'
import type { ThemeUpdate } from '~/themes/catalog'
import type { ThemeSource, ThemesState } from '~/themes/store'
import type { Theme } from '~/themes/types'

const {
    Button,
    Card,
    Stack,
    TableRadioGroup,
    TableRadioRow,
    TableRow,
    TableRowGroup,
    Text,
} = Design

/** Stands for no theme, as a theme can't have an empty ID. */
const NoTheme = ''

export default function DuskcordThemesSettingScreen() {
    useLanguage()
    const state = useStore(themesStore)
    const catalog = useStore(catalogStore)
    const { active, installed } = state

    useEffect(() => {
        // What the loader already has, for updates. The store asks the servers.
        loadThemeCatalog()
    }, [])

    const updates = useMemo(
        () => getThemeUpdates(state, catalog),
        [state, catalog],
    )
    const updateOf = (id: string) =>
        updates.find(update => update.installed.id === id)

    const choose = (id: string) => {
        const theme = [...BuiltInThemes, ...installed].find(
            other => other.id === id,
        )
        run(() => chooseTheme(theme ?? null))
    }

    const renderRow = (theme: Theme) => (
        <TableRadioRow
            key={theme.id}
            icon={<ThemeSwatch theme={theme} />}
            label={theme.name}
            subLabel={describeRow(theme, state, updateOf(theme.id))}
            value={theme.id}
        />
    )

    return (
        <Page spacing={0}>
            <ScrollView style={styles.flex}>
                <Stack spacing={16} style={styles.content}>
                    {!areThemesShown() && <Hint>{t.themesInRecovery}</Hint>}
                    {state.revertAt !== null && <KeepQuestion state={state} />}
                    <ActiveTheme theme={active} state={state} />
                    <TableRowGroup hasIcons>
                        <TableRow
                            arrow
                            icon={<TableRowAssetIcon name="CompassIcon" />}
                            label={t.browse}
                            subLabel={
                                updates.length
                                    ? t.updatesCount(updates.length)
                                    : t.browseDescription
                            }
                            onPress={() =>
                                openSettingsPage(
                                    RouteNames[Setting.DuskcordThemeStore],
                                )
                            }
                        />
                    </TableRowGroup>
                    {updates.length > 0 && <Updates updates={updates} />}
                    <TableRadioGroup
                        hasIcons
                        title={t.builtIn}
                        value={active?.id ?? NoTheme}
                        onChange={choose}
                    >
                        <TableRadioRow
                            icon={<TableRowAssetIcon name="Discord" />}
                            label={t.discord}
                            subLabel={t.discordColorsDescription}
                            value={NoTheme}
                        />
                        {BuiltInThemes.map(renderRow)}
                    </TableRadioGroup>
                    {installed.length > 0 ? (
                        <TableRadioGroup
                            hasIcons
                            title={t.addedByYou}
                            value={active?.id ?? NoTheme}
                            onChange={choose}
                        >
                            {installed.map(renderRow)}
                        </TableRadioGroup>
                    ) : (
                        <TableRowGroup title={t.addedByYou}>
                            <TableRow label={t.noAdded} />
                        </TableRowGroup>
                    )}
                    <TableRowGroup hasIcons title={t.add}>
                        <TableRow
                            icon={
                                <TableRowAssetIcon name="ClipboardListIcon" />
                            }
                            label={t.addFromClipboard}
                            subLabel={t.addFromClipboardDescription}
                            onPress={() => run(addFromClipboard)}
                        />
                        <TableRow
                            icon={<TableRowAssetIcon name="FileIcon" />}
                            label={t.addFromFile}
                            subLabel={t.addFromFileDescription}
                            onPress={() => run(addFromFile)}
                        />
                    </TableRowGroup>
                    <TableRowGroup hasIcons title={t.otherActions}>
                        <TableRow
                            icon={<TableRowAssetIcon name="RetryIcon" />}
                            label={t.reloadApp}
                            subLabel={t.reloadAppDescription}
                            onPress={() => reloadApp()}
                        />
                    </TableRowGroup>
                </Stack>
            </ScrollView>
        </Page>
    )
}

/** Where an added theme came from, or who made a theme of Duskcord, and its update. */
function describeRow(
    theme: Theme,
    { sources }: ThemesState,
    update: ThemeUpdate | undefined,
) {
    if (update) return t.updateBadge(update.offer.theme.version)
    if (isBuiltInTheme(theme))
        return theme.description && translateTheme(theme.description)

    return describeSource(sources[theme.id], theme)
}

function describeSource(source: ThemeSource | undefined, theme: Theme) {
    switch (source?.kind) {
        case 'repository': {
            const offer = catalogStore
                .getState()
                .offers.find(other => other.repoUrl === source.url)
            return t.fromRepository(
                offer?.repoName ?? source.url.replace(/^https?:\/\//, ''),
            )
        }
        case 'clipboard':
            return t.fromClipboard
        case 'file':
            return t.fromFile
        case 'chat':
            return t.fromChat
        default:
            return theme.author && t.themeBy(theme.author)
    }
}

/**
 * The question of the card at the bottom, here too. Where the app can't draw that card, this is the only place to
 * keep a theme.
 */
function KeepQuestion({ state }: { state: ThemesState }) {
    const seconds = useSecondsLeft(state.revertAt)
    const change = getUnkeptChange(state)
    if (!change) return null

    const name = state.active?.name ?? t.discord
    const [title, body] =
        change === 'settings'
            ? [t.keepSettings(name), t.keepSettingsBody(seconds)]
            : change === 'version'
              ? [t.keepVersion(name), t.keepVersionBody(seconds)]
              : [t.keepTheme(name), t.keepThemeBody(seconds)]

    return (
        <Card style={styles.card}>
            <Stack spacing={12}>
                <Stack spacing={4}>
                    <Text variant="heading-md/semibold" color="text-strong">
                        {title}
                    </Text>
                    <Text variant="text-sm/medium" color="text-muted">
                        {body}
                    </Text>
                </Stack>
                <Stack direction="horizontal" spacing={8}>
                    <View style={styles.flex}>
                        <Button
                            text={`${t.keep} (${seconds})`}
                            variant="primary"
                            onPress={keep}
                        />
                    </View>
                    <Button text={t.undo} variant="secondary" onPress={undo} />
                </Stack>
            </Stack>
        </Card>
    )
}

/** The theme that is on, with what can be done with it. */
function ActiveTheme({
    theme,
    state,
}: {
    theme: Theme | null
    state: ThemesState
}) {
    const isStylesOn = useStore(stylesStore, ({ enabled }) => enabled)

    if (!theme)
        return (
            <Card style={styles.card}>
                <Stack spacing={4}>
                    <Text variant="heading-lg/semibold" color="text-strong">
                        {t.discordColors}
                    </Text>
                    <Text variant="text-sm/medium" color="text-muted">
                        {t.discordColorsDescription}
                    </Text>
                </Stack>
            </Card>
        )

    const isAdded = state.installed.some(other => other.id === theme.id)
    const byline = [
        theme.author && t.themeBy(theme.author),
        t.version(theme.version),
        isAdded && describeSource(state.sources[theme.id], theme),
    ]
        .filter(Boolean)
        .join(' · ')

    return (
        <Card style={styles.card}>
            <Stack spacing={12}>
                <ThemePreview theme={theme} height={150} />
                <Stack spacing={4}>
                    <Text variant="heading-lg/semibold" color="text-strong">
                        {theme.name}
                    </Text>
                    <Text variant="text-sm/medium" color="text-muted">
                        {byline}
                    </Text>
                    {theme.description ? (
                        <Text variant="text-md/medium">
                            {translateTheme(theme.description)}
                        </Text>
                    ) : null}
                    {theme.styles ? (
                        <Text
                            variant="text-sm/medium"
                            color={
                                isStylesOn
                                    ? 'text-muted'
                                    : 'text-feedback-warning'
                            }
                        >
                            {isStylesOn ? t.hasStyles : t.stylesOff}
                        </Text>
                    ) : null}
                </Stack>
                <Stack direction="horizontal" spacing={8}>
                    {theme.settings?.length ? (
                        <View style={styles.flex}>
                            <Button
                                text={t.settings}
                                variant="primary"
                                onPress={() =>
                                    openSettingsPage(
                                        RouteNames[
                                            Setting.DuskcordThemeSettings
                                        ],
                                        { id: theme.id },
                                    )
                                }
                            />
                        </View>
                    ) : null}
                    <Button
                        text={t.copy}
                        variant="secondary"
                        onPress={() => copyTheme(theme)}
                    />
                    {isAdded && (
                        <Button
                            text={t.remove}
                            variant="destructive"
                            onPress={() => run(() => removeAddedTheme(theme))}
                        />
                    )}
                </Stack>
            </Stack>
        </Card>
    )
}

function Updates({ updates }: { updates: ThemeUpdate[] }) {
    const [busy, setBusy] = useState<string | null>(null)

    const update = async (id: string, action: () => Promise<unknown>) => {
        setBusy(id)
        await run(action)
        setBusy(null)
    }

    return (
        <TableRowGroup hasIcons title={t.updates}>
            {updates.map(item => (
                <TableRow
                    key={item.installed.id}
                    icon={<ThemeSwatch theme={item.offer.theme} />}
                    label={item.installed.name}
                    subLabel={t.updateFrom(
                        item.installed.version,
                        item.offer.theme.version,
                    )}
                    trailing={
                        <Button
                            size="sm"
                            text={t.update}
                            variant="primary"
                            loading={busy === item.installed.id}
                            disabled={busy !== null}
                            onPress={() =>
                                update(item.installed.id, () =>
                                    updateTheme(item),
                                )
                            }
                        />
                    }
                />
            ))}
            {updates.length > 1 && (
                <TableRow
                    icon={<TableRowAssetIcon name="DownloadIcon" />}
                    label={t.updateAll}
                    disabled={busy !== null}
                    onPress={() => update('', () => updateAllThemes(updates))}
                />
            )}
        </TableRowGroup>
    )
}

/** The background with a dot in the accent color. */
function ThemeSwatch({ theme }: { theme: Theme }) {
    const colors = usePreviewColors(theme)

    return (
        <View
            style={[
                styles.swatch,
                {
                    backgroundColor: colors.BACKGROUND_BASE_LOWER,
                    borderColor: colors.BACKGROUND_SURFACE_HIGH,
                },
            ]}
        >
            <View
                style={[
                    styles.accent,
                    {
                        backgroundColor:
                            colors.CONTROL_PRIMARY_BACKGROUND_DEFAULT,
                    },
                ]}
            />
        </View>
    )
}

const styles = StyleSheet.create({
    flex: {
        flex: 1,
    },
    content: {
        paddingBottom: 32,
    },
    card: {
        padding: 12,
    },
    swatch: {
        width: 32,
        height: 32,
        borderRadius: 16,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    accent: {
        width: 14,
        height: 14,
        borderRadius: 7,
    },
})
