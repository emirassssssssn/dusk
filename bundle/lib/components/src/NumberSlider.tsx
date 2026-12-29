import { Design } from '@duskcord/discord/design'
import { startTransition, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { styles } from './_internal'
import type { ComponentType } from 'react'

export interface NumberSliderProps {
    label: string
    value: number
    min: number
    max: number
    /**
     * Distance between two values that the slider can stop at.
     * @default 1
     */
    step?: number
    /** Makes the text next to the label from the value. Defaults to the number itself. */
    format?(value: number): string
    onChange(value: number): void
    isDisabled?: boolean
}

/**
 * Discord's slider, with a name and the value next to it.
 *
 * Discord 360 renamed what its slider takes to `minValue`, `maxValue` and `onChange`, where older versions have
 * `minimumValue`, `maximumValue` and `onValueChange`. This one gives both sets, and each Discord reads its own.
 */
export default function NumberSlider({
    label,
    value,
    min,
    max,
    step = 1,
    format = String,
    onChange,
    isDisabled,
}: NumberSliderProps) {
    // The slider would jump if it got its own value back while a finger moves it
    const [start, setStart] = useState(value)
    const [shown, setShown] = useState(value)
    const latest = useRef(value)

    useEffect(() => {
        if (value === latest.current) return
        latest.current = value
        setStart(value)
        setShown(value)
    }, [value])

    const Slider = Design.Slider as unknown as ComponentType<
        Record<string, unknown>
    >

    function change(next: unknown) {
        // Older versions hand the slider on to one that can send its whole event
        const given =
            typeof next === 'number'
                ? next
                : (next as { nativeEvent?: { value?: unknown } } | null)
                      ?.nativeEvent?.value
        if (typeof given !== 'number' || !Number.isFinite(given)) return

        const fixed = clamp(given, min, max)
        if (fixed === latest.current) return
        latest.current = fixed
        setShown(fixed)
        // A finger is faster than the drawing, which then skips steps
        startTransition(() => onChange(fixed))
    }

    return (
        <View style={isDisabled && styles.disabled}>
            <View style={row}>
                <Design.Text color="text-default" variant="text-md/medium">
                    {label}
                </Design.Text>
                <Design.Text color="text-muted" variant="text-sm/medium">
                    {format(shown)}
                </Design.Text>
            </View>
            <View style={track}>
                <Slider
                    accessibilityLabel={label}
                    maximumValue={max}
                    maxValue={max}
                    minimumValue={min}
                    minValue={min}
                    onChange={change}
                    onValueChange={change}
                    step={step}
                    value={clamp(start, min, max)}
                />
            </View>
        </View>
    )
}

const clamp = (value: number, min: number, max: number) =>
    Math.min(max, Math.max(min, value))

const row = {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
} as const
const track = { height: 40 } as const
