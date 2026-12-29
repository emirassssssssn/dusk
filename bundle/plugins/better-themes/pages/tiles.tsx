import { Design } from '@duskcord/discord/design'
import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { ColorTile } from './kit'
import { useDelayed } from './model'
import { shorten } from './rows'
import { NumberSlider, RowStyle } from './ui'
import { openValue } from './ValueSheet'
import { checkValue } from './values'
import type { Path } from '../language/edit'
import type { NumberKind } from '../language/style-props'
import type { Editor } from './model'

/** Tiles and sliders that show one value of a theme, and change it. */

const ColorKind = { type: 'color' } as const

/** A color of the theme as a tile. A tap asks for another one. */
export function ColorValueTile({
    about,
    editor,
    label,
    name,
    own,
    path,
    words,
}: {
    /** What the sheet says about the color. */
    about?: string
    editor: Editor
    label: string
    name: string
    /** The color without what the theme says here. */
    own?: string
    path: Path
    words?: readonly string[]
}) {
    const info = { kind: ColorKind, own, words }
    const text = editor.get(path, name)
    const { mistake, result } =
        text === undefined
            ? { mistake: undefined, result: undefined }
            : checkValue(editor.theme, text, info)

    return (
        <ColorTile
            about={
                text === undefined
                    ? undefined
                    : mistake
                      ? 'Has a mistake'
                      : shorten(text, 18)
            }
            color={typeof result === 'string' ? result : own}
            isChanged={text !== undefined}
            label={label}
            onPress={() =>
                openValue({
                    ...info,
                    title: label,
                    subtitle: about,
                    text,
                    code: editor.code,
                    theme: editor.theme,
                    onSave: value => editor.set(path, name, value),
                })
            }
        />
    )
}

/**
 * A number of the theme as a slider.
 *
 * The theme changes when the finger stops, as each change draws all of Discord again.
 */
export function ValueSlider({
    editor,
    kind,
    label,
    max,
    min,
    name,
    own,
    path,
    step = 1,
}: {
    editor: Editor
    /** Parts are shown and written as `50%`. */
    kind: NumberKind
    label: string
    /** In what the slider shows, so `150` for 150%. */
    max: number
    min: number
    name: string
    /** What Discord has, in what the slider shows. */
    own: number
    path: Path
    step?: number
}) {
    const unit = kind.isPart ? '%' : ''
    const text = editor.get(path, name)
    const { result } =
        text === undefined
            ? { result: undefined }
            : checkValue(editor.theme, text, { kind })
    const saved =
        typeof result === 'number'
            ? Math.round(result * (kind.isPart ? 100 : 1) * 100) / 100
            : own

    /** Where the finger is, while the theme doesn't know yet. */
    const [moving, setMoving] = useState<number>()
    useEffect(() => setMoving(undefined), [saved])
    const write = useDelayed((value: number) =>
        editor.set(path, name, `${value}${unit}`),
    )

    const value = moving ?? saved
    return (
        <View>
            <NumberSlider
                label={label}
                max={max}
                min={min}
                onChange={next => {
                    const tidy = Math.round(next * 100) / 100
                    setMoving(tidy)
                    write(tidy)
                }}
                step={step}
                text={`${value}${unit}`}
                value={value}
            />
            {text !== undefined && (
                <Pressable
                    accessibilityLabel={`Reset ${label}`}
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() => editor.set(path, name, undefined)}
                    style={[RowStyle, { alignSelf: 'flex-end' }]}
                >
                    <Design.Text color="text-brand" variant="text-sm/semibold">
                        {own > max
                            ? "Back to Discord's"
                            : `Back to ${own}${unit}`}
                    </Design.Text>
                </Pressable>
            )}
        </View>
    )
}

const FactorPattern = /^own\(\)\s*\*\s*(\d+(?:\.\d+)?)$/

/**
 * A number of the theme as a part of what Discord has, such as `own() * 1.2` for 120%.
 *
 * For values that differ from one thing to the next, such as the sizes of all headings.
 */
export function FactorSlider({
    editor,
    label,
    max,
    min,
    name,
    path,
    step = 5,
}: {
    editor: Editor
    label: string
    /** In percent. */
    max: number
    min: number
    name: string
    path: Path
    step?: number
}) {
    const text = editor.get(path, name)
    const factor =
        text === undefined ? undefined : FactorPattern.exec(text.trim())
    const saved = factor ? Math.round(Number(factor[1]) * 100) : 100

    const [moving, setMoving] = useState<number>()
    useEffect(() => setMoving(undefined), [saved])
    const write = useDelayed((value: number) =>
        editor.set(
            path,
            name,
            value === 100 ? undefined : `own() * ${value / 100}`,
        ),
    )

    const value = moving ?? saved
    // Something that somebody wrote by hand, which a slider can't show
    const isOwn = text !== undefined && !factor
    return (
        <View>
            <NumberSlider
                label={label}
                max={max}
                min={min}
                onChange={next => {
                    setMoving(next)
                    write(next)
                }}
                step={step}
                text={isOwn ? shorten(text, 18) : `${value}%`}
                value={value}
            />
            {text !== undefined && (
                <Pressable
                    accessibilityLabel={`Reset ${label}`}
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() => editor.set(path, name, undefined)}
                    style={[RowStyle, { alignSelf: 'flex-end' }]}
                >
                    <Design.Text color="text-brand" variant="text-sm/semibold">
                        Back to 100%
                    </Design.Text>
                </Pressable>
            )}
        </View>
    )
}
