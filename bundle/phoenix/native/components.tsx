import { forwardRef, useContext, useEffect, useState } from 'react'
import { semanticColor } from '../discord/tokens'
import { resolveAssetSource } from '../modules/assets'
import { parseColor } from './color'
import {
    nativeEvent,
    ParentDirection,
    pressEvent,
    shared,
    touches,
    useHandle,
} from './parts'
import { directionOf, flattenStyle, leafProps, viewProps } from './style'
import { useLightTheme } from './theme'
import { View } from './view'
import type { AnyProps } from './parts'
import type { Direction, Props, StyleInput } from './style'

/**
 * The parts of React Native that pages are made of, built from Phoenix's own kinds of views.
 *
 * Each one takes the props a page gives the React Native part of the same name, and turns them into a Phoenix view.
 * The larger ones have a file of their own.
 */

export { TextInput } from './input'
export { FlashList, FlatList, SectionList, VirtualizedList } from './lists'
export { RefreshControl, ScrollView } from './scroll'
export { Text } from './text'
export { ParentDirection, pressEvent, View }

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
    const node = useHandle(ref)

    const uri = source?.uri
    const { onLoadStart, onLoad, onError, onLoadEnd } = props
    // biome-ignore lint/correctness/useExhaustiveDependencies: Once for each picture
    useEffect(() => {
        if (uri) onLoadStart?.(nativeEvent())
    }, [uri])

    const image = leafProps(style, parent)
    image.width ??= source?.width ?? props.width
    image.height ??= source?.height ?? props.height
    // biome-ignore lint/performance/noDelete: A size without a value has to be no prop at all
    if (image.width === undefined) delete image.width
    // biome-ignore lint/performance/noDelete: As for the width
    if (image.height === undefined) delete image.height

    const tint = parseColor(style.tintColor ?? props.tintColor)
    if (tint !== undefined) image.tint = tint

    if (typeof props.blurRadius === 'number' && props.blurRadius > 0)
        image.blur = props.blurRadius

    image.scale =
        Scales[(props.resizeMode ?? style.resizeMode) as string] ?? 'fit'

    if (!uri) return <view ref={node} {...image} {...shared(props)} />
    return (
        <image
            ref={node}
            {...image}
            {...shared(props)}
            uri={uri}
            onLoad={
                onLoad || onLoadEnd
                    ? (payload: unknown) => {
                          const size = (payload ?? {}) as AnyProps
                          const { width = 0, height = 0 } = size
                          const shown = { uri, width, height }
                          onLoad?.(nativeEvent({ source: shown }))
                          onLoadEnd?.(nativeEvent())
                      }
                    : undefined
            }
            onError={
                onError || onLoadEnd
                    ? () => {
                          const error = 'The picture could not be loaded'
                          onError?.(nativeEvent({ error }))
                          onLoadEnd?.(nativeEvent())
                      }
                    : undefined
            }
        />
    )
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
function pressing(
    props: Pressing & AnyProps,
    setPressed?: (pressed: boolean) => void,
): AnyProps {
    if (props.disabled) return { accessibilityDisabled: true }

    const { onPress, onLongPress, onPressIn, onPressOut } = props
    const { delayLongPress } = props
    const out: AnyProps = {}
    if (onPress)
        out.onPress = (payload: unknown) => onPress(pressEvent(payload))
    if (onLongPress) {
        out.onLongPress = (payload: unknown) => onLongPress(pressEvent(payload))
        if (typeof delayLongPress === 'number')
            out.longPressDuration = delayLongPress
    }
    if (onPressIn || setPressed)
        out.onPressIn = (payload: unknown) => {
            setPressed?.(true)
            onPressIn?.(pressEvent(payload))
        }
    if (onPressOut || setPressed)
        out.onPressOut = (payload: unknown) => {
            setPressed?.(false)
            onPressOut?.(pressEvent(payload))
        }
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
    const node = useHandle(ref)

    // Only a part that looks different while a finger is on it has to draw again then
    const [pressed, setPressed] = useState(false)
    const follows =
        typeof props.style === 'function' ||
        typeof props.children === 'function'
    const state = {
        pressed: pressed && !props.disabled,
        hovered: false,
        focused: false,
    }
    const style = flattenStyle(
        typeof props.style === 'function' ? props.style(state) : props.style,
    )
    const view = viewProps(style, parent)
    const children =
        typeof props.children === 'function'
            ? props.children(state)
            : props.children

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
                ref={node}
                {...view}
                {...touches(props)}
                {...(props.disabled ? {} : feedback)}
                {...pressing(props, follows ? setPressed : undefined)}
                {...shared(props)}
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

Pressable.displayName = 'Pressable'
TouchableOpacity.displayName = 'TouchableOpacity'
TouchableHighlight.displayName = 'TouchableHighlight'
TouchableWithoutFeedback.displayName = 'TouchableWithoutFeedback'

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
            {...shared(props)}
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
            {...shared(props)}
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
