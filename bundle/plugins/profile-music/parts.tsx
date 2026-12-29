import { Tokens } from '@duskcord/discord/common/tokens'
import { Design } from '@duskcord/discord/design'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
    ActivityIndicator,
    Animated,
    Easing,
    Image,
    Pressable,
    View,
} from 'react-native'
import {
    getMaxLength,
    getMaxStart,
    Limits,
    showLength,
    showSeconds,
    toStep,
} from './song'
import { getIcon } from './ui'
import type { ReactNode } from 'react'
import type { PlayState } from './player'
import type { ShareStatus } from './share'
import type { Clip } from './song'

/** The pieces of the settings pages that Discord has no part for. */

const Fill = {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
} as const

const createStyles = () => {
    const { colors } = Tokens.default
    return Design.createStyles({
        panel: {
            gap: 12,
            padding: 14,
            borderRadius: 20,
            borderWidth: 1,
            borderColor: colors.BORDER_SUBTLE,
            backgroundColor: colors.CARD_BACKGROUND_DEFAULT,
        },
        empty: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            height: 64,
            paddingHorizontal: 14,
            borderRadius: 12,
            borderWidth: 1,
            borderStyle: 'dashed',
            borderColor: colors.TEXT_MUTED,
        },
        tile: {
            flex: 1,
            alignItems: 'center',
            gap: 8,
            paddingVertical: 14,
            paddingHorizontal: 8,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: colors.BORDER_SUBTLE,
            backgroundColor: colors.CARD_BACKGROUND_DEFAULT,
        },
        tileIcon: {
            alignItems: 'center',
            justifyContent: 'center',
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: colors.BACKGROUND_MOD_NORMAL,
        },
        icon: { tintColor: colors.INTERACTIVE_ICON_DEFAULT },
        mutedIcon: { tintColor: colors.TEXT_MUTED },
        bar: { backgroundColor: colors.BACKGROUND_MOD_STRONG },
        chosenBar: { backgroundColor: colors.TEXT_BRAND },
        frame: {
            borderRadius: 8,
            borderWidth: 2,
            borderColor: colors.TEXT_BRAND,
            overflow: 'hidden',
        },
        frameTint: { opacity: 0.14, backgroundColor: colors.TEXT_BRAND },
        grip: {
            position: 'absolute',
            top: '50%',
            width: 3,
            height: 16,
            marginTop: -8,
            borderRadius: 2,
            backgroundColor: colors.TEXT_BRAND,
        },
        playhead: { backgroundColor: colors.INTERACTIVE_ICON_DEFAULT },
        choice: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            padding: 12,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: colors.BORDER_SUBTLE,
            backgroundColor: colors.CARD_BACKGROUND_DEFAULT,
        },
        chosenChoice: { borderColor: colors.TEXT_BRAND },
        ring: {
            alignItems: 'center',
            justifyContent: 'center',
            width: 20,
            height: 20,
            borderRadius: 10,
            borderWidth: 2,
            borderColor: colors.TEXT_MUTED,
        },
        chosenRing: { borderColor: colors.TEXT_BRAND },
        dot: {
            width: 10,
            height: 10,
            borderRadius: 5,
            backgroundColor: colors.TEXT_BRAND,
        },
        on: { backgroundColor: colors.TEXT_FEEDBACK_POSITIVE },
        old: { backgroundColor: colors.TEXT_FEEDBACK_WARNING },
        off: { backgroundColor: colors.TEXT_MUTED },
    })
}
let useStyles: ReturnType<typeof createStyles> | undefined
const usePartStyles = () => (useStyles ??= createStyles())()

/** A small line in capitals above a part of the page. */
export const Caption = ({ children }: { children: string }) => (
    <Design.Text
        color="text-muted"
        style={{ letterSpacing: 0.6 }}
        variant="text-xs/bold"
    >
        {children.toUpperCase()}
    </Design.Text>
)

/// STAGE

const StatusTexts: Record<ShareStatus, string> = {
    on: 'On your profile',
    old: 'Profile is behind',
    off: 'Only you',
    unknown: 'Checking…',
}

/** A dot with a few words about who sees the song. */
function StatusPill({ status }: { status: ShareStatus }) {
    const styles = usePartStyles()
    const dot =
        status === 'on' ? styles.on : status === 'old' ? styles.old : styles.off

    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={[{ width: 8, height: 8, borderRadius: 4 }, dot]} />
            <Design.Text color="text-default" variant="text-xs/semibold">
                {StatusTexts[status]}
            </Design.Text>
        </View>
    )
}

/** The top of the page: the card as it is on the profile. */
export function Stage({
    children,
    note,
    status,
}: {
    /** The card. Nothing while there is no song. */
    children?: ReactNode
    note?: string
    status?: ShareStatus
}) {
    const styles = usePartStyles()

    return (
        <View style={styles.panel}>
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                }}
            >
                <Caption>Your profile song</Caption>
                {status && <StatusPill status={status} />}
            </View>
            {children ?? (
                <View style={styles.empty}>
                    <Image
                        fadeDuration={0}
                        source={getIcon('MusicIcon')}
                        style={[{ width: 24, height: 24 }, styles.mutedIcon]}
                    />
                    <View style={{ flex: 1 }}>
                        <Design.Text
                            color="text-default"
                            variant="text-sm/semibold"
                        >
                            No song yet
                        </Design.Text>
                        <Design.Text
                            color="text-muted"
                            variant="text-xs/medium"
                        >
                            Add one below. It shows above your About Me.
                        </Design.Text>
                    </View>
                </View>
            )}
            {note && (
                <Design.Text color="text-muted" variant="text-xs/medium">
                    {note}
                </Design.Text>
            )}
        </View>
    )
}

/// TILES

export interface Tile {
    icon: string
    label: string
    text: string
    isBusy?: boolean
    /** Looks unavailable. A tap still says why. */
    isDisabled?: boolean
    onPress(): void
}

/** Large buttons next to each other, one for each way to add a song. */
export function Tiles({ tiles }: { tiles: Tile[] }) {
    const styles = usePartStyles()

    return (
        <View style={{ flexDirection: 'row', gap: 10 }}>
            {tiles.map(tile => (
                <Pressable
                    accessibilityHint={tile.text}
                    accessibilityLabel={tile.label}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !!tile.isDisabled }}
                    disabled={tile.isBusy}
                    key={tile.label}
                    onPress={tile.onPress}
                    style={[styles.tile, tile.isDisabled && { opacity: 0.5 }]}
                >
                    <View style={styles.tileIcon}>
                        {tile.isBusy ? (
                            <ActivityIndicator size="small" />
                        ) : (
                            <Image
                                fadeDuration={0}
                                source={getIcon(tile.icon)}
                                style={[{ width: 22, height: 22 }, styles.icon]}
                            />
                        )}
                    </View>
                    <View style={{ alignItems: 'center', gap: 2 }}>
                        <Design.Text
                            color="text-default"
                            lineClamp={1}
                            variant="text-sm/semibold"
                        >
                            {tile.label}
                        </Design.Text>
                        <Design.Text
                            color="text-muted"
                            lineClamp={1}
                            variant="text-xs/medium"
                        >
                            {tile.text}
                        </Design.Text>
                    </View>
                </Pressable>
            ))}
        </View>
    )
}

/// CHOICES

/** One of a few large choices, with a mark on the one that is chosen. */
export function Choice({
    icon,
    isChosen,
    isDisabled,
    label,
    onPress,
    text,
}: {
    icon: string
    isChosen: boolean
    /** Looks unavailable, and a tap does nothing. */
    isDisabled?: boolean
    label: string
    onPress(): void
    text: string
}) {
    const styles = usePartStyles()

    return (
        <Pressable
            accessibilityHint={text}
            accessibilityLabel={label}
            accessibilityRole="radio"
            accessibilityState={{ selected: isChosen, disabled: !!isDisabled }}
            disabled={isDisabled}
            onPress={onPress}
            style={[
                styles.choice,
                isChosen && styles.chosenChoice,
                isDisabled && { opacity: 0.5 },
            ]}
        >
            <View style={styles.tileIcon}>
                <Image
                    fadeDuration={0}
                    source={getIcon(icon)}
                    style={[{ width: 22, height: 22 }, styles.icon]}
                />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
                <Design.Text color="text-default" variant="text-md/semibold">
                    {label}
                </Design.Text>
                <Design.Text color="text-muted" variant="text-xs/medium">
                    {text}
                </Design.Text>
            </View>
            <View style={[styles.ring, isChosen && styles.chosenRing]}>
                {isChosen && <View style={styles.dot} />}
            </View>
        </Pressable>
    )
}

/// TIMELINE

const BarCount = 48
const WaveHeight = 44
/** The part gets a frame that is a bit taller than the bars. */
const FrameHeight = WaveHeight + 12
/** How close to an edge of the part a finger takes that edge. */
const EdgeReach = 16
/** A part that is narrower only moves, as its two edges would be one. */
const MinResize = 56

const clamp = (value: number, min: number, max: number) =>
    Math.min(max, Math.max(min, value))

/** Heights between 0.3 and 1 that are the same each time for the same song. */
export function getWave(key: string, count = BarCount) {
    let seed = 2166136261
    for (let i = 0; i < key.length; i++)
        seed = Math.imul(seed ^ key.charCodeAt(i), 16777619)

    const heights: number[] = []
    for (let i = 0; i < count; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0
        heights.push(0.3 + 0.7 * (((seed >>> 8) & 0xffff) / 0xffff))
    }
    return heights
}

/**
 * How loud the song is at a second of its sound, from 0 to 1. Nothing where
 * it doesn't play.
 *
 * @param total How long the sound is, in seconds.
 */
export function getLoudness(clip: Clip, total: number, second: number) {
    const from = clip.length ? clip.start : 0
    const to = clip.length ? clip.start + clip.length : total
    if (second < from || second > to) return

    let { fadeIn, fadeOut } = clip
    // Two fades that are longer than the part share it
    if (fadeIn + fadeOut > to - from) {
        const share = (to - from) / (fadeIn + fadeOut)
        fadeIn *= share
        fadeOut *= share
    }
    const rise = fadeIn ? clamp((second - from) / fadeIn, 0, 1) : 1
    const fall = fadeOut ? clamp((to - second) / fadeOut, 0, 1) : 1
    return Math.min(rise, fall)
}

/** What a finger holds of the part. */
export interface Grab {
    kind: 'move' | 'start' | 'end'
    /** How many seconds the finger is behind the edge that it moves. */
    offset: number
}

/**
 * What a finger takes when it comes down on the timeline.
 *
 * @param x Where it is, from the left edge of the timeline.
 * @param width How wide the timeline is.
 */
export function getGrab(
    x: number,
    width: number,
    clip: Clip,
    total: number,
): Grab {
    const perPixel = total / width
    const at = x * perPixel
    const from = clip.start
    const to = clip.start + clip.length

    const canResize = (to - from) / perPixel >= MinResize
    if (canResize && Math.abs(x - to / perPixel) <= EdgeReach)
        return { kind: 'end', offset: at - to }
    if (canResize && Math.abs(x - from / perPixel) <= EdgeReach)
        return { kind: 'start', offset: at - from }
    if (at >= from && at <= to) return { kind: 'move', offset: at - from }
    // A tap next to the part brings its middle there
    return { kind: 'move', offset: clip.length / 2 }
}

/** What the part becomes when the finger is at this place. */
export function dragTo(
    grab: Grab,
    x: number,
    width: number,
    clip: Clip,
    total: number,
): Partial<Clip> {
    const at = clamp(x, 0, width) * (total / width) - grab.offset
    const end = clip.start + clip.length

    if (grab.kind === 'end')
        return {
            length: clamp(
                toStep(at - clip.start),
                Limits.minLength,
                getMaxLength(total, clip.start),
            ),
        }
    if (grab.kind === 'start') {
        const start = clamp(toStep(at), 0, end - Limits.minLength)
        return { start, length: end - start }
    }
    return { start: clamp(toStep(at), 0, getMaxStart(total, clip.length)) }
}

/** A line that shows where the song is while it plays. */
function Playhead({
    state,
    total,
    width,
}: {
    state: PlayState
    total: number
    width: number
}) {
    const styles = usePartStyles()
    const [x] = useState(() => new Animated.Value(0))
    const { status, played, since, length, offset } = state
    const isShown =
        width > 0 &&
        total > 0 &&
        length > 0 &&
        (status === 'playing' || status === 'paused')

    useEffect(() => {
        if (!isShown) return
        const perMs = width / (total * 1000)
        const place = (time: number) => Math.min(width, time * perMs)
        if (status === 'paused') return x.setValue(place(offset + played))

        const done = Math.min(length, played + Date.now() - since)
        x.setValue(place(offset + done))
        const run = Animated.timing(x, {
            toValue: place(offset + length),
            duration: Math.max(0, length - done),
            easing: Easing.linear,
            useNativeDriver: true,
        })
        run.start()
        return () => run.stop()
    }, [isShown, status, played, since, length, offset, total, width, x])

    if (!isShown) return null
    return (
        <Animated.View
            pointerEvents="none"
            style={[
                {
                    position: 'absolute',
                    left: -1,
                    top: 0,
                    bottom: 0,
                    width: 2,
                    borderRadius: 1,
                    transform: [{ translateX: x }],
                },
                styles.playhead,
            ]}
        />
    )
}

/**
 * The sound as a row of bars, with the part that plays in a frame.
 *
 * A finger moves the frame, or one of its edges. The ends of the part get
 * lower where the sound fades. The bars stand for time, not for the real sound.
 */
export function Timeline({
    clip,
    onChange,
    songKey,
    state,
    total,
}: {
    clip: Clip
    /** Nothing if the part can't be moved, such as a song that plays as a whole. */
    onChange?(change: Partial<Clip>): void
    songKey: string
    /** What the player does with the song. */
    state: PlayState
    /** How long the sound is, in seconds. */
    total: number
}) {
    const styles = usePartStyles()
    const wave = useMemo(() => getWave(songKey), [songKey])
    const [width, setWidth] = useState(0)

    const isPart = clip.length > 0
    const from = isPart ? clip.start : 0
    const to = isPart ? clip.start + clip.length : total
    const canMove = isPart && !!onChange && width > 0

    const latest = useRef({ clip, onChange, total, width })
    latest.current = { clip, onChange, total, width }
    const drag = useRef<{ grab: Grab; x: number; page: number }>(undefined)

    function moveTo(x: number) {
        const own = drag.current
        const { clip, onChange, total, width } = latest.current
        if (own && clip.length > 0 && width > 0)
            onChange?.(dragTo(own.grab, x, width, clip, total))
    }
    const letGo = () => {
        drag.current = undefined
    }

    const left = width ? (from / total) * width : 0
    const frameWidth = width ? Math.max(6, ((to - from) / total) * width) : 0
    return (
        <View style={{ gap: 6 }}>
            <View
                onLayout={event => setWidth(event.nativeEvent.layout.width)}
                style={{ height: FrameHeight, justifyContent: 'center' }}
            >
                <View
                    pointerEvents="none"
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 2,
                        height: WaveHeight,
                    }}
                >
                    {wave.map((height, i) => {
                        const second = ((i + 0.5) / BarCount) * total
                        const loudness = getLoudness(clip, total, second)
                        const size =
                            loudness === undefined
                                ? height * 0.5
                                : height * (0.25 + 0.75 * loudness)
                        return (
                            <View
                                key={i}
                                style={[
                                    {
                                        flex: 1,
                                        height: Math.max(3, WaveHeight * size),
                                        borderRadius: 2,
                                    },
                                    loudness === undefined
                                        ? styles.bar
                                        : styles.chosenBar,
                                ]}
                            />
                        )
                    })}
                </View>
                {isPart && width > 0 && (
                    <View
                        pointerEvents="none"
                        style={[
                            {
                                position: 'absolute',
                                top: 0,
                                bottom: 0,
                                left: Math.min(left, width - frameWidth),
                                width: frameWidth,
                            },
                            styles.frame,
                        ]}
                    >
                        <View style={[Fill, styles.frameTint]} />
                        {frameWidth >= MinResize && (
                            <>
                                <View style={[styles.grip, { left: 3 }]} />
                                <View style={[styles.grip, { right: 3 }]} />
                            </>
                        )}
                    </View>
                )}
                <Playhead state={state} total={total} width={width} />
                {canMove && (
                    <View
                        accessibilityHint="Drag to move the part. Drag an edge to make it longer or shorter."
                        accessibilityLabel="The part that plays"
                        onMoveShouldSetResponder={() => true}
                        onResponderGrant={event => {
                            const { locationX, pageX } = event.nativeEvent
                            const { clip, total, width } = latest.current
                            drag.current = {
                                grab: getGrab(locationX, width, clip, total),
                                x: locationX,
                                page: pageX,
                            }
                            moveTo(locationX)
                            // Keeps the page from scrolling while the part moves
                            return true
                        }}
                        onResponderMove={event => {
                            const own = drag.current
                            if (own)
                                moveTo(
                                    own.x + event.nativeEvent.pageX - own.page,
                                )
                        }}
                        onResponderRelease={letGo}
                        onResponderTerminate={letGo}
                        onResponderTerminationRequest={() => false}
                        onStartShouldSetResponder={() => true}
                        style={Fill}
                    />
                )}
            </View>
            <View
                accessibilityLabel={`Plays from ${showSeconds(from)} to ${showSeconds(to)}`}
                accessible
                style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                }}
            >
                <Design.Text color="text-muted" variant="text-xs/medium">
                    0:00
                </Design.Text>
                <Design.Text color="text-default" variant="text-xs/semibold">
                    {`${showSeconds(from)} – ${showSeconds(to)} · ${showLength(to - from)}`}
                </Design.Text>
                <Design.Text color="text-muted" variant="text-xs/medium">
                    {showSeconds(total)}
                </Design.Text>
            </View>
        </View>
    )
}

/// NOTES

/** Short facts with an icon each, in one quiet box. */
export function Facts({ facts }: { facts: { icon: string; text: string }[] }) {
    const styles = usePartStyles()

    return (
        <View style={styles.panel}>
            <Caption>Good to know</Caption>
            {facts.map(fact => (
                <View
                    key={fact.icon}
                    style={{
                        flexDirection: 'row',
                        alignItems: 'flex-start',
                        gap: 10,
                    }}
                >
                    <Image
                        fadeDuration={0}
                        source={getIcon(fact.icon)}
                        style={[
                            { width: 16, height: 16, marginTop: 1 },
                            styles.mutedIcon,
                        ]}
                    />
                    <View style={{ flex: 1 }}>
                        <Design.Text
                            color="text-muted"
                            variant="text-sm/medium"
                        >
                            {fact.text}
                        </Design.Text>
                    </View>
                </View>
            ))}
        </View>
    )
}
