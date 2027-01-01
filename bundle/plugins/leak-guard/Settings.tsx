import Page from '@duskcord/components/Page'
import { Design } from '@duskcord/discord/design'
import { ScrollView } from 'react-native'
import { Finders } from './find'
import type { PluginApi } from '@duskcord/plugins/types'
import type { Storage } from '.'
import type { Kind } from './find'

export default function Settings({
    api: { jsonStorage },
}: {
    api: PluginApi<{ jsonStorage: Storage }>
}) {
    const settings = jsonStorage.use()

    return (
        <Page spacing={0}>
            <ScrollView style={{ flex: 1 }}>
                <Design.Stack spacing={24} style={{ paddingBottom: 32 }}>
                    <Design.TableRowGroup
                        description="Your phone checks the text of messages before you send them. It doesn't save or send what it finds, and it can't read pictures."
                        title="Ask before sending"
                    >
                        {(Object.keys(Finders) as Kind[]).map(kind => (
                            <Design.TableSwitchRow
                                key={kind}
                                label={Finders[kind].name}
                                onValueChange={isOn =>
                                    jsonStorage.set({ [kind]: isOn })
                                }
                                subLabel={Finders[kind].description}
                                value={settings?.[kind] ?? true}
                            />
                        ))}
                    </Design.TableRowGroup>
                </Design.Stack>
            </ScrollView>
        </Page>
    )
}
