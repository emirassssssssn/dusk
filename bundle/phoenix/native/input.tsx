import { forwardRef, useContext, useEffect, useReducer, useRef } from 'react'
import { semanticColor } from '../discord/tokens'
import { focusNode } from '../render/nodes'
import { parseColor } from './color'
import {
    nativeEvent,
    ParentDirection,
    pressEvent,
    shared,
    useHandle,
} from './parts'
import { flattenStyle, textProps } from './style'
import { useLightTheme } from './theme'
import type { Size } from '../render/nodes'
import type { AnyProps } from './parts'
import type { Props } from './style'

const ReturnKeys: Record<string, string> = {
    done: 'done',
    go: 'go',
    next: 'next',
    search: 'search',
    send: 'send',
}

const Keyboards: Record<string, string> = {
    'number-pad': 'number',
    numeric: 'number',
    'decimal-pad': 'decimal',
    'email-address': 'email',
    'phone-pad': 'phone',
    url: 'url',
}

/** Counted from 2^40, so a number here never equals one that Phoenix's core counted. */
let forceCounter = 2 ** 40

/** A page that slides in takes the focus only once it is there, in milliseconds. */
const FocusAfter = 150

interface Selection {
    start: number
    end: number
}

/** A selection as React Native takes it, where the end can be left out. */
function selectionOf(value: unknown): Selection | null {
    const { start, end } = (value ?? {}) as Partial<Selection>
    return typeof start === 'number'
        ? { start, end: typeof end === 'number' ? end : start }
        : null
}

const sameSelection = (a: Selection | null, b: Selection | null) =>
    a?.start === b?.start && a?.end === b?.end

/**
 * What a field shows. Phoenix reports every change. It takes a text from outside only as `forceValue`, because echoing
 * each letter back would fight with the keyboard.
 */
class Field {
    text: string | null = null
    isFocused = false
    /** What is selected, or null if Phoenix didn't tell since the text changed. */
    private selection: Selection | null = null
    /** The selection that the last props asked for. */
    private asked: Selection | null = null
    force: Props | undefined
    redraw = () => {}

    /** Takes the props of a render. */
    take(props: AnyProps) {
        const wanted =
            props.value ?? (this.text === null ? props.defaultValue : undefined)
        const text = wanted === undefined ? undefined : String(wanted)
        const isNew = text !== undefined && text !== (this.text ?? '')

        const asked = selectionOf(props.selection)
        const moves = asked !== null && !sameSelection(asked, this.asked)
        this.asked = asked

        if (isNew) this.put(text, asked)
        else if (moves && !sameSelection(asked, this.selection))
            this.put(this.text ?? '', asked)
        this.text ??= ''
    }

    /** Shows a text, with the cursor at its end if nothing says otherwise. */
    put(text: string, selection: Selection | null) {
        const limit = (place: number) =>
            Math.min(text.length, Math.max(0, place))
        const start = limit(selection?.start ?? text.length)
        const end = limit(selection?.end ?? text.length)

        this.text = text
        this.selection = { start, end }
        this.force = { seq: forceCounter++, text, start, end }
    }

    /** As {@link put}, from outside of a render. */
    show(text: string, selection: Selection | null = null) {
        this.put(text, selection)
        this.redraw()
    }

    typed(text: string) {
        this.text = text
        this.selection = null
    }

    selected(selection: Selection) {
        this.selection = selection
    }
}

/** Phoenix sends the new text as a string, or inside an object as `text` or `value`. */
function textOfChange(payload: unknown): string | undefined {
    if (typeof payload === 'string') return payload
    if (payload && typeof payload === 'object') {
        const { text, value } = payload as { text?: unknown; value?: unknown }
        if (typeof text === 'string') return text
        if (typeof value === 'string') return value
    }
}

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)
const flag = (value: unknown) => (value ? true : undefined)

export const TextInput = forwardRef(function TextInput(props: AnyProps, ref) {
    useLightTheme()
    const parent = useContext(ParentDirection)
    const style = flattenStyle(props.style)
    const input = textProps(style, parent)

    const own = useRef<Field>(null)
    const field = (own.current ??= new Field())
    const [, redraw] = useReducer((count: number) => count + 1, 0)
    field.redraw = redraw
    field.take(props)

    const node = useHandle(ref, () => ({
        clear: () => field.show(''),
        isFocused: () => field.isFocused,
        getNativeRef: () => null,
        setSelection: (start: number, end = start) =>
            field.show(field.text ?? '', { start, end }),
        setNativeProps(changed: AnyProps) {
            const selection = selectionOf(changed?.selection)
            if (typeof changed?.text === 'string')
                field.show(changed.text, selection)
            else if (selection) field.show(field.text ?? '', selection)
        },
        blur() {
            // Only its own focus, as another field can have it by now
            if (field.isFocused) focusNode(node.current, false)
        },
    }))

    // biome-ignore lint/correctness/useExhaustiveDependencies: Once, when the field shows
    useEffect(() => {
        if (!props.autoFocus) return
        const timer = setTimeout(
            () => focusNode(node.current, true),
            FocusAfter,
        )
        return () => clearTimeout(timer)
    }, [])

    input.color ??= semanticColor('TEXT_DEFAULT').resolve()
    input.fontSize ??= 16

    const placeholderColor =
        parseColor(props.placeholderTextColor) ??
        semanticColor('TEXT_MUTED').resolve()

    const { onChangeText, onChange, onSubmitEditing, onFocus, onBlur } = props
    const { onEndEditing, onSelectionChange, onContentSizeChange } = props
    const { onLayout, ...common } = shared(props)
    const edited = () => nativeEvent({ text: field.text ?? '' })

    return (
        <input
            ref={node}
            {...input}
            {...common}
            forceValue={field.force}
            placeholder={text(props.placeholder)}
            placeholderColor={placeholderColor}
            selectionColor={parseColor(props.selectionColor)}
            multiline={flag(props.multiline)}
            secure={flag(props.secureTextEntry)}
            disabled={flag(props.editable === false)}
            caretHidden={flag(props.caretHidden)}
            maxLength={
                typeof props.maxLength === 'number'
                    ? props.maxLength
                    : undefined
            }
            autoCapitalize={text(props.autoCapitalize)}
            autoCorrect={
                typeof props.autoCorrect === 'boolean'
                    ? props.autoCorrect
                    : undefined
            }
            textAlignVertical={text(
                props.textAlignVertical ?? style.textAlignVertical,
            )}
            returnKey={ReturnKeys[props.returnKeyType as string]}
            keyboard={Keyboards[props.keyboardType as string]}
            onLayout={
                onContentSizeChange
                    ? (size: Size) => {
                          onLayout?.(size)
                          const { width, height } = size
                          onContentSizeChange(
                              nativeEvent({ contentSize: { width, height } }),
                          )
                      }
                    : onLayout
            }
            onChangeText={(payload: unknown) => {
                const typed = textOfChange(payload)
                if (typed === undefined) return

                field.typed(typed)
                onChangeText?.(typed)
                onChange?.(edited())
                // A field with a value shows that one again if its owner didn't take the letters
                if (props.value != null) redraw()
            }}
            onSelectionChange={
                onSelectionChange || props.selection
                    ? (payload: unknown) => {
                          const selection = selectionOf(payload)
                          if (!selection) return

                          field.selected(selection)
                          onSelectionChange?.(nativeEvent({ selection }))
                      }
                    : undefined
            }
            onSubmit={
                onSubmitEditing ? () => onSubmitEditing(edited()) : undefined
            }
            onFocus={() => {
                field.isFocused = true
                const { length } = field.text ?? ''
                if (props.selectTextOnFocus && length)
                    field.show(field.text!, { start: 0, end: length })
                onFocus?.(pressEvent())
            }}
            onBlur={() => {
                field.isFocused = false
                onEndEditing?.(edited())
                onBlur?.(pressEvent())
            }}
        />
    )
})
