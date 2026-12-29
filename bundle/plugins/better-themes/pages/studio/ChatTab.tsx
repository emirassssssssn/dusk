import { View } from 'react-native'
import { ChatKinds } from '../../language/kinds'
import { findPlace, getGroupColors } from '../../studio/places'
import { openPicture } from '../IconsPage'
import { Banner, Card, Grid, MenuRow, Section, useKit } from '../kit'
import { getColor } from '../model'
import PlacePage, { getKnownColors } from '../PlacePage'
import { SitesGroup } from '../sites'
import { ColorValueTile, ValueSlider } from '../tiles'
import { ValueChoice } from './choices'
import type { ViewStyle } from 'react-native'
import type { TabProps } from '../StudioPage'
import type { Choice } from './choices'

const ChatPath = [['chat']]
const ColorsPath = [['colors']]
/** The places that have to do with a chat, by their titles in the list of places. */
const ChatPlace = 'Chats'
const ChatPlaces: readonly [label: string, place: string][] = [
    ['Everything in a chat', ChatPlace],
    ['Message box', 'Message box'],
    ['Emoji, GIFs, stickers', 'Emoji, GIFs, stickers'],
]
/** What covers the picture if the theme has no color for that. */
const OwnTint = 'BACKGROUND_BASE_LOW'

/** A small chat with the picture as boxes in the accent color. */
function Fit({ boxes }: { boxes: ViewStyle[] }) {
    const styles = useKit()
    return (
        <View
            style={[
                {
                    width: 44,
                    height: 30,
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 2,
                    borderRadius: 6,
                    overflow: 'hidden',
                },
                styles.neutral,
            ]}
        >
            {boxes.map((box, i) => (
                <View key={i} style={[box, styles.brand]} />
            ))}
        </View>
    )
}

const Tile: ViewStyle = { width: 12, height: 12 }

const FitChoices: Choice[] = [
    {
        label: 'Fill',
        value: undefined,
        draw: () => <Fit boxes={[{ width: 44, height: 30 }]} />,
    },
    {
        label: 'Show all',
        value: 'contain',
        draw: () => <Fit boxes={[{ width: 26, height: 30 }]} />,
    },
    {
        label: 'Stretch',
        value: 'stretch',
        draw: () => <Fit boxes={[{ width: 44, height: 22 }]} />,
    },
    {
        label: 'Middle',
        value: 'center',
        draw: () => <Fit boxes={[{ width: 16, height: 14 }]} />,
    },
    {
        label: 'Tiles',
        value: 'repeat',
        draw: () => <Fit boxes={[Tile, Tile, Tile, Tile, Tile, Tile]} />,
    },
]

/** A picture behind the messages, and the colors of the messages themselves. */
export default function ChatTab({ editor, id, nav }: TabProps) {
    const { theme } = editor
    const [messages] = findPlace(ChatPlace)?.groups ?? []
    const colors = messages ? getGroupColors(messages, getKnownColors()) : []
    const image = editor.get(ChatPath, 'image')
    const setImage = (url: string | undefined) =>
        editor.set(ChatPath, 'image', url)

    return (
        <>
            {image === undefined ? (
                <Banner
                    actions={[
                        {
                            text: 'Add a picture',
                            onPress: () => openPicture(theme, image, setImage),
                        },
                    ]}
                    icon="ImageIcon"
                    text="Put a picture behind the messages of every chat. It comes from a link, so it has to be on the internet."
                    title="No chat background yet"
                />
            ) : (
                <Section title="Picture">
                    <Card isPlain>
                        <MenuRow
                            about={theme.chat.image ?? 'Has a mistake'}
                            icon="LinkIcon"
                            label="Link to a picture"
                            onPress={() => openPicture(theme, image, setImage)}
                        />
                        <MenuRow
                            icon="TrashIcon"
                            isLast
                            label="Remove the picture"
                            onPress={() => setImage(undefined)}
                            tone="danger"
                        />
                    </Card>
                </Section>
            )}

            <SitesGroup editor={editor} />

            <Section
                about="How much of a color lies over the picture. More makes messages easier to read."
                title="Cover"
            >
                <Card>
                    <ValueSlider
                        editor={editor}
                        kind={ChatKinds.dim}
                        label="Covered"
                        max={100}
                        min={0}
                        name="dim"
                        own={50}
                        path={ChatPath}
                        step={5}
                    />
                    <ValueSlider
                        editor={editor}
                        kind={ChatKinds.blur}
                        label="Blurred"
                        max={30}
                        min={0}
                        name="blur"
                        own={0}
                        path={ChatPath}
                    />
                </Card>
                <Grid>
                    <ColorValueTile
                        about="In place of the color of the chat"
                        editor={editor}
                        label="Cover color"
                        name="tint"
                        own={getColor(theme, OwnTint)}
                        path={ChatPath}
                    />
                </Grid>
            </Section>

            <Section title="Size of the picture">
                <ValueChoice
                    choices={FitChoices}
                    editor={editor}
                    group="Size"
                    name="fit"
                    path={ChatPath}
                />
            </Section>

            {colors.length > 0 && (
                <Section
                    about="The colors of the messages themselves."
                    title="Messages"
                >
                    <Grid>
                        {colors.map(({ label, name }) => (
                            <ColorValueTile
                                about={name}
                                editor={editor}
                                key={name}
                                label={label}
                                name={name}
                                own={getColor(theme, name)}
                                path={ColorsPath}
                            />
                        ))}
                    </Grid>
                </Section>
            )}

            <Section
                about="Mentions, code, embeds, reactions, the box that you write in, and the panel for emoji."
                title="Even more"
            >
                <Card isPlain>
                    {ChatPlaces.map(([label, title], i) => {
                        const place = findPlace(title)!
                        return (
                            <MenuRow
                                about={place.about}
                                icon={place.icon}
                                isLast={i === ChatPlaces.length - 1}
                                key={title}
                                label={label}
                                onPress={() =>
                                    nav.open(nav => (
                                        <PlacePage
                                            id={id}
                                            nav={nav}
                                            place={place}
                                        />
                                    ))
                                }
                            />
                        )
                    })}
                </Card>
            </Section>
        </>
    )
}
