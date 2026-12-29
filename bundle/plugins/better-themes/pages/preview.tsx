import { useMemo } from 'react'
import { Text, View } from 'react-native'
import { PaletteColors } from '../language/palette'
import { mergeRules } from '../language/theme'
import { getColor } from './model'
import type { ViewStyle } from 'react-native'
import type { CompiledTheme } from '../language/theme'

/**
 * A small Discord in the look of a theme.
 *
 * It is drawn from the theme alone, so it shows a theme that isn't on, and one that nobody saved yet.
 */

/** What the drawing needs from a theme. A color is missing if this version of Discord doesn't have it. */
export interface Look {
    rail?: string
    side?: string
    chat?: string
    card?: string
    field?: string
    selected?: string
    border?: string
    text?: string
    strong?: string
    muted?: string
    icon?: string
    accent?: string
    onAccent?: string
    link?: string
    mention?: string
    onMention?: string
    positive?: string
    warning?: string
    danger?: string
    /** Corners of cards and buttons. */
    corner: number
    /** Corners of what is a circle in Discord. */
    round: number
    font?: string
    codeFont?: string
}

const Colors = {
    rail: 'BACKGROUND_BASE_LOWEST',
    side: PaletteColors.background,
    chat: 'BACKGROUND_BASE_LOW',
    card: 'CARD_BACKGROUND_DEFAULT',
    field: 'BACKGROUND_SURFACE_HIGH',
    selected: 'BACKGROUND_MOD_NORMAL',
    border: 'BORDER_SUBTLE',
    text: PaletteColors.text,
    strong: 'TEXT_STRONG',
    muted: 'TEXT_MUTED',
    icon: 'INTERACTIVE_ICON_DEFAULT',
    accent: PaletteColors.accent,
    onAccent: 'CONTROL_PRIMARY_TEXT_DEFAULT',
    link: PaletteColors.link,
    mention: 'MENTION_BACKGROUND',
    onMention: 'MENTION_FOREGROUND',
    positive: 'ICON_STATUS_ONLINE',
    warning: 'ICON_STATUS_IDLE',
    danger: 'ICON_STATUS_DND',
} as const

const looks = new WeakMap<CompiledTheme, Look>()

/** The same look for the same theme, so parts that show it aren't drawn again for nothing. */
export function readLook(theme: CompiledTheme): Look {
    let look = looks.get(theme)
    if (look) return look

    look = { corner: readCorner(theme, 'md', 12), round: 999 }
    for (const [key, name] of Object.entries(Colors))
        look[key as keyof typeof Colors] = getColor(theme, name)

    // "*" doesn't change circles, so only their own name counts
    const round = theme.corners.filter(({ pattern }) => pattern === 'round')
    look.round = mergeRules(round, 'round').change?.(999) ?? 999

    // A color for all icons is what most of them have then
    const icons = theme.icons.filter(({ pattern }) => pattern === '*').at(-1)
    const color = icons?.color?.(look.icon)
    if (color && color !== 'none') look.icon = color

    look.font = theme.text.family
    look.codeFont = theme.text.codeFamily
    looks.set(theme, look)
    return look
}

const readCorner = (theme: CompiledTheme, name: string, own: number) =>
    mergeRules(theme.corners, name).change?.(own) ?? own

const Fill: ViewStyle = { flex: 1 }
const Line: ViewStyle = { flexDirection: 'row', alignItems: 'center' }

/** A text as a bar, for where letters would be too small to read. */
const Bar = ({
    color,
    height = 4,
    opacity,
    width,
}: {
    color?: string
    height?: number
    opacity?: number
    width: ViewStyle['width']
}) => (
    <View
        style={{
            width,
            height,
            borderRadius: height / 2,
            backgroundColor: color,
            opacity,
        }}
    />
)

/** Never more round than a circle, whatever the theme says. */
const fit = (corner: number, size: number) => Math.min(corner, size / 2)

/** A picture of a person with the dot that says whether they are there. */
function Avatar({
    color,
    look,
    size,
    status,
}: {
    color?: string
    look: Look
    size: number
    status?: string
}) {
    const dot = Math.round(size * 0.4)
    return (
        <View style={{ width: size, height: size }}>
            <View
                style={{
                    width: size,
                    height: size,
                    borderRadius: fit(look.round, size),
                    backgroundColor: color,
                }}
            />
            {status !== undefined && (
                <View
                    style={{
                        position: 'absolute',
                        right: -1,
                        bottom: -1,
                        width: dot,
                        height: dot,
                        borderRadius: dot / 2,
                        borderWidth: 1,
                        borderColor: look.chat,
                        backgroundColor: status,
                    }}
                />
            )}
        </View>
    )
}

/** The bar with the servers. */
function Rail({ look, size }: { look: Look; size: number }) {
    const gap = Math.round(size / 3)
    return (
        <View
            style={{
                alignItems: 'center',
                gap,
                paddingHorizontal: gap,
                paddingVertical: gap + 2,
                backgroundColor: look.rail,
            }}
        >
            <View
                style={{
                    width: size,
                    height: size,
                    borderRadius: fit(look.corner, size),
                    backgroundColor: look.accent,
                }}
            />
            {[look.selected, look.selected, look.positive].map((color, i) => (
                <View
                    key={i}
                    style={{
                        width: size,
                        height: size,
                        borderRadius: fit(look.round, size),
                        backgroundColor: color,
                    }}
                />
            ))}
        </View>
    )
}

/**
 * The theme as a small picture, for cards and lists.
 *
 * Only bars and dots, as it is drawn for every theme of a list.
 */
export function MiniPreview({
    height = 72,
    look,
    width = 104,
}: {
    height?: number
    look: Look
    width?: ViewStyle['width']
}) {
    return useMemo(
        () => (
            <View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{
                    width,
                    height,
                    flexDirection: 'row',
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: look.border,
                    backgroundColor: look.side,
                    overflow: 'hidden',
                }}
            >
                <Rail look={look} size={9} />
                <View style={[Fill, { gap: 5, padding: 6 }]}>
                    <Bar color={look.strong} width="70%" />
                    <Bar color={look.muted} width="90%" />
                    <View
                        style={{
                            padding: 3,
                            borderRadius: fit(look.corner, 10),
                            backgroundColor: look.selected,
                        }}
                    >
                        <Bar color={look.text} width="60%" />
                    </View>
                    <Bar color={look.muted} width="75%" />
                </View>
                <View
                    style={[
                        Fill,
                        {
                            gap: 5,
                            padding: 6,
                            backgroundColor: look.chat,
                        },
                    ]}
                >
                    <View style={[Line, { gap: 4 }]}>
                        <Avatar color={look.accent} look={look} size={8} />
                        <Bar color={look.strong} width="50%" />
                    </View>
                    <Bar color={look.text} width="95%" />
                    <Bar color={look.link} width="55%" />
                    <View style={[Fill, { justifyContent: 'flex-end' }]}>
                        <View
                            style={{
                                height: 10,
                                borderRadius: fit(look.corner, 10),
                                backgroundColor: look.accent,
                            }}
                        />
                    </View>
                </View>
            </View>
        ),
        [height, look, width],
    )
}

/** The theme as a picture with texts, as big as there is place. */
export function Preview({ look }: { look: Look }) {
    return useMemo(() => {
        const text = (
            color: string | undefined,
            size = 10,
            font = look.font,
        ) => ({
            color,
            fontSize: size,
            lineHeight: size + 4,
            fontFamily: font,
        })
        const channel = (name: string, isChosen = false) => (
            <View
                key={name}
                style={[
                    Line,
                    {
                        gap: 4,
                        paddingHorizontal: 5,
                        paddingVertical: 2,
                        borderRadius: fit(look.corner, 18),
                        backgroundColor: isChosen ? look.selected : undefined,
                    },
                ]}
            >
                <Text style={text(look.icon)}>#</Text>
                <Text
                    numberOfLines={1}
                    style={[
                        text(isChosen ? look.strong : look.muted),
                        { flex: 1 },
                    ]}
                >
                    {name}
                </Text>
            </View>
        )

        return (
            <View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{
                    height: 148,
                    flexDirection: 'row',
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: look.border,
                    backgroundColor: look.side,
                    overflow: 'hidden',
                }}
            >
                <Rail look={look} size={20} />

                <View style={{ width: '30%', gap: 3, padding: 8 }}>
                    <Text
                        numberOfLines={1}
                        style={[text(look.strong, 11), { fontWeight: '700' }]}
                    >
                        Server
                    </Text>
                    {channel('welcome')}
                    {channel('general', true)}
                    {channel('pictures')}
                    <View style={[Fill, { justifyContent: 'flex-end' }]}>
                        <View style={[Line, { gap: 5 }]}>
                            <Avatar
                                color={look.accent}
                                look={look}
                                size={14}
                                status={look.positive}
                            />
                            <Bar color={look.text} width={28} />
                        </View>
                    </View>
                </View>

                <View
                    style={[
                        Fill,
                        { gap: 7, padding: 8, backgroundColor: look.chat },
                    ]}
                >
                    <View style={[Line, { gap: 6, alignItems: 'flex-start' }]}>
                        <Avatar
                            color={look.accent}
                            look={look}
                            size={18}
                            status={look.warning}
                        />
                        <View style={Fill}>
                            <Text
                                numberOfLines={1}
                                style={[
                                    text(look.strong),
                                    { fontWeight: '700' },
                                ]}
                            >
                                Wumpus{' '}
                                <Text style={text(look.muted, 8)}>today</Text>
                            </Text>
                            <Text numberOfLines={2} style={text(look.text)}>
                                Look at{' '}
                                <Text style={{ color: look.link }}>
                                    this link
                                </Text>
                                {', '}
                                <Text
                                    style={{
                                        color: look.onMention,
                                        backgroundColor: look.mention,
                                    }}
                                >
                                    @you
                                </Text>
                            </Text>
                        </View>
                    </View>
                    <View style={[Line, { gap: 6, alignItems: 'flex-start' }]}>
                        <Avatar
                            color={look.link}
                            look={look}
                            size={18}
                            status={look.danger}
                        />
                        <View style={[Fill, { gap: 3 }]}>
                            <Text
                                numberOfLines={1}
                                style={[
                                    text(look.strong),
                                    { fontWeight: '700' },
                                ]}
                            >
                                Clyde
                            </Text>
                            <View
                                style={{
                                    alignSelf: 'flex-start',
                                    paddingHorizontal: 6,
                                    paddingVertical: 2,
                                    borderRadius: fit(look.corner, 18),
                                    borderWidth: 1,
                                    borderColor: look.border,
                                    backgroundColor: look.card,
                                }}
                            >
                                <Text
                                    numberOfLines={1}
                                    style={text(
                                        look.text,
                                        9,
                                        look.codeFont ?? 'monospace',
                                    )}
                                >
                                    a card
                                </Text>
                            </View>
                        </View>
                    </View>
                    <View style={[Fill, { justifyContent: 'flex-end' }]}>
                        <View style={[Line, { gap: 6 }]}>
                            <View
                                style={[
                                    Fill,
                                    {
                                        height: 22,
                                        justifyContent: 'center',
                                        paddingHorizontal: 8,
                                        borderRadius: fit(look.round, 22),
                                        backgroundColor: look.field,
                                    },
                                ]}
                            >
                                <Text
                                    numberOfLines={1}
                                    style={text(look.muted, 9)}
                                >
                                    Message
                                </Text>
                            </View>
                            <View
                                style={{
                                    height: 22,
                                    justifyContent: 'center',
                                    paddingHorizontal: 10,
                                    borderRadius: fit(look.round, 22),
                                    backgroundColor: look.accent,
                                }}
                            >
                                <Text
                                    style={[
                                        text(look.onAccent, 9),
                                        { fontWeight: '700' },
                                    ]}
                                >
                                    Send
                                </Text>
                            </View>
                        </View>
                    </View>
                </View>
            </View>
        )
    }, [look])
}
