import { Design } from '@duskcord/discord/design'
import { dismissAlert, showAlert } from '@duskcord/ui'
import { useLanguage } from '@duskcord/utils/intl/react'
import { ScrollView, useWindowDimensions } from 'react-native'
import { openSettingsPage } from '~/navigation'
import { RouteNames, Setting } from '~/plugins/start/settings/constants'
import ChangeList from './components/ChangeList'
import { formatDay } from './format'
import { t } from './messages'
import { changesIn } from './release'
import type { ChangelogEntry } from './release'

const { Stack, Text } = Design

const WhatsNewKey = 'duskcord-whats-new'

/** Shows what changed in {@link entries}, newest first, in a window. */
export function openWhatsNew(entries: readonly ChangelogEntry[]) {
    const [newest] = entries
    if (!newest) return

    showAlert({
        key: WhatsNewKey,
        title: entries.length === 1 ? t.whatsNewIn(newest.version) : t.whatsNew,
        content: <WhatsNew entries={entries} />,
        buttons: [
            { text: t.gotIt },
            {
                text: t.allVersions,
                kind: 'secondary',
                onPress() {
                    dismissAlert(WhatsNewKey)
                    openSettingsPage(RouteNames[Setting.DuskcordUpdates])
                },
            },
        ],
    })
}

function WhatsNew({ entries }: { entries: readonly ChangelogEntry[] }) {
    const language = useLanguage()
    const { height } = useWindowDimensions()
    const hasTitles = entries.length > 1

    return (
        <ScrollView fadingEdgeLength={32} style={{ maxHeight: height * 0.55 }}>
            <Stack spacing={20}>
                {entries.map(entry => {
                    const changes = changesIn(entry.changes, language)

                    return (
                        <Stack key={entry.version} spacing={10}>
                            {hasTitles && (
                                <Text
                                    variant="text-md/semibold"
                                    color="text-strong"
                                    style={{ textAlign: 'left' }}
                                >
                                    {entry.version}
                                </Text>
                            )}
                            <Text
                                variant="text-xs/medium"
                                color="text-muted"
                                style={{ textAlign: 'left' }}
                            >
                                {t.releasedOn(formatDay(entry.date, language))}
                            </Text>
                            {changes && <ChangeList changes={changes} />}
                        </Stack>
                    )
                })}
            </Stack>
        </ScrollView>
    )
}
