import { Design } from '@duskcord/discord/design'
import { useMemo, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import {
    fromHsla,
    lighten,
    parseHex,
    saturate,
    toHsla,
} from '../language/color'
import { toName } from '../language/edit'
import { useLatest } from './model'
import {
    Chips,
    closeSheet,
    Hint,
    NumberSlider,
    openSheet,
    RowStyle,
    Sheet,
    Swatch,
    SwatchButtons,
} from './ui'
import {
    checkValue,
    Fonts,
    fromSliderValue,
    getRange,
    getVariableColors,
    showValue,
    toSliderValue,
} from './values'
import type { Hsla } from '../language/color'
import type { CompiledTheme } from '../language/theme'
import type { ValueInfo } from './values'

const SheetKey = 'VALUE'

/** Discord's text fields give everything that they don't know to the one of React Native. */
const CodeKeyboard: object = { autoCapitalize: 'none', autoCorrect: false }
const StartColor = '#5865f2'

/** How light the rows of the grid are, from the top. */
const GridRows = [88, 76, 64, 52, 40, 28, 16]
const GridHues = Array.from({ length: 12 }, (_, i) => i * 30)

/** A gray for each row, and then the same row in every hue. */
const ColorGrid: readonly (readonly string[])[] = GridRows.map((l, row) => [
    fromHsla({
        h: 0,
        s: 0,
        l: Math.round(100 - (row * 100) / (GridRows.length - 1)),
        a: 100,
    }),
    ...GridHues.map(h => fromHsla({ h, s: 82, l, a: 100 })),
])

/** Small steps for a color that is nearly right. */
const Nudges: Readonly<Record<string, (hex: string) => string>> = {
    Lighter: hex => lighten(hex, 0.05),
    Darker: hex => lighten(hex, -0.05),
    'More color': hex => saturate(hex, 0.15),
    'Less color': hex => saturate(hex, -0.15),
}
const NudgeNames = Object.keys(Nudges)

/** The colors that were saved last, as somebody often needs the same one again. */
const recent: string[] = []
const MaxRecent = 10

function addRecent(value: string) {
    const hex = parseHex(value)
    if (!hex) return
    const at = recent.indexOf(hex)
    if (at >= 0) recent.splice(at, 1)
    recent.unshift(hex)
    recent.length = Math.min(recent.length, MaxRecent)
}

export interface ValueSheetProps extends ValueInfo {
    title: string
    subtitle?: string
    /** What the theme says now, if it says something. */
    text: string | undefined
    code: string
    theme: CompiledTheme
    /** @param text Nothing takes the value out of the theme. */
    onSave(text: string | undefined): void
}

/** Asks for one value. Everything that works in the code works here too. */
export const openValue = (props: ValueSheetProps) =>
    openSheet(SheetKey, ValueSheet, props)

function ValueSheet(props: ValueSheetProps) {
    const {
        code,
        kind,
        onSave,
        own,
        subtitle,
        theme,
        title,
        words = [],
    } = props
    const [text, showText] = useState(
        props.text ?? (typeof own === 'string' ? toText(own) : `${own ?? ''}`),
    )
    const { mistake, result } = checkValue(theme, text, props)

    /** What was chosen last, even if it isn't on the screen yet. */
    const latest = useRef(text)
    const setText = useLatest((next: string) => {
        latest.current = next
        showText(next)
    })

    function finish(value: string | undefined) {
        if (value !== undefined && kind.type === 'color') addRecent(value)
        onSave(value)
        closeSheet(SheetKey)
    }

    return (
        <Sheet subtitle={subtitle} title={title}>
            <View style={RowStyle}>
                {kind.type === 'color' && (
                    <Swatch
                        color={typeof result === 'string' ? result : undefined}
                        size={44}
                    />
                )}
                <View style={{ flex: 1 }}>
                    <Design.TextInput
                        {...CodeKeyboard}
                        errorMessage={text ? mistake : undefined}
                        onChange={setText}
                        placeholder={
                            kind.type === 'color' ? StartColor : 'A value'
                        }
                        value={text}
                    />
                </View>
            </View>

            {kind.type === 'color' && (
                <ColorFields
                    code={code}
                    color={typeof result === 'string' ? result : undefined}
                    onChange={setText}
                    theme={theme}
                />
            )}
            {(kind.type === 'number' || kind.type === 'size') && (
                <NumberField
                    onChange={setText}
                    own={own}
                    info={props}
                    value={result}
                />
            )}
            {kind.type === 'word' && (
                <Design.TableRadioGroup
                    onChange={(word: string) => setText(toText(word))}
                    value={typeof result === 'string' ? result : undefined}
                >
                    {kind.words.map(word => (
                        <Design.TableRadioRow
                            key={word}
                            label={word}
                            value={word}
                        />
                    ))}
                </Design.TableRadioGroup>
            )}
            {kind.type === 'font' && (
                <Design.TableRadioGroup
                    onChange={(font: string) => setText(toText(font))}
                    value={typeof result === 'string' ? result : undefined}
                >
                    {Fonts.map(({ about, name }) => (
                        <Design.TableRadioRow
                            key={name}
                            label={name}
                            subLabel={about}
                            value={name}
                        />
                    ))}
                </Design.TableRadioGroup>
            )}

            {words.map(word => (
                <Design.Button
                    key={word}
                    onPress={() => setText(word)}
                    size="sm"
                    text={word}
                    variant={text === word ? 'primary' : 'secondary'}
                />
            ))}
            <Hint>
                {own === undefined
                    ? 'default keeps what Discord has.'
                    : `Discord has ${showValue(own, kind)} here. In a value that is own(), and default keeps it.`}
            </Hint>
            <Design.Button
                disabled={mistake !== undefined}
                onPress={() => finish(latest.current.trim())}
                text="Save"
            />
            {props.text !== undefined && (
                <Design.Button
                    onPress={() => finish(undefined)}
                    text="Take it out of the theme"
                    variant="secondary"
                />
            )}
        </Sheet>
    )
}

/** Words with special letters need quotes, colors don't. */
const toText = (word: string) =>
    word.startsWith('#') || /^-?[\d.]+%?$/.test(word) ? word : toName(word)

function NumberField({
    info: { kind },
    onChange,
    own,
    value,
}: {
    info: ValueInfo
    onChange(text: string): void
    own: unknown
    value: string | number | undefined
}) {
    const ownNumber = typeof own === 'number' ? own : 0
    // The slider shouldn't get another length while it moves
    const [range] = useState(() =>
        getRange(kind, typeof value === 'number' ? value : ownNumber),
    )
    if (!range) return null

    const current =
        toSliderValue(value, range) ??
        toSliderValue(ownNumber, range) ??
        range.min
    return (
        <NumberSlider
            label="Size"
            max={range.max}
            min={range.min}
            onChange={next => onChange(fromSliderValue(next, range))}
            step={range.step}
            text={value === undefined ? '-' : showValue(value, kind)}
            value={current}
        />
    )
}

function ColorFields({
    code,
    color,
    onChange,
    theme,
}: {
    code: string
    color: string | undefined
    onChange(text: string): void
    theme: CompiledTheme
}) {
    // The sliders are the source, as a hex color can't hold every position of them
    const [state, setState] = useState(() => {
        const start = color ?? StartColor
        return { color: start, hsla: toHsla(start) }
    })
    let { hsla } = state
    if (color && color !== state.color) {
        hsla = toHsla(color)
        setState({ color, hsla })
    }

    const variables = useMemo(
        () => getVariableColors(code, theme),
        [code, theme],
    )
    const [used] = useState(() => recent.map(color => ({ name: color, color })))
    const nudge = useLatest((name: string) => {
        const hex = Nudges[name]!(state.color)
        setState({ color: hex, hsla: toHsla(hex) })
        onChange(hex)
    })

    const slider = (
        label: string,
        key: keyof Hsla,
        max: number,
        unit: string,
    ) => (
        <NumberSlider
            label={label}
            max={max}
            min={0}
            onChange={value => {
                const next = { ...hsla, [key]: value }
                const hex = fromHsla(next)
                setState({ color: hex, hsla: next })
                onChange(hex)
            }}
            text={`${Math.round(hsla[key])}${unit}`}
            value={hsla[key]}
        />
    )

    return (
        <>
            {variables.length > 0 && (
                <SwatchButtons colors={variables} onPress={onChange} />
            )}
            {used.length > 0 && (
                <SwatchButtons colors={used} onPress={onChange} />
            )}
            <Grid onPress={onChange} />
            <Chips names={NudgeNames} onPress={nudge} />
            {slider('Color', 'h', 359, '°')}
            {slider('Strength', 's', 100, '%')}
            {slider('Brightness', 'l', 100, '%')}
            {slider('Opacity', 'a', 100, '%')}
        </>
    )
}

/** Many colors to tap. Never drawn again, as it is the same for every color. */
const Grid = ({ onPress }: { onPress(color: string): void }) =>
    useMemo(
        () => (
            <View style={{ gap: 3 }}>
                {ColorGrid.map((row, i) => (
                    <View key={i} style={{ flexDirection: 'row', gap: 3 }}>
                        {row.map(color => (
                            <Pressable
                                accessibilityLabel={color}
                                accessibilityRole="button"
                                key={color}
                                onPress={() => onPress(color)}
                                style={{
                                    flex: 1,
                                    aspectRatio: 1,
                                    borderRadius: 4,
                                    backgroundColor: color,
                                }}
                            />
                        ))}
                    </View>
                ))}
            </View>
        ),
        [onPress],
    )

/// PLAIN TEXT

const TextKey = 'TEXT'

interface TextSheetProps {
    title: string
    about?: string
    text: string
    placeholder: string
    /** @returns What is wrong with the text. */
    check(text: string): string | undefined
    onSave(text: string): void
}

export const openText = (props: TextSheetProps) =>
    openSheet(TextKey, TextSheet, props)

function TextSheet({
    about,
    check,
    onSave,
    placeholder,
    text: start,
    title,
}: TextSheetProps) {
    const [text, setText] = useState(start)
    const mistake = check(text.trim())

    return (
        <Sheet title={title}>
            <Design.TextInput
                {...CodeKeyboard}
                errorMessage={text ? mistake : undefined}
                onChange={setText}
                placeholder={placeholder}
                value={text}
            />
            {about && <Hint>{about}</Hint>}
            <Design.Button
                disabled={mistake !== undefined}
                onPress={() => {
                    onSave(text.trim())
                    closeSheet(TextKey)
                }}
                text="Save"
            />
        </Sheet>
    )
}
