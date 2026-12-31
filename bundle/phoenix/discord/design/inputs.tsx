import { useLayoutEffect, useRef, useState } from 'react'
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
 * Discord's slider, drawn with Phoenix's own one.
 *
 * Phoenix's slider counts whole steps from 0. It tells `move` with the step while a finger drags its thumb, and
 * `change` when the finger lets go, or when a step comes without a finger. Under a finger it moves by itself and
 * takes no value from here. So, like React Native's slider, it gets a value only when the value from outside
 * changes.
 *
 * Discord 360 names what its slider takes `minValue`, `maxValue` and `onChange`. Older ones name it `minimumValue`,
 * `maximumValue` and `onValueChange`. This one reads both.
 */
export function Slider(props: AnyProps) {
    useLightTheme()
    const { step = 0, startIcon, endIcon } = props
    const minimum: number = props.minimumValue ?? props.minValue ?? 0
    const maximum: number = props.maximumValue ?? props.maxValue ?? 1

    const range = maximum - minimum
    // Without a step, a hundredth of the range is as fine as a finger gets
    const stride = step > 0 ? step : range / 100
    const steps = range > 0 ? Math.max(1, Math.round(range / stride)) : 1
    const value = Number(props.value)
    const at =
        range > 0 && Number.isFinite(value)
            ? Math.min(
                  steps,
                  Math.max(0, Math.round((value - minimum) / stride)),
              )
            : 0

    /** Where the thumb of Phoenix's slider is. A finger moves it without a word from here. */
    const thumb = useRef(at)

    /**
     * The step that the value from outside asked for last, the step that Phoenix got last, and how many sliders
     * came before this one.
     */
    const [shown, setShown] = useState({ asked: at, sent: at, sliders: 0 })
    if (at !== shown.asked) {
        // A value that only follows the thumb changes nothing in Phoenix
        const moves = at !== thumb.current
        setShown({
            asked: at,
            sent: moves ? at : shown.sent,
            // Phoenix got this step before, and the thumb moved away since. Only a new slider goes back there.
            sliders: shown.sliders + (moves && at === shown.sent ? 1 : 0),
        })
    }

    // The slider that Phoenix shows now has its thumb at the step it got
    // biome-ignore lint/correctness/useExhaustiveDependencies: a new slider starts there too
    useLayoutEffect(() => {
        thumb.current = shown.sent
    }, [shown.sent, shown.sliders])

    const latest = useRef(props)
    latest.current = props
    const sliding = useRef(false)

    /** The step that Phoenix tells, and the value there. */
    const read = (payload: unknown): [number, number] | undefined => {
        const told =
            typeof payload === 'number'
                ? payload
                : (payload as { value?: unknown } | null)?.value
        if (typeof told !== 'number' || !Number.isFinite(told)) return

        const index = Math.min(steps, Math.max(0, Math.round(told)))
        // Steps like 0.1 don't add up to round numbers
        const there = Number((minimum + index * stride).toFixed(6))
        return [index, Math.min(maximum, Math.max(minimum, there))]
    }

    const tell = (index: number, next: number) => {
        if (index === thumb.current) return
        thumb.current = index
        const { onValueChange, onChange } = latest.current
        ;(onValueChange ?? onChange)?.(next)
    }

    const moved = (payload: unknown) => {
        const now = read(payload)
        if (!now) return

        if (!sliding.current) latest.current.onSlidingStart?.(now[1])
        sliding.current = true
        tell(...now)
    }

    const rested = (payload: unknown) => {
        const now = read(payload)
        if (!now) return

        if (!sliding.current) latest.current.onSlidingStart?.(now[1])
        sliding.current = false
        tell(...now)
        latest.current.onSlidingComplete?.(now[1])
    }

    return (
        <view
            direction="row"
            width="fill"
            gap={8}
            align="center"
            opacity={props.disabled ? 0.5 : undefined}
            pointerEvents={props.disabled ? 'none' : undefined}
        >
            {startIcon}
            <slider
                key={shown.sliders}
                flex={1}
                height={40}
                value={shown.sent}
                steps={steps}
                minTrackTint={semanticColor(
                    'CONTROL_PRIMARY_BACKGROUND_DEFAULT',
                ).resolve()}
                maxTrackTint={semanticColor('BACKGROUND_MOD_STRONG').resolve()}
                thumbTint={0xffffffff}
                accessibilityLabel={
                    typeof props.accessibilityLabel === 'string'
                        ? props.accessibilityLabel
                        : undefined
                }
                onMove={moved}
                onChange={rested}
            />
            {endIcon}
        </view>
    )
}
