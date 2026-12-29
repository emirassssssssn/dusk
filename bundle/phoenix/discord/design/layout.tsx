import { View } from '../../native/components'
import { semanticColor } from '../tokens'

type AnyProps = Record<string, any>

/** Puts its children below or beside each other with the same space between them. */
export function Stack(props: AnyProps) {
    const {
        spacing = 8,
        direction = 'vertical',
        align,
        justify,
        style,
        children,
        ...rest
    } = props

    return (
        <View
            {...rest}
            style={[
                {
                    flexDirection:
                        direction === 'horizontal' ? 'row' : 'column',
                    gap: spacing,
                    alignItems: align,
                    justifyContent: justify,
                },
                style,
            ]}
        >
            {children}
        </View>
    )
}

const Borders: Record<string, string> = {
    faint: 'BORDER_SUBTLE',
    subtle: 'BORDER_SUBTLE',
    normal: 'BORDER_NORMAL',
    strong: 'BORDER_STRONG',
}

/** A box with round corners around its children. */
export function Card(props: AnyProps) {
    const {
        variant = 'primary',
        border = 'subtle',
        shadow: _shadow,
        start: _start,
        end: _end,
        style,
        children,
        ...rest
    } = props
    const edge = Borders[border as string]

    return (
        <View
            {...rest}
            style={[
                {
                    padding: 16,
                    borderRadius: 16,
                    backgroundColor:
                        variant === 'transparent'
                            ? undefined
                            : semanticColor('CARD_BACKGROUND_DEFAULT'),
                    borderWidth: edge ? 1 : undefined,
                    borderColor: edge ? semanticColor(edge) : undefined,
                },
                style,
            ]}
        >
            {children}
        </View>
    )
}

/** In Discord this lifts its children above other layers. Phoenix stacks views in the order they come. */
export function LayerScope(props: AnyProps) {
    return props.children ?? null
}
