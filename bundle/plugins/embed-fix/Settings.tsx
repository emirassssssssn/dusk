import Page from '@duskcord/components/Page'
import { Design } from '@duskcord/discord/design'
import { useEffect, useState } from 'react'
import { ScrollView } from 'react-native'
import { Defaults, isDomain, Services } from './links'
import type { PluginApi } from '@duskcord/plugins/types'
import type { Options, ServiceKey, ServiceOptions } from './links'

const Names = new Map(Services.map(({ key, name }) => [key, name]))

export default function Settings({
    api: { jsonStorage },
}: {
    api: PluginApi<{ jsonStorage: Options }>
}) {
    const [options, setOptions] = useState(Defaults)

    useEffect(() => {
        jsonStorage
            .get()
            .then(storage => setOptions({ ...Defaults, ...storage }))
    }, [jsonStorage])

    function change(key: ServiceKey, part: Partial<ServiceOptions>) {
        const changed = { ...options[key], ...part }
        setOptions({ ...options, [key]: changed })
        jsonStorage.set({ [key]: changed })
    }

    return (
        <Page spacing={0}>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
                <Design.Stack spacing={24} style={{ paddingBottom: 32 }}>
                    <Design.Text color="text-muted" variant="text-sm/medium">
                        Other people run these preview sites. They can see the
                        links that you send, and can stop working. If one does,
                        write the address of another one here.
                    </Design.Text>
                    {[...Names].map(([key, name]) => (
                        <Design.Stack key={key} spacing={8}>
                            <Design.TableRowGroup>
                                <Design.TableSwitchRow
                                    label={name}
                                    onValueChange={isOn =>
                                        change(key, { isOn })
                                    }
                                    value={options[key].isOn}
                                />
                            </Design.TableRowGroup>
                            {options[key].isOn && (
                                <Design.TextInput
                                    errorMessage={
                                        isDomain(options[key].domain)
                                            ? undefined
                                            : 'This is not an address, so links stay as they are.'
                                    }
                                    onChange={domain =>
                                        change(key, { domain: domain.trim() })
                                    }
                                    placeholder={Defaults[key].domain}
                                    size="md"
                                    value={options[key].domain}
                                />
                            )}
                        </Design.Stack>
                    ))}
                </Design.Stack>
            </ScrollView>
        </Page>
    )
}
