import { useState } from 'react'
import { ColorGroupNames, ColorGroups } from '../../studio/catalog'
import ColorsPage from '../ColorsPage'
import { Card, Grid, MenuRow, Section } from '../kit'
import { getColor, useLatest } from '../model'
import { ColorValueTile } from '../tiles'
import { Chips, Hint } from '../ui'
import type { TabProps } from '../StudioPage'

const ColorsPath = [['colors']]

/** The colors that change the most of what somebody sees, by what they are for. */
export default function ColorsTab({ editor, id, nav }: TabProps) {
    const [title, setTitle] = useState(ColorGroupNames[0]!)
    const choose = useLatest(setTitle)
    const { theme } = editor

    const group = ColorGroups.find(group => group.title === title)!
    // A version of Discord that doesn't have a color leaves it out
    const colors = group.colors
        .map(entry => ({ ...entry, own: getColor(theme, entry.name) }))
        .filter(({ own }) => own !== undefined)

    return (
        <>
            <Chips chosen={title} names={ColorGroupNames} onPress={choose} />
            <Section about={group.about} title={title}>
                {colors.length ? (
                    <Grid>
                        {colors.map(({ label, name, own }) => (
                            <ColorValueTile
                                about={name}
                                editor={editor}
                                key={name}
                                label={label}
                                name={name}
                                own={own}
                                path={ColorsPath}
                            />
                        ))}
                    </Grid>
                ) : (
                    <Hint>
                        This version of Discord has none of these colors.
                    </Hint>
                )}
            </Section>
            <Section
                about="Discord has hundreds of colors. Here they all are, by the names that its code uses."
                title="Even more"
            >
                <Card isPlain>
                    <MenuRow
                        about="Each color by what it is for"
                        icon="PaintPaletteIcon"
                        label="All colors"
                        onPress={() =>
                            nav.open(nav => (
                                <ColorsPage
                                    id={id}
                                    nav={nav}
                                    section="colors"
                                />
                            ))
                        }
                    />
                    <MenuRow
                        about="The scales that all colors come from"
                        icon="EyeDropperIcon"
                        isLast
                        label="Color scales"
                        onPress={() =>
                            nav.open(nav => (
                                <ColorsPage id={id} nav={nav} section="raw" />
                            ))
                        }
                    />
                </Card>
            </Section>
        </>
    )
}
