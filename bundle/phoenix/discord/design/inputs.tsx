import { useRef, useState } from 'react'
import {
    TextInput as NativeInput,
    Pressable,
    View,
} from '../../native/components'
import { findDrawable } from '../../native/drawables'
import { useLightTheme } from '../../native/theme'
import { semanticColor } from '../tokens'
import { Text } from './text'

type AnyProps = Record<string, any>

const Heights: Record<string, number> = { sm: 40, md: 48, lg: 56 }

/** Discord's text field: a box with a label above, an icon or a text at each end, and a note below. */
export function TextInput(props: AnyProps) {
    useLightTheme()
    const {
        label,
        description,
        errorMessage,
        status,
        size = 'lg',
        leadingIcon: Leading,
        trailingIcon: Trailing,
        leadingText,
        trailingText,
        isClearable,
        clearable,
        onClear,
        onChange,
        isDisabled,
        editable,
        multiline,
        style,
        value,
        defaultValue,
        ...field
    } = props

    // Kept here too, as the clear button has to know whether there is a text
    const [typed, setTyped] = useState<string>(
        String(value ?? defaultValue ?? ''),
    )
    const shown = value !== undefined ? String(value) : typed
    const cleared = useRef(0)

    const failed = status === 'error' || Boolean(errorMessage)
    const off = Boolean(isDisabled) || editable === false
    const clear = findDrawable('ic_mana_circle_x')?.uri

    return (
        <View
            style={[{ gap: 8, opacity: isDisabled ? 0.5 : undefined }, style]}
        >
            {!!label && (
                <Text color="text-default" variant="text-sm/semibold">
                    {label}
                </Text>
            )}
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: multiline ? 'flex-start' : 'center',
                    gap: 8,
                    minHeight: Heights[size as string] ?? 56,
                    paddingHorizontal: 12,
                    paddingVertical: multiline ? 12 : 0,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: semanticColor(
                        failed ? 'TEXT_FEEDBACK_CRITICAL' : 'BORDER_SUBTLE',
                    ),
                    backgroundColor: semanticColor('BACKGROUND_MOD_SUBTLE'),
                }}
            >
                {Leading && (
                    <Leading color={semanticColor('TEXT_MUTED')} size="sm" />
                )}
                {!!leadingText && (
                    <Text color="text-muted" variant="text-md/medium">
                        {leadingText}
                    </Text>
                )}
                <NativeInput
                    {...field}
                    // A new number makes the field take the empty text after a press on the clear button
                    key={cleared.current}
                    defaultValue={defaultValue}
                    editable={!off}
                    multiline={multiline}
                    onChangeText={(text: string) => {
                        setTyped(text)
                        onChange?.(text)
                    }}
                    style={{
                        flex: 1,
                        fontSize: 16,
                        minHeight: multiline ? 96 : undefined,
                    }}
                    value={value}
                />
                {!!trailingText && (
                    <Text color="text-muted" variant="text-md/medium">
                        {trailingText}
                    </Text>
                )}
                {Trailing && (
                    <Trailing color={semanticColor('TEXT_MUTED')} size="sm" />
                )}
                {(isClearable || clearable) && !!shown && !off && clear && (
                    <Pressable
                        accessibilityRole="button"
                        hitSlop={8}
                        onPress={() => {
                            cleared.current++
                            setTyped('')
                            onChange?.('')
                            onClear?.()
                        }}
                    >
                        <image
                            uri={clear}
                            width={20}
                            height={20}
                            tint={semanticColor('TEXT_MUTED').resolve()}
                            scale="fit"
                        />
                    </Pressable>
                )}
            </View>
            {!!(errorMessage || description) && (
                <Text
                    color={failed ? 'text-feedback-critical' : 'text-muted'}
                    variant="text-xs/normal"
                >
                    {errorMessage || description}
                </Text>
            )}
        </View>
    )
}

export const TextField = TextInput

export function TextArea(props: AnyProps) {
    return <TextInput {...props} multiline />
}

/**
 * A slider that steps. A press on an end moves the value one step, and a press on the bar jumps to that place.
 * Phoenix has a slider of its own, which this layer doesn't draw with yet.
 */
export function Slider(props: AnyProps) {
    useLightTheme()
    const {
        value = 0,
        minimumValue = 0,
        maximumValue = 1,
        step = 0,
        onValueChange,
        onSlidingStart,
        onSlidingComplete,
    } = props
    const { startIcon, endIcon } = props

    const range = maximumValue - minimumValue
    const stride = step > 0 ? step : range / 20
    const steps = Math.max(1, Math.min(40, Math.round(range / stride)))
    const filled =
        range > 0 ? Math.round(((value - minimumValue) / range) * steps) : 0

    const move = (next: number) => {
        const snapped =
            step > 0
                ? Math.round((next - minimumValue) / step) * step + minimumValue
                : next
        const clamped = Math.min(
            maximumValue,
            Math.max(minimumValue, Number(snapped.toFixed(6))),
        )
        if (clamped === value) return

        onSlidingStart?.()
        onValueChange?.(clamped)
        onSlidingComplete?.(clamped)
    }

    const brand = semanticColor('CONTROL_PRIMARY_BACKGROUND_DEFAULT').resolve()
    const rest = semanticColor('BACKGROUND_MOD_STRONG').resolve()

    const end = (sign: number, text: string) => (
        <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => move(value + sign * stride)}
            style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: semanticColor('BACKGROUND_MOD_NORMAL'),
            }}
        >
            <Text color="text-default" variant="text-md/bold">
                {text}
            </Text>
        </Pressable>
    )

    return (
        // biome-ignore lint/a11y/useValidAriaRole: A role of Android, which Phoenix's views take
        <view
            direction="row"
            width="fill"
            gap={8}
            align="center"
            role="adjustable"
        >
            {startIcon}
            {end(-1, '−')}
            <view direction="row" flex={1} height={32} gap={1} align="center">
                {Array.from({ length: steps }, (_, index) => (
                    <view
                        // biome-ignore lint/suspicious/noArrayIndexKey: A step is its place on the bar
                        key={index}
                        flex={1}
                        height={32}
                        direction="row"
                        align="center"
                        pressFeedback="none"
                        onPress={() =>
                            move(minimumValue + ((index + 1) / steps) * range)
                        }
                    >
                        <view
                            width="fill"
                            height={6}
                            radius={3}
                            background={index < filled ? brand : rest}
                        />
                    </view>
                ))}
            </view>
            {end(1, '+')}
            {endIcon}
        </view>
    )
}
