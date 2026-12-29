import { Design } from '@duskcord/discord/design'
import { useMemo, useState } from 'react'
import { getBlockNames, getValues, removeBlock } from '../language/edit'
import { isPattern } from '../language/match'
import { getColorTables, getPartPaths } from '../runtime'
import { getGroupColors, getPlaceColors, isFileOfPlace } from '../studio/places'
import { Card, Grid, MenuRow, Section } from './kit'
import { getColor, useEditor } from './model'
import { Screen } from './navigation'
import { getFileName, getFolder, PartPage } from './PartsPage'
import { ColorValueTile } from './tiles'
import { Hint } from './ui'
import type { Place } from '../studio/places'
import type { Navigation } from './navigation'

const ColorsPath = [['colors']]

/** The names of all colors that Discord has. The same list while the colors are the same. */
let knownColors: { of: object; names: string[] } | undefined
export function getKnownColors(): string[] {
    const { semantic } = getColorTables()
    if (knownColors?.of !== semantic)
        knownColors = { of: semantic, names: Object.keys(semantic) }
    return knownColors.names
}

/** The files with styles that a theme changes, without patterns. */
export const getChangedFiles = (code: string): string[] =>
    getBlockNames(code, [])
        .flatMap(([section, ...paths]) => (section === 'style' ? paths : []))
        .filter(path => !isPattern(path))

/** How many colors and files of a place a theme changes. */
export function countPlaceChanges(
    place: Place,
    colors: ReadonlySet<string>,
    files: readonly string[],
): number {
    const own = getPlaceColors(place, getKnownColors())
    return (
        own.filter(({ name }) => colors.has(name)).length +
        files.filter(path => isFileOfPlace(place, path)).length
    )
}

/** What a theme changes, to count it for more than one place. */
export const readChanges = (code: string) => ({
    colors: new Set(Object.keys(getValues(code, ColorsPath))),
    files: getChangedFiles(code),
})

/**
 * One place of the app: its colors, and the files of Discord that draw it.
 *
 * The files only show up once they were on the screen, as Discord loads them when it needs them.
 */
export default function PlacePage({
    id,
    nav,
    place,
}: {
    id: string
    nav: Navigation
    place: Place
}) {
    const editor = useEditor(id)
    const [seen, setSeen] = useState(getPartPaths)

    const code = editor?.code ?? ''
    const changed = useMemo(() => getChangedFiles(code), [code])
    const files = useMemo(
        () =>
            [...new Set([...seen, ...changed])].filter(path =>
                isFileOfPlace(place, path),
            ),
        [changed, place, seen],
    )
    if (!editor) return null

    const { theme } = editor
    const known = getKnownColors()
    return (
        <Screen nav={nav} title={place.title}>
            <Hint>{place.about}</Hint>
            {place.groups.map(group => {
                const colors = getGroupColors(group, known)
                if (!colors.length) return null
                return (
                    <Section
                        about={group.about}
                        key={group.title}
                        title={group.title}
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
                )
            })}

            <Section
                about="The files of Discord that draw this place. Each has styles with a background, a border, corners, and more, which you can change one by one."
                title="Its parts"
            >
                {files.length ? (
                    <Card isPlain>
                        {files.map((path, i) => (
                            <MenuRow
                                about={
                                    changed.includes(path)
                                        ? 'Changed by this theme'
                                        : getFolder(path)
                                }
                                icon="GridSquareIcon"
                                isLast={i === files.length - 1}
                                key={path}
                                label={getFileName(path)}
                                onPress={() =>
                                    nav.open(nav => (
                                        <PartPage
                                            id={id}
                                            nav={nav}
                                            path={path}
                                        />
                                    ))
                                }
                            />
                        ))}
                    </Card>
                ) : (
                    <Hint>
                        None of them was on the screen yet. Open this place in
                        Discord once, then come back and look again.
                    </Hint>
                )}
                <Design.Button
                    onPress={() => setSeen(getPartPaths())}
                    size="sm"
                    text="Look again"
                    variant="secondary"
                />
                {changed.some(path => isFileOfPlace(place, path)) && (
                    <Design.Button
                        onPress={() =>
                            editor.edit(code =>
                                changed
                                    .filter(path => isFileOfPlace(place, path))
                                    .reduce(
                                        (next, path) =>
                                            removeBlock(next, [
                                                ['style', path],
                                            ]),
                                        code,
                                    ),
                            )
                        }
                        size="sm"
                        text="Take its parts out of the theme"
                        variant="secondary"
                    />
                )}
            </Section>
        </Screen>
    )
}
