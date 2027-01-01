import Page from '@duskcord/components/Page'
import { Design } from '@duskcord/discord/design'
import { useState } from 'react'
import { ScrollView } from 'react-native'
import { replaceRolls } from './roll'

const Examples = [
    ['{2d6}', 'Two dice with six sides'],
    ['{d20+3}', 'One die with 20 sides, plus 3'],
    ['{1-100}', 'A number from 1 to 100'],
    ['{coin}', 'Heads or tails. {yazı tura} answers in Turkish'],
    ['{pick pizza, burger, sushi}', 'One of the list'],
    ['{shuffle Ali, Ayşe, Can}', 'The list in a random order'],
]

export default function Settings() {
    const [text, setText] = useState('{2d6}')
    const [result, setResult] = useState('')

    return (
        <Page spacing={0}>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
                <Design.Stack spacing={24} style={{ paddingBottom: 32 }}>
                    <Design.Stack spacing={8}>
                        <Design.TextInput
                            description={result}
                            label="Try it"
                            onChange={setText}
                            size="md"
                            value={text}
                        />
                        <Design.Button
                            onPress={() => setResult(replaceRolls(text))}
                            text="Roll"
                            variant="primary"
                        />
                    </Design.Stack>
                    <Design.TableRowGroup
                        description="Your phone rolls when you send the message. Others can't check that the result is real."
                        title="What you can write"
                    >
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
