import Page from '@duskcord/components/Page'
import { Design } from '@duskcord/discord/design'
import { useEffect, useState } from 'react'
import { ScrollView } from 'react-native'
import { isBetween, parseHour } from './hours'
import type { PluginApi } from '@duskcord/plugins/types'
import type { Storage } from '.'

export default function Settings({
    api: { jsonStorage },
}: {
    api: PluginApi<{ jsonStorage: Storage }>
}) {
    const [from, setFrom] = useState('')
    const [to, setTo] = useState('')
    const settings = jsonStorage.use()

    useEffect(() => {
        jsonStorage.get().then(storage => {
            setFrom(storage.from)
            setTo(storage.to)
        })
    }, [jsonStorage])

    const errorOf = (hour: string) =>
        parseHour(hour) === undefined
            ? 'Write a time such as 23:00.'
            : undefined

    return (
        <Page spacing={0}>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
                <Design.Stack spacing={24} style={{ paddingBottom: 32 }}>
                    <Design.TextInput
                        errorMessage={errorOf(from)}
                        label="From"
                        onChange={value => {
                            setFrom(value)
                            jsonStorage.set({ from: value })
                        }}
                        placeholder="23:00"
                        size="md"
                        value={from}
                    />
                    <Design.TextInput
                        description="The same time twice means the whole day."
                        errorMessage={errorOf(to)}
                        label="Until"
                        onChange={value => {
                            setTo(value)
                            jsonStorage.set({ to: value })
                        }}
                        placeholder="08:00"
                        size="md"
                        value={to}
                    />
                    <Design.TableRowGroup
                        description={
                            isBetween(new Date(), from, to)
                                ? 'Right now, your messages are silent.'
                                : 'Right now, your messages notify others as usual.'
                        }
                    >
                        <Design.TableSwitchRow
                            label="Only direct messages"
                            onValueChange={isOnlyPrivate =>
                                jsonStorage.set({ isOnlyPrivate })
                            }
                            subLabel="Messages in servers notify others as usual."
                            value={settings?.isOnlyPrivate ?? false}
                        />
                    </Design.TableRowGroup>
                </Design.Stack>
            </ScrollView>
        </Page>
    )
}
