import React, {
    createContext,
    Fragment,
    forwardRef,
    useContext,
    useImperativeHandle,
    useRef,
} from 'react'
import { semanticColor } from '../discord/tokens'
import { resolveAssetSource } from '../modules/assets'
import { parseColor } from './color'
import {
    directionOf,
    flattenStyle,
    leafProps,
    textProps,
    touching,
    transformText,
    viewProps,
    wraps,
} from './style'
import { useLightTheme } from './theme'
import type { Direction, Props, StyleInput, StyleObject } from './style'

/**
 * The parts of React Native that pages are made of, built from Phoenix's own kinds of views.
 *
 * Each one takes the props a page gives the React Native part of the same name, and turns them into a Phoenix view.
 */

type AnyProps = Record<string, any>

/** The direction of the view around a part. A part needs it to place itself across that direction. */
export const ParentDirection = createContext<Direction>('column')

/** What a press hands to its listener in React Native. Nothing in it is real here. */
export function pressEvent(payload?: unknown) {
    return {
        nativeEvent: (payload && typeof payload === 'object'
            ? payload
            : {}) as Record<string, unknown>,
        preventDefault() {},
        stopPropagation() {},
        persist() {},
    }
}

function accessibility(props: AnyProps): Props {
    const out: Props = {}
    const label = props.accessibilityLabel ?? props['aria-label']
    if (typeof label === 'string') out.accessibilityLabel = label
    const id = props.testID ?? props.nativeID
    if (typeof id === 'string') out.accessibilityId = id
    const role = props.accessibilityRole ?? props.role
    if (typeof role === 'string' && role !== 'none') out.role = role
    return out
}

/** React Native takes `pointerEvents` as a style and as a prop of a view. This is the prop. */
function touches(props: AnyProps): Props {
    const value = touching(props.pointerEvents)
    return value ? { pointerEvents: value } : {}
}

/** Calls made on a view from outside. Phoenix can't answer them, so they do nothing or report no size. */
const viewMethods = {
    measure(callback: (...numbers: number[]) => void) {
        callback?.(0, 0, 0, 0, 0, 0)
    },
    measureInWindow(callback: (...numbers: number[]) => void) {
        callback?.(0, 0, 0, 0)
    },
    measureLayout() {},
    setNativeProps() {},
    focus() {},
    blur() {},
}

export const View = forwardRef(function View(props: AnyProps, ref) {
    useLightTheme()
    const parent = useContext(ParentDirection)
    const style = flattenStyle(props.style)
    const view = viewProps(style, parent)

    useImperativeHandle(ref, () => viewMethods, [])

    // A row whose children go on to a next row is another kind of view in Phoenix
    const Kind = wraps(style) ? 'flow' : 'view'

    return (
        <ParentDirection.Provider value={view.direction as Direction}>
            <Kind {...view} {...touches(props)} {...accessibility(props)}>
                {props.children}
            </Kind>
        </ParentDirection.Provider>
    )
})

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

/** Collects the text of strings and of texts inside texts. Returns false when something else is in between. */
function collectText(children: React.ReactNode, parts: string[]): boolean {
    let plain = true

    React.Children.forEach(children, child => {
        if (child == null || typeof child === 'boolean') return

        if (typeof child === 'string' || typeof child === 'number')
            parts.push(String(child))
        else if (
            React.isValidElement(child) &&
            (child.type === Text || child.type === Fragment)
        ) {
            const inner = child.props as AnyProps
            const from = parts.length
            if (!collectText(inner.children, parts)) plain = false

            const transform = flattenStyle(inner.style)
            if (transform.textTransform)
                parts.splice(
                    from,
                    parts.length - from,
                    transformText(parts.slice(from).join(''), transform),
                )
        } else plain = false
    })

    return plain
}

export const Text: React.ForwardRefExoticComponent<AnyProps> = forwardRef(
    (props: AnyProps, ref) => {
        useLightTheme()
        const parent = useContext(ParentDirection)
        const inherited = useContext(TextStyle)
        const own = flattenStyle(props.style)
        const style = inherited ? { ...inherited, ...own } : own

        useImperativeHandle(ref, () => viewMethods, [])

        const text = textProps(style, parent)
        text.color ??= semanticColor('TEXT_DEFAULT').resolve()
        text.fontSize ??= 14

        const lines = props.numberOfLines
        if (typeof lines === 'number' && lines > 0) text.maxLines = lines
        if (props.selectable) text.selectable = true

        const { onPress, onLongPress } = props
        const press = onPress
            ? (payload: unknown) => onPress(pressEvent(payload))
            : undefined
        const longPress = onLongPress
            ? (payload: unknown) => onLongPress(pressEvent(payload))
            : undefined

        const parts: string[] = []

        if (collectText(props.children, parts))
            return (
                <text
                    {...text}
                    {...accessibility(props)}
                    text={transformText(parts.join(''), style)}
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
                        {...box}
                        {...accessibility(props)}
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

const Scales: Record<string, string> = {
    contain: 'fit',
    cover: 'cover',
    stretch: 'stretch',
    center: 'center',
}

export const Image = forwardRef(function Image(props: AnyProps, ref) {
    useLightTheme()
    const parent = useContext(ParentDirection)
    const style = flattenStyle(props.style)
    const source = resolveAssetSource(props.source ?? props.src)

    useImperativeHandle(ref, () => viewMethods, [])

    const image = leafProps(style, parent)
    image.width ??= source?.width ?? props.width
    image.height ??= source?.height ?? props.height
    // biome-ignore lint/performance/noDelete: A size without a value has to be no prop at all
    if (image.width === undefined) delete image.width
    // biome-ignore lint/performance/noDelete: As for the width
    if (image.height === undefined) delete image.height

    const tint = parseColor(style.tintColor ?? props.tintColor)
    if (tint !== undefined) image.tint = tint

    image.scale =
        Scales[(props.resizeMode ?? style.resizeMode) as string] ?? 'fit'

    if (!source?.uri) return <view {...image} {...accessibility(props)} />
    return <image {...image} {...accessibility(props)} uri={source.uri} />
})

export function ImageBackground(props: AnyProps) {
    const { children, style, imageStyle, ...image } = props
    return (
        <View style={style}>
            <Image
                {...image}
                style={[
                    {
                        position: 'absolute',
                        left: 0,
                        top: 0,
                        right: 0,
                        bottom: 0,
                    },
                    imageStyle,
                ]}
            />
            {children}
        </View>
    )
}

interface Pressing {
    onPress?: (event: unknown) => void
    onLongPress?: (event: unknown) => void
    onPressIn?: (event: unknown) => void
    onPressOut?: (event: unknown) => void
    disabled?: boolean | null
}

/** The listeners of a part that can be pressed, or none while it is disabled. */
function pressing(props: Pressing): AnyProps {
    if (props.disabled) return {}

    const { onPress, onLongPress, onPressIn, onPressOut } = props
    const out: AnyProps = {}
    if (onPress)
        out.onPress = (payload: unknown) => onPress(pressEvent(payload))
    if (onLongPress)
        out.onLongPress = (payload: unknown) => onLongPress(pressEvent(payload))
    if (onPressIn)
        out.onPressIn = (payload: unknown) => onPressIn(pressEvent(payload))
    if (onPressOut)
        out.onPressOut = (payload: unknown) => onPressOut(pressEvent(payload))
    if (onPress || onLongPress) out.role = 'button'
    return out
}

function useTouchable(
    props: AnyProps,
    ref: React.Ref<unknown>,
    feedback: Props,
) {
    useLightTheme()
    const parent = useContext(ParentDirection)
    const state = { pressed: false, hovered: false, focused: false }
    const style = flattenStyle(
        typeof props.style === 'function' ? props.style(state) : props.style,
    )
    const view = viewProps(style, parent)
    const children =
        typeof props.children === 'function'
            ? props.children(state)
            : props.children

    useImperativeHandle(ref, () => viewMethods, [])

    const slop = props.hitSlop
    if (typeof slop === 'number') view.hitSlop = slop
    else if (slop && typeof slop === 'object')
        view.hitSlop = Math.max(
            slop.top ?? 0,
            slop.left ?? 0,
            slop.bottom ?? 0,
            slop.right ?? 0,
        )

    return (
        <ParentDirection.Provider value={view.direction as Direction}>
            <view
                {...view}
                {...touches(props)}
                {...(props.disabled ? {} : feedback)}
                {...accessibility(props)}
                {...pressing(props)}
            >
                {children}
            </view>
        </ParentDirection.Provider>
    )
}

export const Pressable = forwardRef((props: AnyProps, ref) =>
    useTouchable(props, ref, {}),
)

export const TouchableOpacity = forwardRef((props: AnyProps, ref) =>
    useTouchable(props, ref, {
        activeOpacity:
            typeof props.activeOpacity === 'number' ? props.activeOpacity : 0.2,
    }),
)

export const TouchableHighlight = forwardRef((props: AnyProps, ref) => {
    const underlay = parseColor(props.underlayColor)
    return useTouchable(
        props,
        ref,
        underlay === undefined ? {} : { activeBackground: underlay },
    )
})

export const TouchableWithoutFeedback = forwardRef((props: AnyProps, ref) =>
    useTouchable(props, ref, { pressFeedback: 'none' }),
)

Text.displayName = 'Text'
Pressable.displayName = 'Pressable'
TouchableOpacity.displayName = 'TouchableOpacity'
TouchableHighlight.displayName = 'TouchableHighlight'
TouchableWithoutFeedback.displayName = 'TouchableWithoutFeedback'

/** Calls that scroll a list from outside. Phoenix scrolls its lists itself, so they do nothing. */
const scrollMethods = {
    ...viewMethods,
    scrollTo() {},
    scrollToEnd() {},
    scrollToOffset() {},
    scrollToIndex() {},
    scrollToItem() {},
    scrollToLocation() {},
    flashScrollIndicators() {},
    getScrollResponder: () => scrollMethods,
    getScrollableNode: () => null,
    getInnerViewNode: () => null,
    recordInteraction() {},
}

export const ScrollView = forwardRef(function ScrollView(props: AnyProps, ref) {
    useLightTheme()
    const parent = useContext(ParentDirection)
    const { horizontal, refreshControl } = props
    const outer = leafProps(flattenStyle(props.style), parent)
    const content = flattenStyle(props.contentContainerStyle)
    const inner = viewProps(
        horizontal ? { flexDirection: 'row', ...content } : content,
        'column',
    )

    useImperativeHandle(ref, () => scrollMethods, [])

    // A list takes the room that is left, unless its style gives it a size
    if (horizontal) outer.width ??= 'fill'
    else {
        outer.width ??= 'fill'
        if (
            outer.height === undefined &&
            outer.flex === undefined &&
            outer.maxHeight === undefined
        )
            outer.flex = 1
        inner.width ??= 'fill'
    }

    const refresh = (refreshControl?.props ?? {}) as AnyProps
    const Kind = horizontal ? 'hscroll' : 'scroll'

    return (
        <Kind
            {...outer}
            {...accessibility(props)}
            keyboardShouldPersistTaps={
                props.keyboardShouldPersistTaps === 'never'
                    ? 'never'
                    : 'handled'
            }
            refreshing={
                refresh.onRefresh ? Boolean(refresh.refreshing) : undefined
            }
            onRefresh={
                refresh.onRefresh ? () => refresh.onRefresh() : undefined
            }
        >
            <ParentDirection.Provider value={inner.direction as Direction}>
                <view {...inner}>{props.children}</view>
            </ParentDirection.Provider>
        </Kind>
    )
})

/** Only carries its props to the list around it. */
export function RefreshControl(_props: AnyProps) {
    return null
}

/** A component, or something already rendered, as the slots of React Native's lists take them. */
function slot(part: unknown): React.ReactNode {
    if (!part) return null
    if (React.isValidElement(part)) return part
    if (typeof part === 'function' || typeof part === 'object')
        return React.createElement(part as React.ComponentType)
    return null
}

function keyOf(
    item: any,
    index: number,
    extract?: (item: any, index: number) => string,
): string {
    if (extract) return String(extract(item, index))
    const key = item?.key ?? item?.id
    return key === undefined ? String(index) : String(key)
}

const separators = { highlight() {}, unhighlight() {}, updateProps() {} }

/**
 * A list that draws every row. React Native's lists only draw the rows on screen, which Duskcord's pages don't
 * need: their lists are short.
 */
export const FlatList = forwardRef(function FlatList(props: AnyProps, ref) {
    const { data, renderItem, ItemSeparatorComponent, numColumns } = props
    const items: unknown[] = data ? Array.from(data) : []

    const columns =
        typeof numColumns === 'number' && numColumns > 1
            ? Math.floor(numColumns)
            : 1
    let rows: React.ReactNode[]

    if (columns === 1)
        rows = items.map((item, index) => (
            <Fragment key={keyOf(item, index, props.keyExtractor)}>
                {index > 0 && slot(ItemSeparatorComponent)}
                {renderItem?.({ item, index, separators })}
            </Fragment>
        ))
    else {
        // Side by side: each line of the list is a row with one cell for each column
        rows = []
        for (let from = 0; from < items.length; from += columns)
            rows.push(
                <View
                    key={keyOf(items[from], from, props.keyExtractor)}
                    style={{ flexDirection: 'row' }}
                >
                    {Array.from({ length: columns }, (_, column) => {
                        const index = from + column
                        return (
                            <View
                                // biome-ignore lint/suspicious/noArrayIndexKey: A cell is its place in the row
                                key={column}
                                style={{ flex: 1 }}
                            >
                                {index < items.length &&
                                    renderItem?.({
                                        item: items[index],
                                        index,
                                        separators,
                                    })}
                            </View>
                        )
                    })}
                </View>,
            )
    }

    return (
        <ScrollView
            ref={ref}
            style={props.style}
            contentContainerStyle={props.contentContainerStyle}
            horizontal={props.horizontal}
            refreshControl={
                props.refreshControl ??
                (props.onRefresh ? (
                    <RefreshControl
                        refreshing={props.refreshing}
                        onRefresh={props.onRefresh}
                    />
                ) : undefined)
            }
            keyboardShouldPersistTaps={props.keyboardShouldPersistTaps}
            testID={props.testID}
        >
            {slot(props.ListHeaderComponent)}
            {items.length ? rows : slot(props.ListEmptyComponent)}
            {slot(props.ListFooterComponent)}
        </ScrollView>
    )
})

export const SectionList = forwardRef(function SectionList(
    props: AnyProps,
    ref,
) {
    const {
        sections = [],
        renderItem,
        renderSectionHeader,
        renderSectionFooter,
        ItemSeparatorComponent,
    } = props

    return (
        <ScrollView
            ref={ref}
            style={props.style}
            contentContainerStyle={props.contentContainerStyle}
            keyboardShouldPersistTaps={props.keyboardShouldPersistTaps}
        >
            {slot(props.ListHeaderComponent)}
            {sections.length
                ? sections.map((section: any, at: number) => (
                      <Fragment key={section.key ?? at}>
                          {renderSectionHeader?.({ section })}
                          {(section.data ?? []).map(
                              (item: unknown, index: number) => (
                                  <Fragment
                                      key={keyOf(
                                          item,
                                          index,
                                          props.keyExtractor,
                                      )}
                                  >
                                      {index > 0 &&
                                          slot(ItemSeparatorComponent)}
                                      {(section.renderItem ?? renderItem)?.({
                                          item,
                                          index,
                                          section,
                                          separators,
                                      })}
                                  </Fragment>
                              ),
                          )}
                          {renderSectionFooter?.({ section })}
                      </Fragment>
                  ))
                : slot(props.ListEmptyComponent)}
            {slot(props.ListFooterComponent)}
        </ScrollView>
    )
})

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

export const TextInput = forwardRef(function TextInput(props: AnyProps, ref) {
    useLightTheme()
    const parent = useContext(ParentDirection)
    const style = flattenStyle(props.style)
    const input = textProps(style, parent)

    // What the field shows. Phoenix reports every change. It takes a text from outside only as `forceValue`, because
    // echoing each letter back would fight with the keyboard.
    const shown = useRef<string | null>(null)
    const force = useRef<Props | undefined>(undefined)

    const wanted =
        props.value ?? (shown.current === null ? props.defaultValue : undefined)
    if (wanted !== undefined && String(wanted) !== (shown.current ?? '')) {
        const text = String(wanted)
        shown.current = text
        force.current = {
            seq: forceCounter++,
            text,
            start: text.length,
            end: text.length,
        }
    }
    shown.current ??= ''

    useImperativeHandle(
        ref,
        () => ({
            ...viewMethods,
            clear() {},
            isFocused: () => false,
            getNativeRef: () => null,
            setSelection() {},
        }),
        [],
    )

    input.color ??= semanticColor('TEXT_DEFAULT').resolve()
    input.fontSize ??= 16

    const placeholderColor =
        parseColor(props.placeholderTextColor) ??
        semanticColor('TEXT_MUTED').resolve()

    const { onChangeText, onChange, onSubmitEditing, onFocus, onBlur } = props

    return (
        <input
            {...input}
            {...accessibility(props)}
            forceValue={force.current}
            placeholder={
                typeof props.placeholder === 'string'
                    ? props.placeholder
                    : undefined
            }
            placeholderColor={placeholderColor}
            multiline={props.multiline ? true : undefined}
            secure={props.secureTextEntry ? true : undefined}
            disabled={props.editable === false ? true : undefined}
            maxLength={
                typeof props.maxLength === 'number'
                    ? props.maxLength
                    : undefined
            }
            autoCapitalize={
                typeof props.autoCapitalize === 'string'
                    ? props.autoCapitalize
                    : undefined
            }
            autoCorrect={
                typeof props.autoCorrect === 'boolean'
                    ? props.autoCorrect
                    : undefined
            }
            returnKey={ReturnKeys[props.returnKeyType as string]}
            keyboard={Keyboards[props.keyboardType as string]}
            onChangeText={(payload: unknown) => {
                const text = textOfChange(payload)
                if (text === undefined) return

                shown.current = text
                onChangeText?.(text)
                onChange?.({ nativeEvent: { text } })
            }}
            onSubmit={
                onSubmitEditing
                    ? () =>
                          onSubmitEditing({
                              nativeEvent: { text: shown.current ?? '' },
                          })
                    : undefined
            }
            onFocus={onFocus ? () => onFocus(pressEvent()) : undefined}
            onBlur={onBlur ? () => onBlur(pressEvent()) : undefined}
        />
    )
})

/** Phoenix sends the new text as a string, or inside an object as `text` or `value`. */
function textOfChange(payload: unknown): string | undefined {
    if (typeof payload === 'string') return payload
    if (payload && typeof payload === 'object') {
        const { text, value } = payload as { text?: unknown; value?: unknown }
        if (typeof text === 'string') return text
        if (typeof value === 'string') return value
    }
}

export function ActivityIndicator(props: AnyProps) {
    useLightTheme()
    const parent = useContext(ParentDirection)
    const side =
        props.size === 'large'
            ? 36
            : typeof props.size === 'number'
              ? props.size
              : 20
    const box = leafProps(flattenStyle(props.style), parent)
    const tint =
        parseColor(props.color) ?? semanticColor('TEXT_MUTED').resolve()

    if (props.animating === false) return null
    return (
        <spinner
            {...box}
            width={box.width ?? side}
            height={box.height ?? side}
            color={tint}
        />
    )
}

/** The switch of Phoenix's own settings rows: a track with a knob that sits left or right. */
export function Switch(props: AnyProps) {
    useLightTheme()
    const on = Boolean(props.value)
    const { onValueChange, disabled } = props
    const off = semanticColor('BORDER_NORMAL').resolve()

    return (
        <view
            direction="row"
            padding={[4, 4, 4, 4]}
            width={56}
            height={28}
            background={on ? 0xff5865f2 : 0x1f000000}
            radius={16}
            borderColor={on ? semanticColor('BORDER_SUBTLE').resolve() : off}
            borderWidth={1}
            pressFeedback="none"
            align="stretch"
            exactHitArea
            opacity={disabled ? 0.5 : undefined}
            // biome-ignore lint/a11y/useAriaPropsForRole: Phoenix takes the state as `accessibilityChecked`
            role="switch"
            accessibilityChecked={on}
            {...accessibility(props)}
            onPress={
                disabled || !onValueChange
                    ? undefined
                    : () => onValueChange(!on)
            }
        >
            <view
                direction="row"
                width={20}
                height={20}
                align="center"
                justify="center"
                background={0xffffffff}
                radius={9999}
                translateX={on ? 28 : 0}
            />
        </view>
    )
}

/** Views without a counterpart in Phoenix that only wrap their children. */
export const SafeAreaView = View
export const KeyboardAvoidingView = View

export function StatusBar(_props: AnyProps) {
    return null
}

Object.assign(StatusBar, {
    setBarStyle() {},
    setBackgroundColor() {},
    setHidden() {},
    setTranslucent() {},
    currentHeight: 0,
})

export { directionOf, type StyleInput }
