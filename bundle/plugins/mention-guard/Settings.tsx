import Page from '@duskcord/components/Page'
import { Design } from '@duskcord/discord/design'
import { ScrollView } from 'react-native'
import type { PluginApi } from '@duskcord/plugins/types'
import type { Options } from './mentions'

const Rows: [keyof Options, string, string][] = [
    ['everyone', '@everyone', 'Notifies all members'],
    ['here', '@here', 'Notifies members who are online'],
    ['roles', 'Roles', 'Notifies all members with a role'],
]

export default function Settings({
    api: { jsonStorage },
}: {
    api: PluginApi<{ jsonStorage: Options }>
}) {
    const settings = jsonStorage.use()

    return (
        <Page spacing={0}>
            <ScrollView style={{ flex: 1 }}>
                <Design.Stack spacing={24} style={{ paddingBottom: 32 }}>
                    <Design.TableRowGroup
                        description="It also asks if you don't have the permission to notify everyone."
                        title="Ask before mentioning"
                    >
                        {Rows.map(([key, label, subLabel]) => (
                            <Design.TableSwitchRow
                                key={key}
                                label={label}
                                onValueChange={isOn =>
                                    jsonStorage.set({ [key]: isOn })
                                }
                                subLabel={subLabel}
                                value={settings?.[key] ?? true}
                            />
                        ))}
                    </Design.TableRowGroup>
                </Design.Stack>
            </ScrollView>
        </Page>
    )
}
