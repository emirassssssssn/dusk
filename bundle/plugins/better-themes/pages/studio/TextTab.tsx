import { useState } from 'react'
import { Text } from 'react-native'
import { TextKinds, VariantKinds } from '../../language/kinds'
import { Card, MenuRow, Section, useKit } from '../kit'
import { useLatest } from '../model'
import TextPage from '../TextPage'
import { FactorSlider, ValueSlider } from '../tiles'
import { Chips, Hint } from '../ui'
import { Fonts } from '../values'
import { ValueChoice } from './choices'
import type { TextStyle } from 'react-native'
import type { Path } from '../../language/edit'
import type { TabProps } from '../StudioPage'
import type { Choice } from './choices'

const TextPath = [['text']]

/** A few letters in a font, as its drawing. */
function Sample({
    font,
    text = 'Aa',
    weight,
}: {
    font?: string
    text?: string
    weight?: TextStyle['fontWeight']
}) {
    const styles = useKit()
    return (
        <Text
            style={[
                {
                    fontSize: 22,
                    lineHeight: 28,
                    fontFamily: font,
                    fontWeight: weight,
                },
                styles.neutralText,
            ]}
        >
            {text}
        </Text>
    )
}

/** The fonts of a phone by what they look like. */
const FontLabels: Record<string, string> = {
    'sans-serif': 'Plain',
    'sans-serif-medium': 'Medium',
    'sans-serif-light': 'Light',
    'sans-serif-condensed': 'Narrow',
    'sans-serif-smallcaps': 'Small caps',
    serif: 'Serif',
    monospace: 'Mono',
    'serif-monospace': 'Typewriter',
    casual: 'Casual',
    cursive: 'Cursive',
}

const FontChoices: Choice[] = [
    { label: "Discord's", value: undefined, draw: () => <Sample /> },
    ...Fonts.map(({ name }) => ({
        label: FontLabels[name] ?? name,
        value: name,
        draw: () => <Sample font={name} />,
    })),
]

const CodeChoices: Choice[] = [
    { label: "Discord's", value: undefined, draw: () => <Sample text="{ }" /> },
    ...['monospace', 'serif-monospace', 'sans-serif'].map(name => ({
        label: FontLabels[name]!,
        value: name,
        draw: () => <Sample font={name} text="{ }" />,
    })),
]

const sample = (weight: TextStyle['fontWeight']) => () => (
    <Sample font="sans-serif" weight={weight} />
)

const BoldnessChoices: Choice[] = [
    { label: 'Thinner', value: '-1', draw: sample('300') },
    { label: "Discord's", value: undefined, draw: sample('500') },
    { label: 'Bolder', value: '1', draw: sample('700') },
    { label: 'Boldest', value: '2', draw: sample('900') },
]

const WeightChoices: Choice[] = [
    { label: "Discord's", value: undefined, draw: () => <Sample /> },
    { label: 'Thin', value: 'normal', draw: sample('400') },
    { label: 'Medium', value: 'medium', draw: sample('500') },
    { label: 'Half bold', value: 'semibold', draw: sample('600') },
    { label: 'Strong', value: 'bold', draw: sample('700') },
    { label: 'Heavy', value: 'extrabold', draw: sample('900') },
]

const createSwitch = (on: string, off: string): Choice[] => [
    { label: "Discord's", value: undefined },
    { label: on, value: 'on' },
    { label: off, value: 'off' },
]
const LetterChoices = createSwitch('BIG LETTERS', 'Normal')
const SlantChoices = createSwitch('Slanted', 'Upright')

/**
 * The kinds of text that belong together.
 *
 * Discord 360 has other names for normal text and code than the versions before it. A rule for one name also changes
 * its twin, so the names of the older Discord work for both.
 */
const Kinds: Readonly<Record<string, { about: string; path: Path }>> = {
    Headings: {
        about: 'The titles of pages, sheets, and groups.',
        path: [['text'], ['heading-*']],
    },
    'Normal text': {
        about: 'Names, descriptions, labels, and everything else that is no title.',
        path: [['text'], ['text-*']],
    },
    'Big titles': {
        about: 'The few very big titles, such as the ones of Nitro.',
        path: [['text'], ['display-*']],
    },
    Code: {
        about: 'Code, and numbers in a row.',
        path: [['text'], ['code', 'mono-*']],
    },
}
const KindNames = Object.keys(Kinds)

/** The font, and how big and how bold the letters are. */
export default function TextTab({ editor, id, nav }: TabProps) {
    const [kind, setKind] = useState(KindNames[0]!)
    const choose = useLatest(setKind)
    const { about, path } = Kinds[kind]!

    return (
        <>
            <Section
                about="The fonts that every phone has. Messages in a chat are drawn by another part of the app, which keeps Discord's font."
                title="Font"
            >
                <ValueChoice
                    choices={FontChoices}
                    editor={editor}
                    group="Font"
                    name="family"
                    path={TextPath}
                />
            </Section>

            <Section
                about="For code, and for numbers in a row."
                title="Font for code"
            >
                <ValueChoice
                    choices={CodeChoices}
                    columns={4}
                    editor={editor}
                    group="Font for code"
                    name="code-family"
                    path={TextPath}
                />
            </Section>

            <Section about="For every text at once." title="All texts">
                <Card>
                    <ValueSlider
                        editor={editor}
                        kind={TextKinds.scale}
                        label="All texts"
                        max={140}
                        min={70}
                        name="scale"
                        own={100}
                        path={TextPath}
                    />
                    <ValueSlider
                        editor={editor}
                        kind={TextKinds['line-spacing']}
                        label="Space between lines"
                        max={160}
                        min={80}
                        name="line-spacing"
                        own={100}
                        path={TextPath}
                        step={5}
                    />
                    <ValueSlider
                        editor={editor}
                        kind={TextKinds['letter-spacing']}
                        label="Space between letters"
                        max={4}
                        min={-2}
                        name="letter-spacing"
                        own={0}
                        path={TextPath}
                        step={0.25}
                    />
                </Card>
                <ValueChoice
                    choices={BoldnessChoices}
                    columns={4}
                    editor={editor}
                    group="Boldness"
                    name="boldness"
                    path={TextPath}
                />
                <Hint>
                    Discord has its own setting for the size of messages in a
                    chat.
                </Hint>
            </Section>

            <Section
                about="Each kind of text can differ from the rest."
                title="Kinds of text"
            >
                <Chips chosen={kind} names={KindNames} onPress={choose} />
                <Hint>{about}</Hint>
                <Card>
                    <FactorSlider
                        editor={editor}
                        label="Size of this kind"
                        max={160}
                        min={60}
                        name="size"
                        path={path}
                    />
                    <ValueSlider
                        editor={editor}
                        kind={VariantKinds['letter-spacing']}
                        label="Letters of this kind"
                        max={4}
                        min={-2}
                        name="letter-spacing"
                        own={0}
                        path={path}
                        step={0.25}
                    />
                </Card>
                <ValueChoice
                    choices={WeightChoices}
                    editor={editor}
                    group={kind}
                    name="weight"
                    path={path}
                />
                <ValueChoice
                    choices={LetterChoices}
                    editor={editor}
                    group="Letters"
                    name="uppercase"
                    path={path}
                />
                <ValueChoice
                    choices={SlantChoices}
                    editor={editor}
                    group="Slant"
                    name="italic"
                    path={path}
                />
            </Section>

            <Section title="Even more">
                <Card isPlain>
                    <MenuRow
                        about="Size, font, and weight of each kind on its own"
                        icon="LettersIcon"
                        isLast
                        label="Every kind of text"
                        onPress={() =>
                            nav.open(nav => <TextPage id={id} nav={nav} />)
                        }
                    />
                </Card>
            </Section>
        </>
    )
}
