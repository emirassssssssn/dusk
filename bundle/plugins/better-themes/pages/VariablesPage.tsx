import { Design } from '@duskcord/discord/design'
import { View } from 'react-native'
import { getVariables } from '../language/edit'
import { useEditor } from './model'
import { Screen } from './navigation'
import { Row, shorten } from './rows'
import { Hint, RowStyle } from './ui'
import { openText, openValue } from './ValueSheet'
import type { Kind } from '../language/style-props'
import type { Navigation } from './navigation'

const TopPath: string[][] = []

const ColorKind: Kind = { type: 'color' }
const NumberKind: Kind = { type: 'number', min: -10000, max: 10000 }
/** For words and texts, which only have the text field. */
const WordKind: Kind = { type: 'word', words: [] }

const NamePattern = /^[a-z][\w-]*$/i

/** How often the code has a variable, apart from where it gets its value. */
const countUses = (code: string, name: string) =>
    Math.max(
        0,
        code
            .split(`$${name}`)
            .slice(1)
            .filter(rest => !/^[\w-]/.test(rest)).length - 1,
    )

/** Values with a name. A theme that uses one in ten places changes all of them at once. */
export default function VariablesPage({
    id,
    nav,
}: {
    id: string
    nav: Navigation
}) {
    const editor = useEditor(id)
    if (!editor) return null

    const { code, theme } = editor
    const variables = getVariables(code)
    const names = Object.keys(variables)

    const add = (title: string, value: string) =>
        openText({
            title,
            text: '',
            placeholder: 'A name, such as accent',
            about: 'Letters, numbers, and - are fine. In a value, you then write it as $name.',
            check: name =>
                !name
                    ? 'It needs a name'
                    : !NamePattern.test(name)
                      ? 'A name starts with a letter, and has no spaces'
                      : names.includes(name)
                        ? 'There is one with this name already'
                        : undefined,
            onSave: name => editor.set(TopPath, `$${name}`, value),
        })

    return (
        <Screen nav={nav} title="Variables">
            <Hint>
                A variable is a value with a name. Every value of the theme can
                use it, as $name, and all of them change when you change it
                here.
            </Hint>
            {names.length ? (
                <Design.TableRowGroup title="Of this theme">
                    {names.map(name => {
                        const label = `$${name}`
                        const text = variables[name]!
                        const { mistake, value } = theme.read(label)
                        const isColor = value?.type === 'color'
                        const uses = countUses(code, name)
                        return (
                            <Row
                                about={
                                    uses
                                        ? `Used in ${uses === 1 ? '1 place' : `${uses} places`}`
                                        : 'Not used yet'
                                }
                                color={isColor ? value.hex : undefined}
                                hasColor={isColor}
                                key={name}
                                label={label}
                                onPress={() =>
                                    openValue({
                                        kind: isColor
                                            ? ColorKind
                                            : value?.type === 'number'
                                              ? NumberKind
                                              : WordKind,
                                        title: label,
                                        subtitle:
                                            'Every value that uses it changes with it',
                                        text,
                                        code,
                                        theme,
                                        onSave: next =>
                                            editor.set(TopPath, label, next),
                                    })
                                }
                                trailing={
                                    mistake
                                        ? 'Has a mistake'
                                        : shorten(text, 18)
                                }
                            />
                        )
                    })}
                </Design.TableRowGroup>
            ) : (
                <Hint>This theme has no variable yet.</Hint>
            )}
            <View style={RowStyle}>
                <View style={{ flex: 1 }}>
                    <Design.Button
                        onPress={() => add('New color', '#5865f2')}
                        text="New color"
                    />
                </View>
                <View style={{ flex: 1 }}>
                    <Design.Button
                        onPress={() => add('New number', '8')}
                        text="New number"
                        variant="secondary"
                    />
                </View>
            </View>
        </Screen>
    )
}
