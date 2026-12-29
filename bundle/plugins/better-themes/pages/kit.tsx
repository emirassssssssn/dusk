import { getAssetIdByName } from '@duskcord/assets'
import { Tokens } from '@duskcord/discord/common/tokens'
import { Design } from '@duskcord/discord/design'
import { Children, useMemo } from 'react'
import { Image, Pressable, ScrollView, View } from 'react-native'
import { useLatest } from './model'
import type { ReactNode } from 'react'
import type { StyleProp, ViewStyle } from 'react-native'

/**
 * The look of the pages: cards, tiles, pills, and buttons.
 *
 * All of it is made of plain views, which a phone draws much faster than Discord's rows.
 * The colors are Discord's, so the pages always fit to the theme that is on.
 */

const createKitStyles = () => {
    const { colors } = Tokens.default
    return Design.createStyles({
        card: {
            borderRadius: 16,
            borderWidth: 1,
            borderColor: colors.BORDER_SUBTLE,
            backgroundColor: colors.CARD_BACKGROUND_DEFAULT,
            overflow: 'hidden',
        },
        padded: { padding: 16, gap: 12 },
        chosen: { borderWidth: 2, borderColor: colors.TEXT_BRAND },
        soft: { backgroundColor: colors.BACKGROUND_MOD_SUBTLE },
        line: { borderColor: colors.BORDER_SUBTLE },
        icon: { tintColor: colors.INTERACTIVE_ICON_DEFAULT },

        brand: { backgroundColor: colors.CONTROL_PRIMARY_BACKGROUND_DEFAULT },
        onBrand: { color: colors.CONTROL_PRIMARY_TEXT_DEFAULT },
        onBrandIcon: { tintColor: colors.CONTROL_PRIMARY_TEXT_DEFAULT },
        onBrandDot: { backgroundColor: colors.CONTROL_PRIMARY_TEXT_DEFAULT },

        accent: { backgroundColor: colors.MENTION_BACKGROUND },
        accentText: { color: colors.TEXT_BRAND },
        accentIcon: { tintColor: colors.TEXT_BRAND },
        neutral: { backgroundColor: colors.BACKGROUND_MOD_NORMAL },
        neutralText: { color: colors.TEXT_DEFAULT },
        neutralIcon: { tintColor: colors.ICON_DEFAULT },
        positive: { backgroundColor: colors.BACKGROUND_FEEDBACK_POSITIVE },
        positiveText: { color: colors.TEXT_FEEDBACK_POSITIVE },
        positiveIcon: { tintColor: colors.TEXT_FEEDBACK_POSITIVE },
        warning: { backgroundColor: colors.BACKGROUND_FEEDBACK_WARNING },
        warningText: { color: colors.TEXT_FEEDBACK_WARNING },
        warningIcon: { tintColor: colors.TEXT_FEEDBACK_WARNING },
        danger: { backgroundColor: colors.BACKGROUND_FEEDBACK_CRITICAL },
        dangerText: { color: colors.TEXT_FEEDBACK_CRITICAL },
        dangerIcon: { tintColor: colors.TEXT_FEEDBACK_CRITICAL },
    })
}
let useKitStyles: ReturnType<typeof createKitStyles> | undefined

/** The styles of the kit, in the colors that Discord has right now. */
export const useKit = () => (useKitStyles ??= createKitStyles())()

/** What a part is about, which gives it its colors. */
export type Tone = 'accent' | 'neutral' | 'positive' | 'warning' | 'danger'

const Row: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 12 }
const Pressed: ViewStyle = { opacity: 0.6 }
const Faded: ViewStyle = { opacity: 0.4 }

/// SMALL PARTS

/** One of Discord's icons, in any size and color. */
export function Icon({
    color,
    name,
    size = 20,
    tone,
}: {
    /** Wins over the tone. */
    color?: string
    name: string
    size?: number
    tone?: Tone | 'onBrand'
}) {
    const styles = useKit()
    const source = getAssetIdByName(name, 'png') ?? getAssetIdByName(name)
    const box = { width: size, height: size }
    // A version of Discord without this icon still has its place
    if (source === undefined) return <View style={box} />
    return (
        <Image
            resizeMode="contain"
            source={source}
            style={[
                box,
                color
                    ? { tintColor: color }
                    : tone
                      ? styles[`${tone}Icon`]
                      : styles.icon,
            ]}
        />
    )
}

/** An icon on a soft square. */
export function IconBadge({
    name,
    size = 40,
    tone = 'accent',
}: {
    name: string
    size?: number
    tone?: Tone
}) {
    const styles = useKit()
    return (
        <View
            style={[
                {
                    width: size,
                    height: size,
                    borderRadius: 12,
                    alignItems: 'center',
                    justifyContent: 'center',
                },
                styles[tone],
            ]}
        >
            <Icon name={name} size={Math.round(size * 0.55)} tone={tone} />
        </View>
    )
}

/** A word or two on a round label. */
export function Pill({
    text,
    tone = 'neutral',
}: {
    text: string
    tone?: Tone
}) {
    const styles = useKit()
    return (
        <View
            style={[
                {
                    paddingHorizontal: 8,
                    paddingVertical: 2,
                    borderRadius: 999,
                    alignSelf: 'flex-start',
                },
                styles[tone],
            ]}
        >
            <Design.Text
                lineClamp={1}
                style={styles[`${tone}Text`]}
                variant="text-xs/semibold"
            >
                {text}
            </Design.Text>
        </View>
    )
}

/** The name of what comes below it. */
export const SectionTitle = ({
    about,
    children,
    title,
}: {
    about?: string
    /** Something at the end of the line, such as a button. */
    children?: ReactNode
    title: string
}) => (
    <View style={{ gap: 2 }}>
        <View style={[Row, { justifyContent: 'space-between' }]}>
            <Design.Text
                color="text-muted"
                style={{ textTransform: 'uppercase', letterSpacing: 0.6 }}
                variant="text-xs/semibold"
            >
                {title}
            </Design.Text>
            {children}
        </View>
        {about && (
            <Design.Text color="text-muted" variant="text-sm/medium">
                {about}
            </Design.Text>
        )}
    </View>
)

/** A title with what belongs to it. */
export const Section = ({
    about,
    action,
    children,
    title,
}: {
    about?: string
    action?: ReactNode
    children: ReactNode
    title: string
}) => (
    <View style={{ gap: 12 }}>
        <SectionTitle about={about} title={title}>
            {action}
        </SectionTitle>
        {children}
    </View>
)

/// CARDS

export function Card({
    children,
    isChosen,
    isPlain,
    style,
}: {
    children: ReactNode
    /** Has the border of what is chosen. */
    isChosen?: boolean
    /** Without the space around what is inside. */
    isPlain?: boolean
    style?: StyleProp<ViewStyle>
}) {
    const styles = useKit()
    return (
        <View
            style={[
                styles.card,
                !isPlain && styles.padded,
                isChosen && styles.chosen,
                style,
            ]}
        >
            {children}
        </View>
    )
}

/** Something that the user should know, with what they can do about it. */
export function Banner({
    actions = [],
    icon,
    text,
    title,
    tone = 'accent',
}: {
    actions?: { text: string; onPress(): void }[]
    icon: string
    text: string
    title: string
    tone?: Tone
}) {
    return (
        <Card>
            <View style={[Row, { alignItems: 'flex-start' }]}>
                <IconBadge name={icon} tone={tone} />
                <View style={{ flex: 1, gap: 2 }}>
                    <Design.Text color="text-strong" variant="text-md/semibold">
                        {title}
                    </Design.Text>
                    <Design.Text color="text-muted" variant="text-sm/medium">
                        {text}
                    </Design.Text>
                </View>
            </View>
            {actions.length > 0 && (
                <View style={Row}>
                    {actions.map(({ onPress, text }, i) => (
                        <View key={text} style={{ flex: 1 }}>
                            <Design.Button
                                onPress={onPress}
                                size="sm"
                                text={text}
                                variant={i ? 'secondary' : 'primary'}
                            />
                        </View>
                    ))}
                </View>
            )}
        </Card>
    )
}

/// THINGS TO TAP

/**
 * Parts next to each other, in rows that are all as wide.
 *
 * A row that isn't full keeps the width of its parts.
 */
export function Grid({
    children,
    columns = 2,
    gap = 12,
}: {
    children: ReactNode
    columns?: number
    gap?: number
}) {
    const cells = Children.toArray(children)
    const rows: ReactNode[][] = []
    for (let i = 0; i < cells.length; i += columns)
        rows.push(cells.slice(i, i + columns))

    return (
        <View style={{ gap }}>
            {rows.map((row, i) => (
                <View key={i} style={{ flexDirection: 'row', gap }}>
                    {Array.from({ length: columns }, (_, at) => (
                        <View key={at} style={{ flex: 1 }}>
                            {row[at]}
                        </View>
                    ))}
                </View>
            ))}
        </View>
    )
}

interface TileProps {
    about?: string
    icon: string
    /** A word at the top right, such as how much a theme changes. */
    note?: string
    onPress(): void
    title: string
    tone?: Tone
}

/** A card to tap, with an icon. Only drawn again if it looks different. */
export function Tile({ about, icon, note, onPress, title, tone }: TileProps) {
    const styles = useKit()
    const press = useLatest(onPress)
    return useMemo(
        () => (
            <Pressable
                accessibilityLabel={title}
                accessibilityRole="button"
                onPress={press}
                style={({ pressed }) => [
                    styles.card,
                    { padding: 14, gap: 10, minHeight: 112, flex: 1 },
                    pressed && Pressed,
                ]}
            >
                <View
                    style={[
                        Row,
                        {
                            justifyContent: 'space-between',
                            alignItems: 'flex-start',
                        },
                    ]}
                >
                    <IconBadge name={icon} tone={tone} />
                    {note !== undefined && <Pill text={note} tone="accent" />}
                </View>
                <View style={{ gap: 2 }}>
                    <Design.Text
                        color="text-strong"
                        lineClamp={1}
                        variant="text-md/semibold"
                    >
                        {title}
                    </Design.Text>
                    {about !== undefined && (
                        <Design.Text
                            color="text-muted"
                            lineClamp={2}
                            variant="text-xs/medium"
                        >
                            {about}
                        </Design.Text>
                    )}
                </View>
            </Pressable>
        ),
        [about, icon, note, press, styles, title, tone],
    )
}

/** A round button with only an icon. */
export function IconButton({
    disabled,
    icon,
    label,
    onPress,
    size = 36,
}: {
    disabled?: boolean
    icon: string
    /** What it does, for people who can't see the icon. */
    label: string
    onPress(): void
    size?: number
}) {
    const styles = useKit()
    const press = useLatest(onPress)
    return useMemo(
        () => (
            <Pressable
                accessibilityLabel={label}
                accessibilityRole="button"
                accessibilityState={{ disabled: !!disabled }}
                disabled={disabled}
                hitSlop={6}
                onPress={press}
                style={({ pressed }) => [
                    {
                        width: size,
                        height: size,
                        borderRadius: 999,
                        alignItems: 'center',
                        justifyContent: 'center',
                    },
                    styles.soft,
                    disabled && Faded,
                    pressed && Pressed,
                ]}
            >
                <Icon name={icon} size={Math.round(size * 0.5)} />
            </Pressable>
        ),
        [disabled, icon, label, press, size, styles],
    )
}

/**
 * The parts of a page to choose from, in one line that can be moved sideways.
 *
 * @param props `names` and `onPress` have to be the same each time.
 */
export function Tabs({
    chosen,
    icons,
    marked,
    names,
    onPress,
}: {
    chosen: string
    icons?: Readonly<Record<string, string>>
    /** The ones with a dot, which says that something in them is changed. */
    marked?: readonly string[]
    names: readonly string[]
    onPress(name: string): void
}) {
    const styles = useKit()
    const dots = marked?.join('\n')
    return useMemo(
        () => (
            <View>
                <ScrollView
                    contentContainerStyle={{ gap: 8 }}
                    horizontal
                    keyboardShouldPersistTaps="handled"
                    showsHorizontalScrollIndicator={false}
                >
                    {names.map(name => {
                        const isChosen = name === chosen
                        return (
                            <Pressable
                                accessibilityHint={
                                    dots?.split('\n').includes(name)
                                        ? 'Changed by this theme'
                                        : undefined
                                }
                                accessibilityLabel={name}
                                accessibilityRole="tab"
                                accessibilityState={{ selected: isChosen }}
                                key={name}
                                onPress={() => onPress(name)}
                                style={[
                                    Row,
                                    {
                                        gap: 6,
                                        paddingHorizontal: 14,
                                        paddingVertical: 8,
                                        borderRadius: 999,
                                    },
                                    isChosen ? styles.brand : styles.soft,
                                ]}
                            >
                                {icons?.[name] && (
                                    <Icon
                                        name={icons[name]}
                                        size={16}
                                        tone={isChosen ? 'onBrand' : undefined}
                                    />
                                )}
                                <Design.Text
                                    color="text-default"
                                    style={
                                        isChosen ? styles.onBrand : undefined
                                    }
                                    variant="text-sm/semibold"
                                >
                                    {name}
                                </Design.Text>
                                {dots?.split('\n').includes(name) && (
                                    <View
                                        style={[
                                            {
                                                width: 6,
                                                height: 6,
                                                borderRadius: 3,
                                            },
                                            isChosen
                                                ? styles.onBrandDot
                                                : styles.brand,
                                        ]}
                                    />
                                )}
                            </Pressable>
                        )
                    })}
                </ScrollView>
            </View>
        ),
        [chosen, dots, icons, names, onPress, styles],
    )
}

/// CHOICES

/** A color to tap, with what it is for. */
export function ColorTile({
    about,
    color,
    isChanged,
    label,
    onPress,
}: {
    /** In place of the color as text. */
    about?: string
    /** Nothing for one that Discord doesn't have. */
    color?: string
    /** The theme has its own color here. */
    isChanged?: boolean
    label: string
    onPress(): void
}) {
    const styles = useKit()
    const press = useLatest(onPress)
    return useMemo(
        () => (
            <Pressable
                accessibilityLabel={label}
                accessibilityRole="button"
                onPress={press}
                style={({ pressed }) => [
                    styles.card,
                    isChanged && styles.chosen,
                    { flex: 1 },
                    pressed && Pressed,
                ]}
            >
                <View
                    style={[
                        {
                            height: 48,
                            backgroundColor: color ?? 'transparent',
                            borderBottomWidth: 1,
                        },
                        styles.line,
                    ]}
                />
                <View style={{ paddingHorizontal: 10, paddingVertical: 8 }}>
                    <Design.Text
                        color="text-strong"
                        lineClamp={1}
                        variant="text-sm/semibold"
                    >
                        {label}
                    </Design.Text>
                    <Design.Text
                        color={isChanged ? 'text-brand' : 'text-muted'}
                        lineClamp={1}
                        variant="text-xs/medium"
                    >
                        {about ?? color ?? 'Not there'}
                    </Design.Text>
                </View>
            </Pressable>
        ),
        [about, color, isChanged, label, press, styles],
    )
}

/** One of a few things to choose from, with a small drawing of what it does. */
export function ChoiceTile({
    about,
    children,
    isChosen,
    label,
    onPress,
    spoken = label,
}: {
    about?: string
    /** The drawing. */
    children?: ReactNode
    isChosen: boolean
    label: string
    onPress(): void
    /** For people who can't see what is around it, such as "Corners: Round". */
    spoken?: string
}) {
    const styles = useKit()
    const press = useLatest(onPress)
    return (
        <Pressable
            accessibilityLabel={spoken}
            accessibilityRole="radio"
            accessibilityState={{ selected: isChosen }}
            onPress={press}
            style={({ pressed }) => [
                styles.card,
                isChosen && styles.chosen,
                {
                    flex: 1,
                    alignItems: 'center',
                    gap: 8,
                    paddingHorizontal: 8,
                    paddingVertical: 12,
                },
                pressed && Pressed,
            ]}
        >
            {children}
            <View style={{ alignItems: 'center' }}>
                <Design.Text
                    color={isChosen ? 'text-brand' : 'text-strong'}
                    lineClamp={1}
                    variant="text-sm/semibold"
                >
                    {label}
                </Design.Text>
                {about !== undefined && (
                    <Design.Text
                        color="text-muted"
                        lineClamp={1}
                        variant="text-xs/medium"
                    >
                        {about}
                    </Design.Text>
                )}
            </View>
        </Pressable>
    )
}

/** A line of a card to tap, with an icon in front and an arrow behind. */
export function MenuRow({
    about,
    icon,
    isLast,
    label,
    onPress,
    tone = 'neutral',
    trailing,
}: {
    about?: string
    icon: string
    /** Has no line below it. */
    isLast?: boolean
    label: string
    onPress(): void
    tone?: Tone
    trailing?: string
}) {
    const styles = useKit()
    const press = useLatest(onPress)
    return useMemo(
        () => (
            <Pressable
                accessibilityLabel={label}
                accessibilityRole="button"
                onPress={press}
                style={({ pressed }) => [
                    Row,
                    { paddingHorizontal: 14, paddingVertical: 12 },
                    !isLast && { borderBottomWidth: 1 },
                    styles.line,
                    pressed && Pressed,
                ]}
            >
                <IconBadge name={icon} size={34} tone={tone} />
                <View style={{ flex: 1 }}>
                    <Design.Text
                        color="text-strong"
                        lineClamp={1}
                        style={
                            tone === 'danger' ? styles.dangerText : undefined
                        }
                        variant="text-md/semibold"
                    >
                        {label}
                    </Design.Text>
                    {about !== undefined && (
                        <Design.Text
                            color="text-muted"
                            lineClamp={2}
                            variant="text-xs/medium"
                        >
                            {about}
                        </Design.Text>
                    )}
                </View>
                {trailing !== undefined && (
                    <Pill text={trailing} tone="accent" />
                )}
                <Icon name="ChevronSmallRightIcon" size={18} />
            </Pressable>
        ),
        [about, icon, isLast, label, press, styles, tone, trailing],
    )
}
