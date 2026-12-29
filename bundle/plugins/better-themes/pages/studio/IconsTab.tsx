import { IconKinds } from '../../language/kinds'
import { PaletteColors } from '../../language/palette'
import IconsPage from '../IconsPage'
import { Card, Grid, MenuRow, Section } from '../kit'
import { getColor, useLatest } from '../model'
import { ColorValueTile, ValueSlider } from '../tiles'
import { Chips } from '../ui'
import type { TabProps } from '../StudioPage'

const IconsPath = [['icons']]
/** The new icons of Discord all end like this. A pattern keeps `*` free for the color. */
const AllPath = [['icons'], ['*Icon']]
/** The color of most icons. */
const OwnColor = 'INTERACTIVE_ICON_DEFAULT'

const QuickColors: Record<string, string | undefined> = {
    "Discord's": undefined,
    'Like the text': `color(${PaletteColors.text})`,
    'Like the accent': `color(${PaletteColors.accent})`,
    'Like links': `color(${PaletteColors.link})`,
}
const QuickNames = Object.keys(QuickColors)

/** The look of all icons at once. */
export default function IconsTab({ editor, id, nav }: TabProps) {
    const { theme } = editor
    const color = editor.get(IconsPath, '*')
    const chosen = QuickNames.find(name => QuickColors[name] === color)
    const choose = useLatest((name: string) =>
        editor.set(IconsPath, '*', QuickColors[name]),
    )

    return (
        <>
            <Section
                about="For icons that have no color of their own in the theme. Messages in a chat draw some of their icons on their own."
                title="Color"
            >
                <Grid>
                    <ColorValueTile
                        editor={editor}
                        label="All icons"
                        name="*"
                        own={getColor(theme, OwnColor)}
                        path={IconsPath}
                    />
                </Grid>
                <Chips chosen={chosen} names={QuickNames} onPress={choose} />
            </Section>

            <Section title="Size and strength">
                <Card>
                    <ValueSlider
                        editor={editor}
                        kind={IconKinds.scale}
                        label="Size"
                        max={150}
                        min={60}
                        name="scale"
                        own={100}
                        path={AllPath}
                        step={5}
                    />
                    <ValueSlider
                        editor={editor}
                        kind={IconKinds.opacity}
                        label="Opacity"
                        max={100}
                        min={20}
                        name="opacity"
                        own={100}
                        path={AllPath}
                        step={5}
                    />
                </Card>
            </Section>

            <Section title="Even more">
                <Card isPlain>
                    <MenuRow
                        about="Another color, picture, or size for single icons"
                        icon="StarIcon"
                        isLast
                        label="Every icon"
                        onPress={() =>
                            nav.open(nav => <IconsPage id={id} nav={nav} />)
                        }
                    />
                </Card>
            </Section>
        </>
    )
}
