import { useMemo } from 'react'
import { AppPlaces, Controls } from '../../studio/places'
import { Card, Grid, MenuRow, Section, Tile } from '../kit'
import PartsPage from '../PartsPage'
import PlacePage, { countPlaceChanges, readChanges } from '../PlacePage'
import { Hint } from '../ui'
import type { Place } from '../../studio/places'
import type { TabProps } from '../StudioPage'

/** Places as tiles. Each says how much of it the theme changes. */
function PlacesTab({
    about,
    editor,
    id,
    nav,
    places,
}: TabProps & { about: string; places: readonly Place[] }) {
    const { code } = editor
    const counts = useMemo(() => {
        const { colors, files } = readChanges(code)
        return places.map(place => countPlaceChanges(place, colors, files))
    }, [code, places])

    return (
        <>
            <Hint>{about}</Hint>
            <Grid>
                {places.map((place, i) => (
                    <Tile
                        about={place.about}
                        icon={place.icon}
                        key={place.title}
                        note={counts[i] ? `${counts[i]} changed` : undefined}
                        onPress={() =>
                            nav.open(nav => (
                                <PlacePage id={id} nav={nav} place={place} />
                            ))
                        }
                        title={place.title}
                        tone={counts[i] ? 'accent' : undefined}
                    />
                ))}
            </Grid>
            <Section title="Even more">
                <Card isPlain>
                    <MenuRow
                        about="Every file of Discord that was on the screen, whatever place it belongs to"
                        icon="GridSquareIcon"
                        isLast
                        label="Every part"
                        onPress={() =>
                            nav.open(nav => <PartsPage id={id} nav={nav} />)
                        }
                    />
                </Card>
            </Section>
        </>
    )
}

/** Where somebody is in the app: the server list, a chat, the settings. */
export const AppTab = (props: TabProps) => (
    <PlacesTab
        {...props}
        about="Choose a place of the app. Each has its own colors, and the parts that Discord draws it with."
        places={AppPlaces}
    />
)

/** What is the same wherever it is: buttons, switches, fields. */
export const ControlsTab = (props: TabProps) => (
    <PlacesTab
        {...props}
        about="Buttons, switches, and the other things that look the same all over the app."
        places={Controls}
    />
)
