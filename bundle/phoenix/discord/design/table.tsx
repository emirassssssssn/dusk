import { createContext, useContext, useState } from 'react'
import { Image, pressEvent, Switch } from '../../native/components'
import { findDrawable } from '../../native/drawables'
import { useLightTheme } from '../../native/theme'
import { semanticColor } from '../tokens'
import { Text } from './text'
import type React from 'react'

/**
 * Rows in groups, as Discord's settings have them. They look like the rows of Phoenix's own settings.
 */

type AnyProps = Record<string, any>

const drawable = (name: string) => findDrawable(name)?.uri

/** The color for the texts and icons of the row around. A row that deletes something is red. */
const RowColor = createContext<string>('TEXT_DEFAULT')

function label(
    content: React.ReactNode,
    kind: string,
    color: string,
    lines?: number,
) {
    if (content == null || content === false || content === '') return null
    if (typeof content !== 'string' && typeof content !== 'number')
        return content

    return (
        <Text color={semanticColor(color)} lineClamp={lines} variant={kind}>
            {content}
        </Text>
    )
}

function Arrow() {
    useLightTheme()
    const uri = drawable('ic_mana_chevron_small_right')
    if (!uri) return null

    return (
        <view
            direction="row"
            margin={[8, 0, 8, 0]}
            width={12}
            height={24}
            align="center"
            justify="center"
            clip
        >
            <image
                uri={uri}
                width={12}
                height={24}
                tint={semanticColor('TEXT_MUTED').resolve()}
            />
        </view>
    )
}

function RowIcon(props: AnyProps) {
    const inherited = useContext(RowColor)
    const { source, IconComponent, variant } = props
    const color = semanticColor(
        variant === 'danger' ? 'TEXT_FEEDBACK_CRITICAL' : inherited,
    )

    if (IconComponent) return <IconComponent color={color} size="md" />
    return (
        <Image
            source={source}
            style={{ width: 24, height: 24, tintColor: color }}
        />
    )
}

function TrailingText(props: AnyProps) {
    return (
        <Text
            color={semanticColor('TEXT_SUBTLE')}
            lineClamp={1}
            variant="text-sm/medium"
        >
            {props.text}
        </Text>
    )
}

function Row(props: AnyProps) {
    useLightTheme()
    const {
        subLabel,
        icon,
        trailing,
        arrow,
        onPress,
        disabled,
        variant,
        labelLineClamp,
        subLabelLineClamp,
    } = props
    const color = disabled
        ? 'TEXT_MUTED'
        : variant === 'danger'
          ? 'TEXT_FEEDBACK_CRITICAL'
          : 'TEXT_DEFAULT'
    const press = disabled ? undefined : onPress

    const title = label(props.label, 'text-md/medium', color, labelLineClamp)
    const detail = label(
        subLabel,
        'text-xs/medium',
        color === 'TEXT_DEFAULT' ? 'TEXT_MUTED' : color,
        subLabelLineClamp,
    )
    const shown =
        typeof trailing === 'string' || typeof trailing === 'number' ? (
            <TrailingText text={trailing} />
        ) : (
            trailing
        )

    return (
        <RowColor.Provider value={color}>
            <view direction="column" width="fill" align="stretch">
                {/* The line between two rows. It starts where the texts start. */}
                <view
                    margin={[icon ? 56 : 16, 0, 0, -1]}
                    width="fill"
                    height={1}
                    background={semanticColor('BORDER_SUBTLE').resolve()}
                    align="stretch"
                />
                <view
                    direction="column"
                    width="fill"
                    background={semanticColor(
                        'BACKGROUND_MOD_SUBTLE',
                    ).resolve()}
                    align="stretch"
                    role={press ? 'button' : undefined}
                    activeBackground={press ? 0x12ffffff : undefined}
                    onPress={
                        press
                            ? (payload: unknown) => press(pressEvent(payload))
                            : undefined
                    }
                >
                    <view
                        direction="row"
                        padding={[12, 12, 12, 12]}
                        width="fill"
                        minHeight={56}
                        align="center"
                    >
                        {icon ? (
                            <view
                                direction="row"
                                margin={[4, 4, 16, 4]}
                                align="center"
                            >
                                {icon}
                            </view>
                        ) : null}
                        <view
                            direction="column"
                            margin={[icon ? 0 : 4, 0, 0, 0]}
                            flex={1}
                            align="stretch"
                        >
                            {title}
                            {detail}
                        </view>
                        {shown != null && shown !== false && (
                            <view
                                direction="row"
                                margin={[12, 0, 0, 0]}
                                align="center"
                            >
                                {shown}
                            </view>
                        )}
                        {arrow && press && <Arrow />}
                    </view>
                </view>
            </view>
        </RowColor.Provider>
    )
}

export function TableRowGroup(props: AnyProps) {
    const { title, description, children } = props

    return (
        <view direction="column" width="fill" align="stretch">
            {!!title && (
                <Text
                    accessibilityRole="header"
                    color={semanticColor('TEXT_MUTED')}
                    style={{ marginBottom: 8 }}
                    variant="text-md/medium"
                >
                    {title}
                </Text>
            )}
            <view
                direction="column"
                width="fill"
                align="stretch"
                radius={12}
                clip
                accessibilityNamedByChildren
            >
                {/* Each row draws a line above itself. The first one hides behind the edge of the group. */}
                <view
                    direction="column"
                    width="fill"
                    align="stretch"
                    margin={[0, -1, 0, 0]}
                >
                    {children}
                </view>
            </view>
            {!!description && (
                <Text
                    color={semanticColor('TEXT_MUTED')}
                    style={{ marginTop: 8 }}
                    variant="text-sm/medium"
                >
                    {description}
                </Text>
            )}
        </view>
    )
}

export const TableRow = Object.assign(Row, {
    Arrow,
    Icon: RowIcon,
    Group: TableRowGroup,
    TrailingText,
})

export function TableSwitchRow(props: AnyProps) {
    const { value, onValueChange, disabled, ...rest } = props

    return (
        <Row
            {...rest}
            disabled={disabled}
            onPress={() => onValueChange?.(!value)}
            trailing={
                <Switch
                    disabled={disabled}
                    onValueChange={onValueChange}
                    value={value}
                />
            }
        />
    )
}

/** The ring of a choice, filled when it is the chosen one. */
export function FormRadio(props: AnyProps) {
    useLightTheme()
    const chosen = Boolean(props.selected)
    const uri = chosen ? drawable('ic_mana_circle_check') : undefined

    if (uri)
        return (
            <image
                uri={uri}
                width={24}
                height={24}
                tint={semanticColor(
                    'CONTROL_PRIMARY_BACKGROUND_DEFAULT',
                ).resolve()}
                scale="fit"
            />
        )
    return (
        <view
            width={24}
            height={24}
            radius={12}
            borderWidth={2}
            borderColor={semanticColor(
                chosen ? 'CONTROL_PRIMARY_BACKGROUND_DEFAULT' : 'TEXT_MUTED',
            ).resolve()}
            background={
                chosen
                    ? semanticColor(
                          'CONTROL_PRIMARY_BACKGROUND_DEFAULT',
                      ).resolve()
                    : undefined
            }
        />
    )
}

/** The box of a choice that can be on with others, ticked when it is on. */
function CheckMark(props: { checked: boolean }) {
    useLightTheme()
    const uri = props.checked ? drawable('ic_mana_check') : undefined
    const brand = semanticColor('CONTROL_PRIMARY_BACKGROUND_DEFAULT').resolve()

    return (
        <view
            direction="row"
            width={24}
            height={24}
            radius={6}
            borderWidth={2}
            borderColor={
                props.checked ? brand : semanticColor('TEXT_MUTED').resolve()
            }
            background={props.checked ? brand : undefined}
            align="center"
            justify="center"
        >
            {uri && (
                <image
                    uri={uri}
                    width={16}
                    height={16}
                    tint={0xffffffff}
                    scale="fit"
                />
            )}
        </view>
    )
}

interface RadioState {
    value: unknown
    onChange?(value: unknown): void
}

const RadioGroup = createContext<RadioState | null>(null)

export function TableRadioGroup(props: AnyProps) {
    const { value, defaultValue, onChange, children, ...group } = props
    const [own, setOwn] = useState(defaultValue)
    const controlled = value !== undefined

    const state: RadioState = {
        value: controlled ? value : own,
        onChange(next) {
            if (!controlled) setOwn(next)
            onChange?.(next)
        },
    }

    return (
        <RadioGroup.Provider value={state}>
            <TableRowGroup {...group}>{children}</TableRowGroup>
        </RadioGroup.Provider>
    )
}

export function TableRadioRow(props: AnyProps) {
    const group = useContext(RadioGroup)
    const { value, ...rest } = props
    const chosen = group ? group.value === value : Boolean(props.selected)

    return (
        <Row
            {...rest}
            onPress={() => group?.onChange?.(value)}
            trailing={<FormRadio selected={chosen} />}
        />
    )
}

export function TableCheckboxRow(props: AnyProps) {
    const { checked, value: _value, ...rest } = props
    return <Row {...rest} trailing={<CheckMark checked={Boolean(checked)} />} />
}

/** Discord's switch. */
export function FormSwitch(props: AnyProps) {
    return <Switch {...props} />
}

/** A tick box with a text beside it. */
export function Checkbox(props: AnyProps) {
    const { checked, label: text, description, onToggle } = props

    return (
        // biome-ignore lint/a11y/useSemanticElements: A view of Phoenix, which has no elements of the web
        <view
            direction="row"
            gap={12}
            align="center"
            // biome-ignore lint/a11y/useAriaPropsForRole: Phoenix takes the state as `accessibilityChecked`
            role="checkbox"
            accessibilityChecked={Boolean(checked)}
            pressFeedback="none"
            onPress={onToggle ? () => onToggle(!checked) : undefined}
        >
            <CheckMark checked={Boolean(checked)} />
            {(text || description) && (
                <view direction="column" flex={1} align="stretch">
                    {label(text, 'text-md/medium', 'TEXT_DEFAULT')}
                    {label(description, 'text-sm/normal', 'TEXT_MUTED')}
                </view>
            )}
        </view>
    )
}
