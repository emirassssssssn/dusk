import Page from '@duskcord/components/Page'
import { Design } from '@duskcord/discord/design'
import { useEffect, useState } from 'react'
import { ScrollView } from 'react-native'
import { applyStyle, Styles } from './styles'
import type { PluginApi } from '@duskcord/plugins/types'
import type { Storage } from '.'

export default function Settings({
    api: { jsonStorage },
}: {
    api: PluginApi<{ jsonStorage: Storage }>
}) {
    const [prefix, setPrefix] = useState('')
    const [text, setText] = useState('Hello world')

    useEffect(() => {
        jsonStorage.get().then(storage => setPrefix(storage.prefix))
    }, [jsonStorage])

    function changePrefix(value: string) {
        const changed = value.trim()
        setPrefix(changed)
        jsonStorage.set({ prefix: changed })
    }

    return (
        <Page spacing={0}>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
                <Design.Stack spacing={24} style={{ paddingBottom: 32 }}>
                    <Design.TextInput
                        description={`Start a message with the sign and a style, such as “${prefix}mock hello”.`}
                        errorMessage={
                            prefix
                                ? undefined
                                : 'Without a sign, no message changes.'
                        }
                        label="Sign before the style"
                        maxLength={3}
                        onChange={changePrefix}
                        size="md"
                        value={prefix}
                    />
                    <Design.TextInput
                        label="Try it"
                        onChange={setText}
                        size="md"
                        value={text}
                    />
                    <Design.TableRowGroup title="Styles">
                        {Styles.map(style => (
                            <Design.TableRow
                                key={style.name}
                                label={prefix + style.name}
                                subLabel={applyStyle(text, style)}
                            />
                        ))}
                    </Design.TableRowGroup>
                </Design.Stack>
            </ScrollView>
        </Page>
    )
}
