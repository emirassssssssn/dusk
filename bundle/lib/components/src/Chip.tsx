import { Tokens } from '@duskcord/discord/common/tokens'
import { Design } from '@duskcord/discord/design'
import { Pressable, View } from 'react-native'

const { Text } = Design

const Ripple = { borderless: false }

export interface ChipProps {
    label: string
    /** Draws the chip as chosen, such as the filter that is on. */
    isSelected?: boolean
    /** `sm` for a label inside a card. @default 'md' */
    size?: 'sm' | 'md'
    /** Without it, the chip is only a label. */
    onPress?: () => void
    accessibilityLabel?: string
}

/** A small rounded label, such as a tag. One that can be pressed chooses what it says, such as a filter. */
export default function Chip({
    label,
    isSelected = false,
    size = 'md',
    onPress,
    accessibilityLabel,
}: ChipProps) {
    const styles = useChipStyles()
    const style = [
        styles.chip,
        size === 'sm' && styles.small,
        isSelected && styles.selected,
    ]
    const text = (
        <Text
            variant={size === 'sm' ? 'text-xs/semibold' : 'text-sm/semibold'}
            color={
                isSelected
                    ? 'control-primary-text-default'
                    : 'control-secondary-text-default'
            }
            lineClamp={1}
        >
            {label}
        </Text>
    )

    if (!onPress) return <View style={style}>{text}</View>

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel ?? label}
            accessibilityState={{ selected: isSelected }}
            android_ripple={Ripple}
            onPress={onPress}
            style={style}
        >
            {text}
        </Pressable>
    )
}

const useChipStyles = Design.createStyles({
    chip: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 4,
        paddingHorizontal: 12,
        borderRadius: 999,
        overflow: 'hidden',
        borderWidth: 1,
        backgroundColor:
            Tokens.default.colors.CONTROL_SECONDARY_BACKGROUND_DEFAULT,
        borderColor: Tokens.default.colors.CONTROL_SECONDARY_BORDER_DEFAULT,
    },
    small: {
        paddingVertical: 1,
        paddingHorizontal: 8,
    },
    selected: {
        backgroundColor:
            Tokens.default.colors.CONTROL_PRIMARY_BACKGROUND_DEFAULT,
        borderColor: Tokens.default.colors.CONTROL_PRIMARY_BACKGROUND_DEFAULT,
    },
})
