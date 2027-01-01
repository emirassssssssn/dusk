import Page from '@duskcord/components/Page'
import { Design } from '@duskcord/discord/design'
import { useState } from 'react'
import { ScrollView } from 'react-native'
import { parseTime } from './timestamps'
import type { PluginApi } from '@duskcord/plugins/types'
import type { Storage } from '.'

const Examples = [
    ['{18:30}', 'Today at that time'],
    ['{tomorrow 9:00}', 'Also today, yesterday, and weekdays such as friday'],
    ['{25.12.2026 18:00}', 'Also 2026-12-25 and 25 december'],
    ['{in 2h 30m}', 'Also 3 days ago, or +45m'],
    ['{yarın 20:00}', 'Turkish words work too, such as {2 saat sonra}'],
    ['{18:30 | R}', "One of Discord's formats: t, T, d, D, f, F, or R"],
]

export default function Settings({
    api: { jsonStorage },
}: {
    api: PluginApi<{ jsonStorage: Storage }>
}) {
    const [text, setText] = useState('tomorrow 18:30')
    const settings = jsonStorage.use()
    const time = parseTime(text.replace(/[{}]/g, '').split('|')[0], new Date())

    return (
        <Page spacing={0}>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
                <Design.Stack spacing={24} style={{ paddingBottom: 32 }}>
                    <Design.TextInput
                        description={time?.date.toLocaleString()}
                        errorMessage={time ? undefined : 'This is not a time.'}
                        label="Try it"
                        onChange={setText}
                        size="md"
                        value={text}
                    />
                    <Design.TableRowGroup>
                        <Design.TableSwitchRow
                            label="Add the time left"
                            onValueChange={addRelative =>
                                jsonStorage.set({ addRelative })
                            }
                            subLabel="Writes “in 2 hours” in parentheses after each time."
                            value={settings?.addRelative ?? false}
                        />
                    </Design.TableRowGroup>
                    <Design.TableRowGroup title="What you can write">
                        {Examples.map(([label, subLabel]) => (
                            <Design.TableRow
                                key={label}
                                label={label}
                                subLabel={subLabel}
                            />
                        ))}
                    </Design.TableRowGroup>
                </Design.Stack>
            </ScrollView>
        </Page>
    )
}
