import React, { createContext, Fragment, forwardRef, useContext } from 'react'
import { semanticColor } from '../discord/tokens'
import { parseColor } from './color'
import { ParentDirection, pressEvent, shared, useHandle } from './parts'
import { flattenStyle, textProps, transformText } from './style'
import { useLightTheme } from './theme'
import type { AnyProps } from './parts'
import type { Props, StyleObject } from './style'

/**
 * React Native's text, and texts inside texts.
 *
 * Phoenix shows a text with parts that look different as one view, so the lines break as they do in the other client.
 * Each part is a run of letters with its own color, weight and so on, and it can be pressed by itself.
 */

/** Styles that a text hands to the texts inside it. */
const Inherited = [
    'color',
    'fontSize',
    'fontWeight',
    'fontFamily',
    'fontStyle',
    'lineHeight',
    'letterSpacing',
    'textAlign',
    'textDecorationLine',
    'textTransform',
]

const TextStyle = createContext<StyleObject | null>(null)

/** A component that only draws a text carries this: the props that it gives the text for its own. */
export const AsText = Symbol('duskcord.text')

/** The props for {@link Text} of an element that is a text, or nothing for any other element. */
function textOf(element: React.ReactElement): AnyProps | undefined {
    const { type, props } = element
    if (type === Text) return props as AnyProps
    return (type as { [AsText]?: (props: unknown) => AnyProps })?.[AsText]?.(
        props,
    )
}

/** Whether there is nothing but letters in it: strings, texts that nobody can press, and lists of these. */
export function isOnlyText(node: unknown): boolean {
    if (Array.isArray(node)) return node.every(isOnlyText)
    if (!React.isValidElement(node)) return true

    const props =
        node.type === Fragment ? (node.props as AnyProps) : textOf(node)
    return (
        props !== undefined &&
        !props.onPress &&
        !props.onLongPress &&
        isOnlyText(props.children)
    )
}

/** A run of letters that look the same. */
interface Piece {
    text: string
    /** What its own styles say, on top of those of the whole text. */
    style: StyleObject | null
    onPress?: (event: unknown) => void
    onLongPress?: (event: unknown) => void
}

/** Adds letters. Strings next to each other are one run, as in `{count} files`. */
function add(text: string, around: Omit<Piece, 'text'>, pieces: Piece[]) {
    const last = pieces[pieces.length - 1]
    if (
        last &&
        last.style === around.style &&
        last.onPress === around.onPress &&
        last.onLongPress === around.onLongPress
    )
        last.text += text
    else if (text) pieces.push({ ...around, text })
}

/** Collects the letters of strings and of texts inside texts. Returns false when something else is in between. */
function collect(
    children: React.ReactNode,
    around: Omit<Piece, 'text'>,
    pieces: Piece[],
): boolean {
    let plain = true

    React.Children.forEach(children, child => {
        if (child == null || typeof child === 'boolean') return

        if (typeof child === 'string' || typeof child === 'number') {
            add(String(child), around, pieces)
            return
        }
        if (!React.isValidElement(child)) {
            plain = false
            return
        }
        if (child.type === Fragment) {
            const { children: inner } = child.props as AnyProps
            if (!collect(inner, around, pieces)) plain = false
            return
        }

        const props = textOf(child)
        if (!props) {
            plain = false
            return
        }

        const own = flattenStyle(props.style)
        const inner: Omit<Piece, 'text'> = {
            style: { ...around.style, ...own },
            onPress: props.onPress ?? around.onPress,
            onLongPress: props.onLongPress ?? around.onLongPress,
        }
        if (!collect(props.children, inner, pieces)) plain = false
    })

    return plain
}

/** The look of a run as Phoenix takes it, with only what differs from the text around it, which [base] tells. */
function look(style: StyleObject, base: Props): Props {
    const out: Props = {}
    const own = textProps(style, 'column')
    const differs = (name: string) =>
        own[name] !== undefined && own[name] !== base[name]

    if (differs('color')) out.color = own.color!
    if (differs('fontWeight')) out.weight = own.fontWeight!
    if (differs('fontSize'))
        // A run has no size of its own. It is larger or smaller than the text.
        out.scale = (own.fontSize as number) / (base.fontSize as number)
    if (differs('fontFamily')) out.code = true
    if (own.italic) out.italic = true
    if (own.underline) out.underline = true
    if (own.strike) out.strike = true

    const background = parseColor(style.backgroundColor)
    if (background !== undefined) {
        out.bg = background
        if (typeof style.borderRadius === 'number')
            out.bgRadius = style.borderRadius
    }
    return out
}

/** What a text with these pieces shows: one look for all of it, or runs of letters. */
function content(pieces: Piece[], style: StyleObject, base: Props): AnyProps {
    const spans: Props[] = []
    const presses: Piece[] = []
    let text = ''
    let same = true

    for (const piece of pieces) {
        const letters = transformText(
            piece.text,
            piece.style?.textTransform ? piece.style : style,
        )
        text += letters

        const span: Props = {
            text: letters,
            ...(piece.style && look(piece.style, base)),
        }
        if (piece.onPress || piece.onLongPress)
            span.link = String(presses.push(piece) - 1)
        if (Object.keys(span).length > 1) same = false

        spans.push(span)
    }
    if (same) return { text }

    const out: AnyProps = { text, spans }
    const pressed = (name: 'onPress' | 'onLongPress') => (payload: unknown) => {
        const { url, link } = (payload ?? {}) as Record<string, unknown>
        presses[Number(url ?? link)]?.[name]?.(pressEvent(payload))
    }
    if (presses.some(piece => piece.onPress))
        out.onLinkPress = pressed('onPress')
    if (presses.some(piece => piece.onLongPress))
        out.onLinkLongPress = pressed('onLongPress')
    return out
}

/** Where a text that is too long is cut. Phoenix cuts it at the end unless told otherwise. */
const Cuts: Record<string, string> = { middle: 'middle', clip: 'clip' }

export const Text: React.ForwardRefExoticComponent<AnyProps> = forwardRef(
    (props: AnyProps, ref) => {
        useLightTheme()
        const parent = useContext(ParentDirection)
        const inherited = useContext(TextStyle)
        const own = flattenStyle(props.style)
        const style = inherited ? { ...inherited, ...own } : own
        const node = useHandle(ref)

        const text = textProps(style, parent)
        text.color ??= semanticColor('TEXT_DEFAULT').resolve()
        text.fontSize ??= 14

        const lines = props.numberOfLines
        if (typeof lines === 'number' && lines > 0) {
            text.maxLines = lines
            const cut = Cuts[props.ellipsizeMode as string]
            if (cut) text.ellipsize = cut
        }
        if (props.selectable) text.selectable = true
        if (props.allowFontScaling === false) text.allowFontScaling = false
        if (typeof props.maxFontSizeMultiplier === 'number')
            text.maxFontSizeMultiplier = props.maxFontSizeMultiplier

        const { onPress, onLongPress } = props
        const press = onPress
            ? (payload: unknown) => onPress(pressEvent(payload))
            : undefined
        const longPress = onLongPress
            ? (payload: unknown) => onLongPress(pressEvent(payload))
            : undefined

        const pieces: Piece[] = []
        if (collect(props.children, { style: null }, pieces))
            return (
                <text
                    ref={node}
                    {...text}
                    {...shared(props)}
                    {...content(pieces, style, text)}
                    onPress={press}
                    onLongPress={longPress}
                />
            )

        // Something that is not text sits between the texts, such as an icon. The pieces go side by side.
        const passed: StyleObject = {}
        for (const name of Inherited)
            if (style[name] !== undefined) passed[name] = style[name]

        const {
            padding,
            margin,
            width,
            height,
            flex,
            gravity,
            background,
            absolute,
            paddingBox,
        } = text
        const box: Props = { direction: 'row', align: 'center' }
        for (const [name, value] of Object.entries({
            padding,
            margin,
            width,
            height,
            flex,
            gravity,
            background,
            absolute,
            paddingBox,
        }))
            if (value !== undefined) box[name] = value

        return (
            <TextStyle.Provider value={passed}>
                <ParentDirection.Provider value="row">
                    <view
                        ref={node}
                        {...box}
                        {...shared(props)}
                        onPress={press}
                        onLongPress={longPress}
                    >
                        {React.Children.map(props.children, child =>
                            typeof child === 'string' ||
                            typeof child === 'number' ? (
                                <Text>{child}</Text>
                            ) : (
                                child
                            ),
                        )}
                    </view>
                </ParentDirection.Provider>
            </TextStyle.Provider>
        )
    },
)

Text.displayName = 'Text'
