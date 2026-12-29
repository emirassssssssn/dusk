import { Design } from '@duskcord/discord/design'
import { useMemo } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { quote, removeValue, setValue } from '../../language/edit'
import { Bases, PaletteColors } from '../../language/palette'
import { chooseTheme } from '../../library'
import {
    getColorTables,
    getCurrentBase,
    isRuntimeConnected,
} from '../../runtime'
import { createIdeas, createRandomIdea } from '../../studio/harmony'
import { askToDelete, copyTheme, doubleTheme, shareTheme } from '../actions'
import { BaseLabels } from '../CreatePage'
import { ChoiceTile, Grid, Section, useKit } from '../kit'
import { getColor, save, toast } from '../model'
import { Row } from '../rows'
import { SitesGroup } from '../sites'
import { ColorValueTile } from '../tiles'
import { openText } from '../ValueSheet'
import type { Base, Palette } from '../../language/palette'
import type { Idea } from '../../studio/harmony'
import type { Editor } from '../model'
import type { TabProps } from '../StudioPage'

const InfoPath = [['@theme']]
const PalettePath = [['palette']]

const MainColors: readonly [keyof Palette, string, string][] = [
    ['background', 'Background', 'All grays of Discord follow it'],
    ['text', 'Text', 'Follows the background if you leave it out'],
    ['accent', 'Accent', "Replaces Discord's blurple"],
]
const HueColors: readonly [keyof Palette, string, string][] = [
    ['link', 'Links', 'Links, and what else is blue'],
    ['positive', 'Good', 'Online, and what went well'],
    ['warning', 'Careful', 'Idle, and what needs care'],
    ['danger', 'Bad', 'Do not disturb, mistakes, and what deletes'],
]

const InfoRows = [
    { name: 'name', label: 'Name', max: 40, isNeeded: true },
    { name: 'author', label: 'Made by', max: 40 },
    { name: 'description', label: 'Description', max: 200 },
    { name: 'version', label: 'Version', max: 20 },
] as const

/** The start of the Studio: on or off, the main colors, and what the theme is called. */
export default function BasicsTab({ editor, id, nav }: TabProps) {
    const { code, hosts, isActive, theme } = editor
    const { info } = theme
    const saved = { id, code, hosts: [...hosts] }

    const paletteTile = ([name, label, about]: (typeof MainColors)[number]) => (
        <ColorValueTile
            about={about}
            editor={editor}
            key={name}
            label={label}
            name={name}
            own={getColor(theme, PaletteColors[name])}
            path={PalettePath}
        />
    )

    return (
        <>
            <Design.TableRowGroup>
                <Design.TableSwitchRow
                    label="Use this theme"
                    onValueChange={isOn => save(chooseTheme(isOn ? id : null))}
                    subLabel={
                        isRuntimeConnected()
                            ? 'Changes show up right away while it is on'
                            : 'Shows up after Discord restarts'
                    }
                    value={isActive}
                />
            </Design.TableRowGroup>

            <SitesGroup editor={editor} />

            <Section
                about="What the theme doesn't change comes from this look of Discord."
                title="Starts from"
            >
                <BaseChoice base={info.base} editor={editor} />
            </Section>

            <Section
                about="A few colors are enough for a whole theme. Everything else in Discord follows them."
                title="Main colors"
            >
                <Grid columns={3}>{MainColors.map(paletteTile)}</Grid>
                <Grid columns={4} gap={8}>
                    {HueColors.map(paletteTile)}
                </Grid>
            </Section>

            <Section
                about="Made from your accent color. A tap takes one over, and the arrow at the top takes it back."
                title="Color ideas"
            >
                <Ideas editor={editor} />
            </Section>

            <Design.TableRowGroup title="About the theme">
                {InfoRows.map(row => (
                    <Row
                        key={row.name}
                        label={row.label}
                        onPress={() =>
                            openText({
                                title: row.label,
                                text: info[row.name] ?? '',
                                placeholder: row.label,
                                check: text =>
                                    text.length > row.max
                                        ? `This can have up to ${row.max} letters`
                                        : text || !('isNeeded' in row)
                                          ? undefined
                                          : 'A theme needs a name',
                                onSave: text =>
                                    editor.set(
                                        InfoPath,
                                        row.name,
                                        text ? quote(text) : undefined,
                                    ),
                            })
                        }
                        trailing={info[row.name] ?? 'Not set'}
                    />
                ))}
            </Design.TableRowGroup>

            <Design.TableRowGroup hasIcons title="The whole theme">
                <Row
                    about="To send it to somebody, or to keep it"
                    icon="CopyIcon"
                    label="Copy the theme"
                    onPress={() => copyTheme(saved)}
                />
                <Row
                    about="Gives the code to another app"
                    icon="ShareIcon"
                    label="Share the theme"
                    onPress={() => shareTheme(saved)}
                />
                <Row
                    icon="PaperPlusIcon"
                    label="Make a second one from it"
                    onPress={() =>
                        save(
                            doubleTheme(saved, theme).then(() =>
                                toast('Added a copy of the theme'),
                            ),
                        )
                    }
                />
                <Row
                    icon="TrashIcon"
                    label="Delete the theme"
                    onPress={() => askToDelete(saved, theme, nav.back)}
                />
            </Design.TableRowGroup>
        </>
    )
}

/// THE BASE

const FollowDiscord = 'Discord'

/** A color of Discord's own themes, whatever is on now. */
function getOwnColor(name: string, base: Base): string | undefined {
    const { raw, semantic } = getColorTables()
    const reference = semantic[name]?.[Bases[base]]
    return reference && Object.hasOwn(raw, reference.raw)
        ? raw[reference.raw]
        : undefined
}

function BaseChoice({ base, editor }: { base?: Base; editor: Editor }) {
    const choices: [label: string, base: Base | undefined][] = [
        [FollowDiscord, undefined],
        ...(Object.keys(BaseLabels) as Base[]).map((name): [string, Base] => [
            BaseLabels[name],
            name,
        ]),
    ]

    return (
        <View>
            <ScrollView
                contentContainerStyle={{ gap: 8 }}
                horizontal
                showsHorizontalScrollIndicator={false}
            >
                {choices.map(([label, name]) => {
                    const shown = name ?? getCurrentBase()
                    return (
                        <View key={label} style={{ width: 86 }}>
                            <ChoiceTile
                                about={name ? undefined : 'Follows it'}
                                isChosen={base === name}
                                label={label}
                                onPress={() =>
                                    editor.set(InfoPath, 'base', name)
                                }
                            >
                                <View
                                    style={{
                                        width: 44,
                                        height: 30,
                                        gap: 4,
                                        padding: 6,
                                        borderRadius: 8,
                                        borderWidth: 1,
                                        borderColor: '#80848e60',
                                        backgroundColor: getOwnColor(
                                            PaletteColors.background,
                                            shown,
                                        ),
                                    }}
                                >
                                    {[24, 16].map(width => (
                                        <View
                                            key={width}
                                            style={{
                                                width,
                                                height: 4,
                                                borderRadius: 2,
                                                backgroundColor: getOwnColor(
                                                    PaletteColors.text,
                                                    shown,
                                                ),
                                            }}
                                        />
                                    ))}
                                </View>
                            </ChoiceTile>
                        </View>
                    )
                })}
            </ScrollView>
        </View>
    )
}

/// COLOR IDEAS

/**
 * Puts the colors of an idea into the theme, as one step.
 *
 * @param accent The accent color that the theme has. It stays as it is written if the idea keeps it.
 */
function applyIdea(editor: Editor, { palette }: Idea, accent?: string) {
    editor.edit(code => {
        let next = code
        for (const [name, color] of Object.entries(palette))
            if (name !== 'accent' || color !== accent)
                next = setValue(next, PalettePath, name, color)
        // The text follows the new background, so it stays readable
        return removeValue(next, PalettePath, 'text')
    })
}

function Ideas({ editor }: { editor: Editor }) {
    const styles = useKit()
    const { theme } = editor
    const accent = getColor(theme, PaletteColors.accent)?.slice(0, 7)
    const isLight = theme.base === 'light'
    const ideas = useMemo(
        () => (accent ? createIdeas(accent, isLight) : []),
        [accent, isLight],
    )

    return (
        <View style={{ gap: 12 }}>
            <View>
                <ScrollView
                    contentContainerStyle={{ gap: 8 }}
                    horizontal
                    showsHorizontalScrollIndicator={false}
                >
                    {ideas.map(idea => (
                        <Pressable
                            accessibilityLabel={idea.name}
                            accessibilityRole="button"
                            key={idea.name}
                            onPress={() => applyIdea(editor, idea, accent)}
                            style={({ pressed }) => [
                                styles.card,
                                { width: 132 },
                                pressed && { opacity: 0.6 },
                            ]}
                        >
                            <View
                                style={{
                                    height: 44,
                                    flexDirection: 'row',
                                    alignItems: 'flex-end',
                                    gap: 6,
                                    padding: 8,
                                    backgroundColor: idea.palette.background,
                                }}
                            >
                                {[idea.palette.accent, idea.palette.link].map(
                                    (color, i) => (
                                        <View
                                            key={i}
                                            style={{
                                                width: i ? 28 : 44,
                                                height: 12,
                                                borderRadius: 6,
                                                backgroundColor: color,
                                            }}
                                        />
                                    ),
                                )}
                            </View>
                            <View style={{ padding: 8 }}>
                                <Design.Text
                                    color="text-strong"
                                    lineClamp={1}
                                    variant="text-sm/semibold"
                                >
                                    {idea.name}
                                </Design.Text>
                                <Design.Text
                                    color="text-muted"
                                    lineClamp={2}
                                    variant="text-xs/medium"
                                >
                                    {idea.about}
                                </Design.Text>
                            </View>
                        </Pressable>
                    ))}
                </ScrollView>
            </View>
            <Design.Button
                onPress={() => applyIdea(editor, createRandomIdea(isLight))}
                size="sm"
                text="Surprise me"
                variant="secondary"
            />
        </View>
    )
}
