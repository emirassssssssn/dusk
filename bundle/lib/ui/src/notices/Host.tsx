import { Design } from '@duskcord/discord/design'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
    Animated,
    Image,
    PanResponder,
    Platform,
    Pressable,
    StatusBar,
    StyleSheet,
    Text,
    View,
} from 'react-native'
import { resolveThemeColors } from '../colors'
import { getIconAssetId } from '../icons'
import { t } from '../messages'
import { noticeStore, setNoticeHostReady } from '.'
import { dropLeft, mergeShown } from './store'
import type { TextStyle } from 'react-native'
import type { Notice, NoticeKind, ShownNotice } from './store'

// This part sits next to the root of the app, outside of everything Discord sets up for its own screens.
// So it draws with plain React Native parts only, and reads the colors of the theme by hand.

const EnterMs = 220
const LeaveMs = 160

/** Distances of a swipe that closes a notice. */
const SwipeUp = 24
const SwipeSide = 80

const TopInset =
    Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 54

const KindIcons: Record<NoticeKind, string> = {
    info: 'CircleInformationIcon',
    success: 'CircleCheckIcon',
    warning: 'WarningIcon',
    danger: 'CircleErrorIcon',
}

/** Discord's dark colors, for a theme without one of them. */
const FallbackColors = {
    card: '#242429',
    border: '#2d2d33',
    title: '#dfe0e2',
    body: '#94959c',
    button: '#34343b',
    info: '#5865f2',
    success: '#23a55a',
    warning: '#f0b232',
    danger: '#f23f43',
}

type NoticeColors = typeof FallbackColors

const ColorTokens: Record<keyof NoticeColors, string> = {
    card: 'BACKGROUND_SURFACE_HIGH',
    border: 'BORDER_SUBTLE',
    title: 'TEXT_DEFAULT',
    body: 'TEXT_MUTED',
    button: 'BACKGROUND_MOD_NORMAL',
    info: 'TEXT_LINK',
    success: 'STATUS_POSITIVE',
    warning: 'STATUS_WARNING',
    danger: 'STATUS_DANGER',
}

const getColors = (): NoticeColors =>
    resolveThemeColors(ColorTokens, FallbackColors)

/** Font of one of Discord's kinds of text, without its color. */
function fontOf(variant: string, fallback: TextStyle): TextStyle {
    try {
        const style = (
            Design.TextStyleSheet as Record<string, TextStyle | undefined>
        )[variant]

        if (style)
            return {
                fontFamily: style.fontFamily,
                fontSize: style.fontSize ?? fallback.fontSize,
                lineHeight: style.lineHeight ?? fallback.lineHeight,
                fontWeight: style.fontWeight,
                letterSpacing: style.letterSpacing,
            }
    } catch {}

    return fallback
}

const safely = (run: (() => void) | undefined) => {
    try {
        run?.()
    } catch {}
}

/** Root that already draws notices. A second root of the app, such as a share window, stays empty. */
let activeHost: object | undefined

export function NoticeHost() {
    const [self] = useState(() => ({}))
    const [isActive, setActive] = useState(false)

    useEffect(() => {
        if (activeHost) return

        activeHost = self
        setActive(true)
        setNoticeHostReady(true)

        return () => {
            activeHost = undefined
            setNoticeHostReady(false)
        }
    }, [self])

    return isActive ? <NoticeList /> : null
}

function NoticeList() {
    const visible = useSyncExternalStore(
        noticeStore.subscribe,
        noticeStore.getVisible,
    )
    const [shown, setShown] = useState<ShownNotice[]>([])

    useEffect(() => {
        setShown(previous => mergeShown(previous, visible))
    }, [visible])

    if (!shown.length) return null

    const colors = getColors()

    return (
        <View pointerEvents="box-none" style={styles.list}>
            {shown.map(({ notice, isLeaving }) => (
                <NoticeCard
                    key={notice.id}
                    notice={notice}
                    isLeaving={isLeaving}
                    colors={colors}
                    onLeft={() =>
                        setShown(previous => dropLeft(previous, notice.id))
                    }
                />
            ))}
        </View>
    )
}

function NoticeCard({
    notice,
    isLeaving,
    colors,
    onLeft,
}: {
    notice: Notice
    isLeaving: boolean
    colors: NoticeColors
    onLeft(): void
}) {
    const { id, title, body, kind, buttons, onPress } = notice
    const [progress] = useState(() => new Animated.Value(0))

    // Only a change of direction starts the animation again
    useEffect(() => {
        const animation = Animated.timing(progress, {
            toValue: isLeaving ? 0 : 1,
            duration: isLeaving ? LeaveMs : EnterMs,
            useNativeDriver: true,
        })
        animation.start()

        // Its own timer drops the card, as a stopped animation never says that it ended
        const timer = isLeaving ? setTimeout(onLeft, LeaveMs + 40) : undefined

        return () => {
            animation.stop()
            if (timer !== undefined) clearTimeout(timer)
        }
    }, [isLeaving])

    const dismiss = () => void noticeStore.dismiss(id, 'user')

    const swipe = useMemo(
        () =>
            PanResponder.create({
                onMoveShouldSetPanResponder: (_, { dx, dy }) =>
                    Math.abs(dx) > 8 || Math.abs(dy) > 8,
                onPanResponderRelease: (_, { dx, dy }) => {
                    if (dy < -SwipeUp || Math.abs(dx) > SwipeSide)
                        noticeStore.dismiss(id, 'user')
                },
            }),
        [id],
    )

    const accent = colors[kind]
    const icon = getIconAssetId(notice.icon ?? KindIcons[kind])
    const closeIcon = getIconAssetId('XSmallIcon')

    const content = (
        <>
            <View style={styles.row}>
                {icon === undefined ? (
                    <View style={[styles.dot, { backgroundColor: accent }]} />
                ) : (
                    <Image
                        source={icon}
                        style={[styles.icon, { tintColor: accent }]}
                    />
                )}
                <View style={styles.texts}>
                    <Text
                        numberOfLines={2}
                        style={[
                            fontOf('text-md/semibold', styles.title),
                            { color: colors.title },
                        ]}
                    >
                        {title}
                    </Text>
                    {!!body && (
                        <Text
                            numberOfLines={4}
                            style={[
                                fontOf('text-sm/normal', styles.body),
                                { color: colors.body },
                            ]}
                        >
                            {body}
                        </Text>
                    )}
                </View>
                <Pressable
                    accessibilityLabel={t.dismiss}
                    accessibilityRole="button"
                    hitSlop={12}
                    onPress={dismiss}
                >
                    {closeIcon === undefined ? (
                        <Text style={[styles.close, { color: colors.body }]}>
                            {'\u2715'}
                        </Text>
                    ) : (
                        <Image
                            source={closeIcon}
                            style={[
                                styles.closeIcon,
                                { tintColor: colors.body },
                            ]}
                        />
                    )}
                </Pressable>
            </View>
            {!!buttons?.length && (
                <View style={styles.buttons}>
                    {buttons.slice(0, 2).map((button, index) => (
                        <Pressable
                            // Buttons of one notice never change places
                            key={index}
                            accessibilityRole="button"
                            onPress={() => {
                                safely(button.onPress)
                                if (!button.shouldStayOpen) dismiss()
                            }}
                            style={[
                                styles.button,
                                {
                                    backgroundColor: index
                                        ? colors.button
                                        : accent,
                                },
                            ]}
                        >
                            <Text
                                numberOfLines={1}
                                style={[
                                    fontOf('text-sm/semibold', styles.label),
                                    { color: index ? colors.title : '#ffffff' },
                                ]}
                            >
                                {button.text}
                            </Text>
                        </Pressable>
                    ))}
                </View>
            )}
        </>
    )

    return (
        <Animated.View
            {...swipe.panHandlers}
            pointerEvents={isLeaving ? 'none' : 'auto'}
            style={[
                styles.card,
                {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    opacity: progress,
                    transform: [
                        {
                            translateY: progress.interpolate({
                                inputRange: [0, 1],
                                outputRange: [-16, 0],
                            }),
                        },
                    ],
                },
            ]}
        >
            {onPress ? (
                <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                        safely(onPress)
                        dismiss()
                    }}
                >
                    {content}
                </Pressable>
            ) : (
                content
            )}
        </Animated.View>
    )
}

const styles = StyleSheet.create({
    list: {
        position: 'absolute',
        top: TopInset + 8,
        left: 12,
        right: 12,
        gap: 8,
    },
    card: {
        borderRadius: 16,
        borderWidth: StyleSheet.hairlineWidth,
        padding: 12,
        gap: 12,
        elevation: 6,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 12,
    },
    icon: {
        width: 24,
        height: 24,
    },
    dot: {
        width: 10,
        height: 10,
        borderRadius: 5,
        marginTop: 6,
        marginHorizontal: 7,
    },
    texts: {
        flex: 1,
        gap: 2,
    },
    title: {
        fontSize: 16,
        lineHeight: 20,
        fontWeight: '600',
    },
    body: {
        fontSize: 14,
        lineHeight: 18,
    },
    close: {
        fontSize: 16,
        lineHeight: 20,
    },
    closeIcon: {
        width: 20,
        height: 20,
    },
    buttons: {
        flexDirection: 'row',
        gap: 8,
    },
    button: {
        flex: 1,
        alignItems: 'center',
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 8,
    },
    label: {
        fontSize: 14,
        lineHeight: 18,
        fontWeight: '600',
    },
})
