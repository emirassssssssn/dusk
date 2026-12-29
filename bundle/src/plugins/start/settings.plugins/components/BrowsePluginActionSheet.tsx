import { getAssetIdByName } from '@duskcord/assets'
import { ActionSheetActionCreators } from '@duskcord/discord/actions'
import { Tokens } from '@duskcord/discord/common/tokens'
import { Design } from '@duskcord/discord/design'
import { useState } from 'react'
import { Image, ScrollView } from 'react-native'
import { translatePlugin } from '~/plugins/messages'
import { screenshotsOf } from '../browse'
import { t } from '../messages'
import { retargetPluginRef, versionOfChannel } from '../utils/repos'
import { formatRepository } from '../utils/strings'
import { PluginAuthor, PluginInfo, PluginTags } from './PluginCard'
import { IdRow } from './PluginOptionsActionSheet'
import { openPluginRefPickerActionSheet } from './PluginRefPickerActionSheet'
import { openPluginRepositoryPickerActionSheet } from './PluginRepositoryPickerActionSheet'
import { RefPickerRow, RepositoryPickerRow } from './PluginSourceRows'
import type { PluginRef, RepoOffer } from '../utils/repos'
import type { BrowseEntry } from './PluginList'

const { ActionSheet, Button, Stack, TableRowGroup, Text, createStyles } = Design

const DownloadIcon = getAssetIdByName('DownloadIcon', 'png')!

const ScreenshotHeight = 240
/** The shape of a phone's screen, until the size of a picture is known. */
const DefaultRatio = 9 / 19.5

export interface BrowsePluginActionSheetProps {
    entry: BrowseEntry
    onInstall: (repo: string, ref: PluginRef) => void
    sheetKey: string
}

/**
 * Sheet for a plugin that isn't installed yet, opened from the Browse screen.
 * Picks the repository and channel or version to install.
 */
export default function BrowsePluginActionSheet({
    entry,
    onInstall,
    sheetKey,
}: BrowsePluginActionSheetProps) {
    const [offer, setOffer] = useState<RepoOffer>({
        url: entry.repoUrl,
        name: entry.repoName,
        listing: entry.listing,
    })
    const [ref, setRef] = useState<PluginRef>({
        type: 'channel',
        channel: entry.channel,
        compatible: true,
    })

    const { listing } = offer
    const { id, name } = listing
    const version =
        ref.type === 'version'
            ? ref.version
            : (versionOfChannel(listing, ref.channel) ?? '')

    return (
        <ActionSheet>
            <Stack spacing={24} style={{ paddingTop: 8 }}>
                <PluginInfo
                    info={listing}
                    author={
                        <PluginAuthor
                            pluginName={name}
                            author={listing.author}
                            contributors={listing.contributors}
                        />
                    }
                    actions={
                        <Button
                            size="sm"
                            text={t.install}
                            icon={DownloadIcon}
                            onPress={() => {
                                ActionSheetActionCreators.hideActionSheet(
                                    sheetKey,
                                )
                                onInstall(offer.url, ref)
                            }}
                        />
                    }
                    footer={<PluginTags tags={listing.tags} />}
                />
                <Screenshots
                    name={translatePlugin(name)}
                    urls={screenshotsOf(listing)}
                />
                <TableRowGroup hasIcons title={t.source}>
                    <RepositoryPickerRow
                        text={formatRepository(offer.url, offer.name)}
                        onPress={() =>
                            openPluginRepositoryPickerActionSheet({
                                id,
                                name,
                                repo: offer.url,
                                onSelect: picked => {
                                    setOffer(picked)
                                    setRef(r =>
                                        retargetPluginRef(r, picked.listing),
                                    )
                                    return true
                                },
                            })
                        }
                    />
                    <RefPickerRow
                        pluginRef={ref}
                        version={
                            ref.type === 'channel' && ref.compatible
                                ? t.upToVersionInline(version)
                                : `v${version}`
                        }
                        onPress={() =>
                            openPluginRefPickerActionSheet({
                                id,
                                repo: offer.url,
                                pluginRef: ref,
                                onSelect: picked => {
                                    setRef(picked)
                                    return true
                                },
                            })
                        }
                    />
                </TableRowGroup>
                <TableRowGroup hasIcons title={t.advanced}>
                    <IdRow id={id} />
                </TableRowGroup>
            </Stack>
        </ActionSheet>
    )
}

/** The pictures that the repository shows of the plugin, side by side. */
function Screenshots({ name, urls }: { name: string; urls: string[] }) {
    const styles = useStyles()
    if (!urls.length) return null

    return (
        <Stack spacing={8}>
            <Text variant="text-sm/semibold" color="text-muted">
                {t.screenshots}
            </Text>
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.screenshots}
            >
                {urls.map((url, index) => (
                    <Screenshot
                        key={url}
                        url={url}
                        label={t.screenshotOf(name, index + 1)}
                    />
                ))}
            </ScrollView>
        </Stack>
    )
}

function Screenshot({ url, label }: { url: string; label: string }) {
    const styles = useStyles()
    const [ratio, setRatio] = useState(DefaultRatio)
    const [hasFailed, setFailed] = useState(false)
    if (hasFailed) return null

    return (
        <Image
            source={{ uri: url }}
            accessibilityLabel={label}
            resizeMode="contain"
            onLoad={({ nativeEvent }) => {
                const { width, height } = nativeEvent.source ?? {}
                // Very wide or tall pictures stay in a shape that fits the sheet
                if (width > 0 && height > 0)
                    setRatio(Math.min(Math.max(width / height, 0.4), 2))
            }}
            onError={() => setFailed(true)}
            style={[styles.screenshot, { width: ScreenshotHeight * ratio }]}
        />
    )
}

const useStyles = createStyles({
    screenshots: {
        gap: 8,
    },
    screenshot: {
        height: ScreenshotHeight,
        borderRadius: 8,
        backgroundColor: Tokens.default.colors.BACKGROUND_MOD_SUBTLE,
    },
})
