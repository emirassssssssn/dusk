import Chip from '@duskcord/components/Chip'
import { Design } from '@duskcord/discord/design'
import { closeSheet, openSheet } from '@duskcord/ui'
import { getLanguage } from '@duskcord/utils/intl'
import { useLanguage } from '@duskcord/utils/intl/react'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useStore } from 'zustand/react'
import { openSettingsPage } from '~/navigation'
import { RouteNames, Setting } from '~/plugins/start/settings/constants'
import { formatDay } from '~/updates/format'
import { getThemeStanding } from '../catalog'
import { translateTheme } from '../messages'
import { chooseTheme, installTheme, themesStore } from '../store'
import { copyTheme, run } from './actions'
import { t } from './messages'
import { ThemePreview } from './ThemePreview'
import type { ThemeOffer } from '../catalog'
import type { ThemeSource } from '../store'
import type { Theme } from '../types'

const { ActionSheet, Button, Stack, Text } = Design

export interface ThemeDetailsProps {
    theme: Theme
    /** The repository that offers it. */
    offer?: ThemeOffer
    /** Where it comes from when no repository offers it, such as a message. */
    source?: ThemeSource
}

/** The name of a repository, or its address without what every address has. */
export const repositoryName = (offer: ThemeOffer) =>
    offer.repoName ?? offer.repoUrl.replace(/^https?:\/\//, '')

/** What a theme has besides colors, as one line. */
export function describeExtras(theme: Theme) {
    const parts: string[] = []
    if (theme.settings?.length)
        parts.push(t.settingsCount(theme.settings.length))
    if (theme.styles) parts.push(t.hasStyles)
    return parts.join(' · ')
}

/** What the theme is to the added ones: added, on, a newer version, or another theme with the same ID. */
export const useThemeState = (theme: Theme, source: ThemeSource) =>
    getThemeStanding(theme, source, useStore(themesStore))

/** Turns on, updates, replaces, or adds the theme, as its state asks. */
export function useThemeActions(theme: Theme, source: ThemeSource) {
    const { added, isActive, isNewer, isOther } = useThemeState(theme, source)
    const [isBusy, setBusy] = useState(false)

    const busy = (action: () => Promise<unknown>) => async () => {
        setBusy(true)
        await run(action)
        setBusy(false)
    }

    const use = busy(async () => {
        if (added) await chooseTheme(added)
        else {
            await installTheme(theme, source)
            await chooseTheme(theme)
        }
    })

    const install = busy(() => installTheme(theme, source))
    const primary = isNewer
        ? { text: t.update, onPress: install }
        : isOther
          ? { text: t.replace, onPress: install }
          : isActive
            ? { text: t.inUse, onPress: undefined }
            : { text: t.use, onPress: use }

    return { added, isActive, isNewer, isOther, isBusy, primary, install }
}

/** Opens the sheet of a theme, from the store or from a card in chat. */
export function openThemeDetails(props: ThemeDetailsProps) {
    return openSheet(ThemeDetailsSheet, props, {
        key: `duskcord-theme-${props.theme.id}`,
    })
}

export default function ThemeDetailsSheet({
    theme,
    offer,
    source = offer
        ? { kind: 'repository', url: offer.repoUrl }
        : { kind: 'chat' },
}: ThemeDetailsProps) {
    useLanguage()
    const { added, isActive, isOther, isBusy, primary, install } =
        useThemeActions(theme, source)

    const byline = [
        theme.author && t.themeBy(theme.author),
        t.version(theme.version),
    ]
        .filter(Boolean)
        .join(' · ')
    const origin = offer
        ? [
              t.fromRepository(repositoryName(offer)),
              offer.updated &&
                  t.updatedOn(
                      formatDay(offer.updated.slice(0, 10), getLanguage()),
                  ),
          ]
              .filter(Boolean)
              .join(' · ')
        : undefined
    const extras = describeExtras(theme)

    return (
        <ActionSheet>
            <Stack spacing={16} style={styles.content}>
                <ThemePreview theme={theme} height={176} />
                <Stack spacing={4}>
                    <Text variant="heading-xl/bold" color="text-strong">
                        {theme.name}
                    </Text>
                    <Text variant="text-sm/medium" color="text-muted">
                        {byline}
                    </Text>
                    {origin && (
                        <Text variant="text-sm/medium" color="text-muted">
                            {origin}
                        </Text>
                    )}
                </Stack>
                {theme.description && (
                    <Text variant="text-md/medium">
                        {translateTheme(theme.description)}
                    </Text>
                )}
                {theme.tags?.length ? (
                    <View style={styles.tags}>
                        {theme.tags.map(tag => (
                            <Chip key={tag} label={tag} size="sm" />
                        ))}
                    </View>
                ) : null}
                {extras ? (
                    <Text variant="text-sm/medium" color="text-muted">
                        {extras}
                    </Text>
                ) : null}
                {isOther ? (
                    <Text
                        variant="text-sm/medium"
                        color="text-feedback-warning"
                    >
                        {t.otherWithSameId}
                    </Text>
                ) : null}
                <Stack direction="horizontal" spacing={8}>
                    <View style={styles.grow}>
                        <Button
                            text={primary.text}
                            variant="primary"
                            loading={isBusy}
                            disabled={isBusy || !primary.onPress}
                            onPress={primary.onPress}
                        />
                    </View>
                    {!added && (
                        <Button
                            text={t.install}
                            variant="secondary"
                            disabled={isBusy}
                            onPress={install}
                        />
                    )}
                    {isActive && theme.settings?.length ? (
                        <Button
                            text={t.settings}
                            variant="secondary"
                            onPress={() => {
                                closeSheet(`duskcord-theme-${theme.id}`)
                                openSettingsPage(
                                    RouteNames[Setting.DuskcordThemeSettings],
                                    { id: theme.id },
                                )
                            }}
                        />
                    ) : null}
                    <Button
                        text={t.copy}
                        variant="secondary"
                        onPress={() => copyTheme(theme)}
                    />
                </Stack>
            </Stack>
        </ActionSheet>
    )
}

const styles = StyleSheet.create({
    content: {
        paddingTop: 8,
        paddingBottom: 16,
    },
    tags: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
    },
    grow: {
        flexGrow: 1,
    },
})
