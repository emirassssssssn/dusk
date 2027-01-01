import Page from '@duskcord/components/Page'
import { Design } from '@duskcord/discord/design'
import { lookupModule } from '@duskcord/modules/finders'
import { withProps } from '@duskcord/modules/finders/filters'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { ScrollView } from 'react-native'
import { Matches } from './matches'
import type { PluginApi } from '@duskcord/plugins/types'
import type { Storage } from '.'
import type { Match } from './matches'

interface RouterUtils {
    transitionTo(path: string): void
    transitionToGuild(
        guildId: string,
        channelId: string,
        messageId: string,
    ): void
}

export default function Settings({
    api: { jsonStorage },
}: {
    api: PluginApi<{ jsonStorage: Storage }>
}) {
    const [words, setWords] = useState('')
    const settings = jsonStorage.use()
    const matches = useSyncExternalStore(Matches.subscribe, Matches.get)

    useEffect(() => {
        jsonStorage.get().then(storage => setWords(storage.words))
    }, [jsonStorage])

    return (
        <Page spacing={0}>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
                <Design.Stack spacing={24} style={{ paddingBottom: 32 }}>
                    <Design.TextArea
                        description="One on each line, or with commas. Only whole words count, in small or capital letters."
                        label="Words"
                        onChange={value => {
                            setWords(value)
                            jsonStorage.set({ words: value })
                        }}
                        placeholder={'your name\nfree games'}
                        value={words}
                    />
                    <Design.TableRowGroup description="This works while Discord is open, for messages that Discord receives. Your own messages, the open chat, and people you blocked never show an alert.">
                        <Design.TableSwitchRow
                            label="Messages of bots too"
                            onValueChange={withBots =>
                                jsonStorage.set({ withBots })
                            }
                            value={settings?.withBots ?? false}
                        />
                    </Design.TableRowGroup>
                    {matches.length > 0 && (
                        <Design.TableRowGroup
                            description="Closing Discord clears this list."
                            title="Last messages"
                        >
                            {matches.map(match => (
                                <Design.TableRow
                                    arrow
                                    key={match.messageId}
                                    label={`${match.author}: ${match.text}`}
                                    onPress={() => openMatch(match)}
                                    subLabel={`“${match.word}” in ${match.place}`}
                                />
                            ))}
                            <Design.TableRow
                                label="Clear"
                                onPress={Matches.clear}
                                variant="danger"
                            />
                        </Design.TableRowGroup>
                    )}
                </Design.Stack>
            </ScrollView>
        </Page>
    )
}

function openMatch({ guildId, channelId, messageId }: Match) {
    const [RouterUtils] = lookupModule(
        withProps<RouterUtils>('transitionToGuild', 'transitionTo'),
    )
    RouterUtils?.transitionToGuild(guildId ?? '@me', channelId, messageId)
}
