import { Image } from '../../native/components'
import { colorOf } from './text'

/**
 * Discord's icons as components. In the other client each icon is its own module. Here one function makes the
 * component for an image, see the image modules.
 */

type AnyProps = Record<string, any>

const Sizes: Record<string, number> = {
    xxs: 12,
    xs: 16,
    sm: 18,
    md: 24,
    lg: 32,
    extraSmall10: 10,
    extraSmall: 12,
    small14: 14,
    refreshSmall16: 16,
    small: 16,
    small20: 20,
    medium: 24,
    large: 32,
}

/** The side of an icon for one of Discord's size names, or the number itself. */
export function iconSize(size: unknown, fallback = 24): number {
    if (typeof size === 'number') return size
    return Sizes[size as string] ?? fallback
}

/** The base of every icon component: an image in one color. */
export function BaseIconImage(props: AnyProps) {
    const { source, size, color, style, ...rest } = props
    const side = iconSize(size)

    return (
        <Image
            {...rest}
            source={source}
            style={[
                {
                    width: side,
                    height: side,
                    tintColor: colorOf(color, 'ICON_DEFAULT'),
                },
                style,
            ]}
        />
    )
}

/** Makes the component of the icon with this image number. */
export function iconComponent(name: string, source: number) {
    const Icon = (props: AnyProps) => (
        <BaseIconImage {...props} source={source} />
    )
    Object.defineProperty(Icon, 'name', { value: name })
    Icon.displayName = name
    return Icon
}
