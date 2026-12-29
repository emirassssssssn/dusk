import { View } from 'react-native'
import { Corners } from '../../language/compile'
import { CornerKind, LayoutKinds } from '../../language/kinds'
import { Card, MenuRow, Section, useKit } from '../kit'
import SizesPage, { ShapePage } from '../SizesPage'
import { ValueSlider } from '../tiles'
import { ValueChoice } from './choices'
import type { TabProps } from '../StudioPage'
import type { Choice } from './choices'

const CornersPath = [['corners']]
const LayoutPath = [['layout']]

/** A box with corners as round as the choice makes them. */
function Box({
    border = 0,
    corner,
    width = 44,
}: {
    border?: number
    corner: number
    width?: number
}) {
    const styles = useKit()
    return (
        <View
            style={[
                { width, height: 28, borderRadius: corner },
                border
                    ? [styles.chosen, styles.soft, { borderWidth: border }]
                    : styles.brand,
            ]}
        />
    )
}

const CornerChoices: Choice[] = [
    { label: "Discord's", value: undefined, draw: () => <Box corner={8} /> },
    { label: 'Sharp', value: '0', draw: () => <Box corner={0} /> },
    { label: 'Soft', value: 'own() * 0.5', draw: () => <Box corner={4} /> },
    { label: 'Round', value: 'own() * 1.5', draw: () => <Box corner={11} /> },
    { label: 'Rounder', value: 'own() * 2', draw: () => <Box corner={14} /> },
]

const CircleChoices: Choice[] = [
    {
        label: 'Circles',
        value: undefined,
        draw: () => <Box corner={14} width={28} />,
    },
    {
        label: 'Rounded',
        value: '12',
        draw: () => <Box corner={8} width={28} />,
    },
    { label: 'Squares', value: '4', draw: () => <Box corner={3} width={28} /> },
]

/** Discord's sizes of corners, from the smallest to the biggest, by what mostly has them. */
const CornerSizes: readonly [name: string, label: string][] = [
    ['xs', 'Tiny things'],
    ['sm', 'Small buttons and fields'],
    ['md', 'Buttons and rows'],
    ['lg', 'Cards'],
    ['xl', 'Sheets and windows'],
    ['xxl', 'Big panels'],
]

/** Lines that are closer together or further apart. */
function Lines({ gap }: { gap: number }) {
    const styles = useKit()
    return (
        <View style={{ height: 28, justifyContent: 'center', gap }}>
            {[36, 44, 28].map(width => (
                <View
                    key={width}
                    style={[
                        { width, height: 4, borderRadius: 2 },
                        styles.brand,
                    ]}
                />
            ))}
        </View>
    )
}

const SpaceChoices: Choice[] = [
    { label: 'Compact', value: '85%', draw: () => <Lines gap={2} /> },
    { label: "Discord's", value: undefined, draw: () => <Lines gap={5} /> },
    { label: 'Roomy', value: '115%', draw: () => <Lines gap={8} /> },
]

const BorderChoices: Choice[] = [
    { label: 'None', value: '0%', draw: () => <Box corner={6} /> },
    {
        label: "Discord's",
        value: undefined,
        draw: () => <Box border={1} corner={6} />,
    },
    {
        label: 'Thick',
        value: '200%',
        draw: () => <Box border={2} corner={6} />,
    },
    {
        label: 'Thickest',
        value: '300%',
        draw: () => <Box border={4} corner={6} />,
    },
]

const ShadowChoices: Choice[] = [
    { label: "Discord's", value: undefined },
    { label: 'With', value: 'on' },
    { label: 'Without', value: 'off' },
]

/** Round or sharp, wide or narrow, with or without borders and shadows. */
export default function ShapeTab({ editor, id, nav }: TabProps) {
    return (
        <>
            <Section
                about="Of cards, buttons, fields, and sheets."
                title="Corners"
            >
                <ValueChoice
                    choices={CornerChoices}
                    editor={editor}
                    group="Corners"
                    name="*"
                    path={CornersPath}
                />
            </Section>

            <Section
                about="Discord has six sizes of corners. Each can have its own size here, which wins over the choice above."
                title="Each size of corner"
            >
                <Card>
                    {CornerSizes.map(([name, label]) => (
                        <ValueSlider
                            editor={editor}
                            key={name}
                            kind={CornerKind}
                            label={label}
                            max={48}
                            min={0}
                            name={name}
                            own={Corners[name]!}
                            path={CornersPath}
                        />
                    ))}
                </Card>
            </Section>

            <Section
                about="What is a circle or a pill in Discord, such as pictures of people."
                title="Round things"
            >
                <ValueChoice
                    choices={CircleChoices}
                    editor={editor}
                    group="Round things"
                    name="round"
                    path={CornersPath}
                />
            </Section>

            <Section
                about="The lines around cards, fields, and buttons, and the ones between rows."
                title="Borders"
            >
                <ValueChoice
                    choices={BorderChoices}
                    columns={4}
                    editor={editor}
                    group="Borders"
                    name="borders"
                    path={LayoutPath}
                />
            </Section>

            <Section
                about="The space between and inside of parts. Less puts more on the screen."
                title="Spaces"
            >
                <ValueChoice
                    choices={SpaceChoices}
                    editor={editor}
                    group="Spaces"
                    name="spacing"
                    path={LayoutPath}
                />
                <Card>
                    <ValueSlider
                        editor={editor}
                        kind={LayoutKinds.spacing}
                        label="Exactly"
                        max={140}
                        min={60}
                        name="spacing"
                        own={100}
                        path={LayoutPath}
                    />
                </Card>
            </Section>

            <Section title="Shadows">
                <ValueChoice
                    choices={ShadowChoices}
                    editor={editor}
                    group="Shadows"
                    name="shadows"
                    path={LayoutPath}
                />
            </Section>

            <Section title="Even more">
                <Card isPlain>
                    <MenuRow
                        about="Each of Discord's seven corner sizes, also with a calculation"
                        icon="GridSquareIcon"
                        label="Every corner"
                        onPress={() =>
                            nav.open(nav => <ShapePage id={id} nav={nav} />)
                        }
                    />
                    <MenuRow
                        about="Heights, widths, and gaps with a name"
                        icon="ArrowLargeUpIcon"
                        isLast
                        label="Every size"
                        onPress={() =>
                            nav.open(nav => <SizesPage id={id} nav={nav} />)
                        }
                    />
                </Card>
            </Section>
        </>
    )
}
