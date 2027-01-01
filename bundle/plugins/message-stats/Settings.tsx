import Page from '@duskcord/components/Page'
import { Design } from '@duskcord/discord/design'
import { ScrollView } from 'react-native'
import { busiestHour, countStreak, EmptyStats, lastDays } from './stats'
import type { PluginApi } from '@duskcord/plugins/types'
import type { Stats } from './stats'

export default function Settings({
    api: { jsonStorage },
}: {
    api: PluginApi<{ jsonStorage: Stats }>
}) {
    const stats = { ...EmptyStats, ...jsonStorage.use() }

    const now = new Date()
    const hour = busiestHour(stats)
    const streak = countStreak(stats, now)

    const rows = [
        ['Messages', String(stats.total)],
        ['Days in a row', String(streak)],
        [
            'Busiest hour',
            hour === undefined ? 'None yet' : `${hour}:00 to ${hour + 1}:00`,
        ],
    ]

    return (
        <Page spacing={0}>
            <ScrollView style={{ flex: 1 }}>
                <Design.Stack spacing={24} style={{ paddingBottom: 32 }}>
                    <Design.TableRowGroup
                        description="Counts messages that you send while Discord is open on this phone. Only your phone has these numbers, and never the text of a message."
                        title="Since you installed the plugin"
                    >
                        {rows.map(([label, text]) => (
                            <Design.TableRow
                                key={label}
                                label={label}
                                trailing={
                                    <Design.TableRow.TrailingText text={text} />
                                }
                            />
                        ))}
                    </Design.TableRowGroup>
                    <Design.TableRowGroup title="Last 7 days">
                        {lastDays(stats, now, 7).map(
                            ({ date, messages }, index) => (
                                <Design.TableRow
                                    key={date.getTime()}
                                    label={
                                        index
                                            ? date.toLocaleDateString()
                                            : 'Today'
                                    }
                                    trailing={
                                        <Design.TableRow.TrailingText
                                            text={String(messages)}
                                        />
                                    }
                                />
                            ),
                        )}
                    </Design.TableRowGroup>
                    <Design.TableRowGroup>
                        <Design.TableRow
                            label="Start over"
                            onPress={() => jsonStorage.set(EmptyStats, true)}
                            variant="danger"
                        />
                    </Design.TableRowGroup>
                </Design.Stack>
            </ScrollView>
        </Page>
    )
}
