import { ChoiceTile, Grid } from '../kit'
import type { ReactNode } from 'react'
import type { Path } from '../../language/edit'
import type { Editor } from '../model'

export interface Choice {
    label: string
    about?: string
    /** What the theme says for it. Nothing is what Discord has. */
    value: string | undefined
    /**
     * A small drawing of what it does.
     *
     * A function, as the lists of choices are made while the plugin loads, and nothing can be drawn then.
     */
    draw?(): ReactNode
}

const tidy = (text: string | undefined) => text?.replace(/\s+/g, ' ').trim()

/**
 * A few values to choose from, as tiles.
 *
 * None is chosen if the theme has a value that isn't among them.
 */
export const ValueChoice = ({
    choices,
    columns = 3,
    editor,
    group,
    name,
    path,
}: {
    choices: readonly Choice[]
    columns?: number
    editor: Editor
    /** What the choice is about, as the same word can be in more than one. */
    group: string
    name: string
    path: Path
}) => {
    const current = tidy(editor.get(path, name))
    return (
        <Grid columns={columns} gap={8}>
            {choices.map(({ about, draw, label, value }) => (
                <ChoiceTile
                    about={about}
                    isChosen={current === tidy(value)}
                    key={label}
                    label={label}
                    onPress={() => editor.set(path, name, value)}
                    spoken={`${group}: ${label}`}
                >
                    {draw?.()}
                </ChoiceTile>
            ))}
        </Grid>
    )
}
