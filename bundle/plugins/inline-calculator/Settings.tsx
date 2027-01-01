import Page from '@duskcord/components/Page'
import { Design } from '@duskcord/discord/design'
import { useState } from 'react'
import { ScrollView } from 'react-native'
import { calculate } from './calculate'
import type { PluginApi } from '@duskcord/plugins/types'
import type { Storage } from '.'

const Examples = [
    ['{= 12 * (3 + 4)}', '84'],
    ['{= 250 + 20%}', '300'],
    ['{= 15% of 80}', '12'],
    ['{= 2^10 / 4}', '256'],
    ['{= sqrt(144) + 10 mod 3}', '13'],
]

export default function Settings({
    api: { jsonStorage },
}: {
    api: PluginApi<{ jsonStorage: Storage }>
}) {
    const [text, setText] = useState('12 * (3 + 4)')
    const settings = jsonStorage.use()
    const result = calculate(text.replace(/^\{?=|\}$/g, ''))

    return (
        <Page spacing={0}>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
                <Design.Stack spacing={24} style={{ paddingBottom: 32 }}>
                    <Design.TextInput
                        description={`= ${result}`}
                        errorMessage={
                            result === undefined
                                ? 'This is not a calculation.'
                                : undefined
                        }
                        label="Try it"
                        onChange={setText}
                        size="md"
                        value={text}
                    />
                    <Design.TableRowGroup>
                        <Design.TableSwitchRow
                            label="Keep the calculation"
                            onValueChange={keepQuestion =>
                                jsonStorage.set({ keepQuestion })
                            }
                            subLabel="Sends “12 × 3 = 36” instead of “36”."
                            value={settings?.keepQuestion ?? false}
                        />
                    </Design.TableRowGroup>
                    <Design.TableRowGroup
                        description="Write whole numbers without separators, such as 1500."
                        title="What you can write"
                    >
                        {Examples.map(([label, answer]) => (
                            <Design.TableRow
                                key={label}
                                label={label}
                                trailing={
                                    <Design.TableRow.TrailingText
                                        text={answer}
                                    />
                                }
                            />
                        ))}
                    </Design.TableRowGroup>
                </Design.Stack>
            </ScrollView>
        </Page>
    )
}
