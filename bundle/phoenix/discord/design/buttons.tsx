import { createContext, useContext, useState } from 'react'
import {
    ActivityIndicator,
    Image,
    Pressable,
    View,
} from '../../native/components'
import { semanticColor } from '../tokens'
import { Text } from './text'

type AnyProps = Record<string, any>

interface Look {
    background?: string
    text: string
    border?: string
}

const Looks: Record<string, Look> = {
    primary: {
        background: 'CONTROL_PRIMARY_BACKGROUND_DEFAULT',
        text: 'CONTROL_PRIMARY_TEXT_DEFAULT',
    },
    secondary: {
        background: 'CONTROL_SECONDARY_BACKGROUND_DEFAULT',
        text: 'CONTROL_SECONDARY_TEXT_DEFAULT',
        border: 'CONTROL_SECONDARY_BORDER_DEFAULT',
    },
    tertiary: { text: 'TEXT_DEFAULT' },
    destructive: {
        background: 'CONTROL_CRITICAL_PRIMARY_BACKGROUND_DEFAULT',
        text: 'CONTROL_CRITICAL_PRIMARY_TEXT_DEFAULT',
    },
    active: { background: 'STATUS_POSITIVE', text: 'WHITE' },
    expressive: {
        background: 'CONTROL_PRIMARY_BACKGROUND_DEFAULT',
        text: 'CONTROL_PRIMARY_TEXT_DEFAULT',
    },
    'primary-overlay': { background: 'WHITE', text: 'BLACK' },
    'secondary-overlay': {
        background: 'BACKGROUND_MOD_STRONG',
        text: 'TEXT_DEFAULT',
    },
}

const Heights: Record<string, number> = { sm: 32, md: 40, lg: 48 }

/** The corners of a button, as Discord rounds them in the other client. The small one is measured there. */
const Corners: Record<string, number> = { sm: 8, md: 12, lg: 12 }
const Paddings: Record<string, number> = { sm: 12, md: 16, lg: 20 }

/** A button of an alert that Android shows as a dialog. */
export interface DialogButton {
    text: string
    variant?: string
    onPress?: () => unknown
}

/** What an alert that Android shows as a dialog is made of. */
export interface DialogParts {
    /** The props of the alert: its title, its content and its buttons. */
    modal?: AnyProps
    /** The buttons in the order they stand in the alert. */
    buttons: DialogButton[]
}

/**
 * Set around an alert that Android shows as a dialog, as no view of Duskcord is on screen to hang a sheet on. The
 * alert and its buttons then draw nothing. They write what they are into this.
 */
export const DialogContext = createContext<DialogParts | null>(null)

/** What a button of an alert tells the alert it is in. */
export interface AlertHandle {
    close(): void
    /** The user pressed the button with this text, so the alert closes after what the button does. */
    pressed?(button: string): void
    /** The text of the button that works. An alert that shows again is drawn anew, and knows it from here. */
    readonly working?: string
}

export const AlertContext = createContext<AlertHandle | null>(null)

export function Button(props: AnyProps) {
    const {
        text,
        variant = 'primary',
        size = 'md',
        icon,
        iconPosition = 'start',
        renderIcon,
        renderRightIcon,
        loading,
        disabled,
        grow,
        onPress,
        style,
        textStyle,
        cornerRadius,
        accessibilityLabel,
    } = props

    const look = Looks[variant as string] ?? Looks.primary!
    const height = Heights[size as string] ?? 40
    const color = semanticColor(look.text)
    const off = Boolean(disabled || loading)

    const image =
        renderIcon?.() ??
        (typeof icon === 'number' ? (
            <Image
                source={icon}
                style={{ width: 18, height: 18, tintColor: color }}
            />
        ) : (
            (icon ?? null)
        ))

    return (
        <Pressable
            accessibilityLabel={accessibilityLabel ?? text}
            accessibilityRole="button"
            disabled={off}
            onPress={onPress}
            style={[
                {
                    height,
                    paddingHorizontal: Paddings[size as string] ?? 16,
                    borderRadius: cornerRadius ?? Corners[size as string] ?? 12,
                    backgroundColor:
                        look.background && semanticColor(look.background),
                    borderWidth: look.border ? 1 : undefined,
                    borderColor: look.border && semanticColor(look.border),
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    opacity: disabled ? 0.5 : undefined,
                    width: grow ? '100%' : undefined,
                },
                style,
            ]}
        >
            {loading ? (
                <ActivityIndicator color={color} size={18} />
            ) : (
                <>
                    {iconPosition !== 'end' && image}
                    {!!text && (
                        <Text
                            color={color}
                            lineClamp={1}
                            style={textStyle}
                            variant={
                                size === 'lg'
                                    ? 'text-md/semibold'
                                    : 'text-sm/semibold'
                            }
                        >
                            {text}
                        </Text>
                    )}
                    {iconPosition === 'end' && image}
                    {renderRightIcon?.()}
                </>
            )}
        </Pressable>
    )
}

/**
 * A button of an alert. The alert closes after the press. While `onPress` waits for something, the button shows
 * that it works, and the alert closes when the wait ends.
 */
export function AlertActionButton(props: AnyProps) {
    const alert = useContext(AlertContext)
    const dialog = useContext(DialogContext)
    const [busy, setBusy] = useState(false)
    const { onPress, ...rest } = props
    const text = String(props.text ?? '')

    if (dialog) {
        dialog.buttons.push({ text, variant: props.variant, onPress })
        return null
    }

    return (
        <Button
            grow
            size="lg"
            {...rest}
            loading={busy || alert?.working === text || props.loading}
            onPress={() => {
                alert?.pressed?.(text)
                let result: unknown
                try {
                    result = onPress?.()
                } catch (error) {
                    alert?.close()
                    throw error
                }

                if (
                    result &&
                    typeof (result as Promise<unknown>).then === 'function'
                ) {
                    setBusy(true)
                    const done = () => {
                        setBusy(false)
                        alert?.close()
                    }
                    ;(result as Promise<unknown>).then(done, done)
                } else alert?.close()
            }}
        />
    )
}

export function IconButton(props: AnyProps) {
    const {
        icon,
        variant = 'tertiary',
        size = 'md',
        disabled,
        loading,
        onPress,
        label,
        accessibilityLabel,
        style,
    } = props
    const look = Looks[variant as string] ?? Looks.tertiary!
    const side = Heights[size as string] ?? 40
    const color = semanticColor(
        look.text === 'TEXT_DEFAULT' ? 'INTERACTIVE_NORMAL' : look.text,
    )

    return (
        <Pressable
            accessibilityLabel={accessibilityLabel ?? label}
            accessibilityRole="button"
            disabled={disabled || loading}
            hitSlop={8}
            onPress={onPress}
            style={[
                {
                    width: side,
                    height: side,
                    borderRadius: side / 2,
                    backgroundColor:
                        look.background && semanticColor(look.background),
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: disabled ? 0.5 : undefined,
                },
                style,
            ]}
        >
            {loading ? (
                <ActivityIndicator color={color} size={18} />
            ) : typeof icon === 'number' ? (
                <Image
                    source={icon}
                    style={{
                        width: side >= 40 ? 24 : 18,
                        height: side >= 40 ? 24 : 18,
                        tintColor: color,
                    }}
                />
            ) : (
                (icon ?? null)
            )}
        </Pressable>
    )
}

export function ImageButton(props: AnyProps) {
    const {
        image,
        size = 'md',
        disabled,
        onPress,
        style,
        accessibilityLabel,
    } = props
    const side = Heights[size as string] ?? 40

    return (
        <Pressable
            accessibilityLabel={accessibilityLabel}
            accessibilityRole="button"
            disabled={disabled}
            onPress={onPress}
            style={style}
        >
            <Image
                source={image}
                style={{ width: side, height: side, borderRadius: side / 2 }}
            />
        </Pressable>
    )
}

/** A round button that floats above the bottom right corner of its page. */
export function FloatingActionButton(props: AnyProps) {
    const {
        icon,
        onPress,
        disabled,
        positionBottom = 16,
        accessibilityLabel,
    } = props

    return (
        <View
            style={{ position: 'absolute', right: 16, bottom: positionBottom }}
        >
            <Pressable
                accessibilityLabel={accessibilityLabel}
                accessibilityRole="button"
                disabled={disabled}
                onPress={onPress}
                style={{
                    width: 56,
                    height: 56,
                    borderRadius: 28,
                    backgroundColor: semanticColor(
                        'CONTROL_PRIMARY_BACKGROUND_DEFAULT',
                    ),
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: disabled ? 0.5 : undefined,
                }}
            >
                {typeof icon === 'number' ? (
                    <Image
                        source={icon}
                        style={{
                            width: 24,
                            height: 24,
                            tintColor: semanticColor(
                                'CONTROL_PRIMARY_TEXT_DEFAULT',
                            ),
                        }}
                    />
                ) : (
                    (icon ?? null)
                )}
            </Pressable>
        </View>
    )
}
