import { Tokens } from '@duskcord/discord/common/tokens'
import { Design } from '@duskcord/discord/design'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
    ActivityIndicator,
    Animated,
    Easing,
    Image,
    Linking,
    Pressable,
    View,
} from 'react-native'
import { getPlayer, isTrackOf } from './model'
import { Idle } from './player'
import { forgetFile } from './sources/file'
import { useStarter } from './start'
import { getIcon, toast } from './ui'
import type { ViewStyle } from 'react-native'
import type { PlayState, Track } from './player'
import type { SongInfo, Source } from './song'

/**
 * The card of a song.
 *
 * It looks like a record in its sleeve: the cover on the left, with the record
 * looking out of it. While the song plays, the record comes out further and
 * turns. Behind everything is the cover again, out of focus, so that every song
 * gives the card its own colors. The text is always white on that dark picture,
 * whatever theme Discord has.
 */

export const ServiceNames: Record<Source, string> = {
    spotify: 'Spotify',
    apple: 'Apple Music',
}

const SourceIcons: Record<Source, string> = {
    spotify: 'SpotifyNeutralIcon',
    apple: 'MusicIcon',
}

const CardHeight = 64
const Sleeve = 44
const Disc = 42
/** How far the record looks out of the sleeve, at rest and while it plays. */
const Peek = { rest: 8, playing: 19 }
/** One turn of the record. */
const LapTime = 2600
const Laps = 700

const White = '#ffffff'
const Soft = 'rgba(255,255,255,0.72)'
const Vinyl = '#0b0b0e'
const Fill = {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
} as const

/** The same corners as Discord's own cards on a profile. */
function getRadius() {
    try {
        const radius = (Tokens as any).default?.radii?.md
        if (typeof radius === 'number') return radius
    } catch {}
    return 12
}

export function openLink(link: string) {
    Linking.openURL(link).catch(() => toast("Couldn't open the link"))
}

/** What the player does with this card's song. */
export function usePlayState(track: Track | undefined) {
    const player = getPlayer()
    const state = useSyncExternalStore(player.subscribe, player.getState)
    return track && state.id === track.id ? state : Idle
}

/**
 * What the player does with a song, however it plays.
 *
 * @param key The name that every track of the song starts with.
 */
export function useSongState(key: string) {
    const player = getPlayer()
    const state = useSyncExternalStore(player.subscribe, player.getState)
    return isTrackOf(state.id, key) ? state : Idle
}

/// RECORD

function RecordArt({
    cover,
    isPlaying,
}: {
    cover?: string
    isPlaying: boolean
}) {
    const [slide] = useState(() => new Animated.Value(0))
    const [spin] = useState(() => new Animated.Value(0))
    const angle = useRef(0)

    useEffect(() => {
        Animated.timing(slide, {
            toValue: isPlaying ? 1 : 0,
            duration: 340,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
        }).start()
        if (!isPlaying) return

        // Goes on from where it stopped, like a real record
        Animated.timing(spin, {
            toValue: angle.current + Laps,
            duration: Laps * LapTime,
            easing: Easing.linear,
            useNativeDriver: true,
        }).start()
        return () =>
            spin.stopAnimation(value => {
                angle.current = value % 1
                spin.setValue(angle.current)
            })
    }, [isPlaying, slide, spin])

    const label = cover ? { uri: cover } : undefined
    return (
        <View style={{ width: Sleeve + Peek.playing, height: Sleeve }}>
            <Animated.View
                style={{
                    position: 'absolute',
                    left: Sleeve - Disc,
                    top: (Sleeve - Disc) / 2,
                    width: Disc,
                    height: Disc,
                    borderRadius: Disc / 2,
                    backgroundColor: Vinyl,
                    borderWidth: 1,
                    borderColor: 'rgba(255,255,255,0.14)',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transform: [
                        {
                            translateX: slide.interpolate({
                                inputRange: [0, 1],
                                outputRange: [Peek.rest, Peek.playing],
                            }),
                        },
                        {
                            rotate: spin.interpolate({
                                inputRange: [0, 1],
                                outputRange: ['0deg', '360deg'],
                            }),
                        },
                    ],
                }}
            >
                {/* The grooves */}
                <View
                    style={{
                        position: 'absolute',
                        width: 32,
                        height: 32,
                        borderRadius: 16,
                        borderWidth: 1,
                        borderColor: 'rgba(255,255,255,0.07)',
                    }}
                />
                <View
                    style={{
                        position: 'absolute',
                        width: 24,
                        height: 24,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: 'rgba(255,255,255,0.05)',
                    }}
                />
                {/* A spot of light, so that the turning shows */}
                <View
                    style={{
                        position: 'absolute',
                        top: 3,
                        width: 2,
                        height: 7,
                        borderRadius: 1,
                        backgroundColor: 'rgba(255,255,255,0.3)',
                    }}
                />
                {label ? (
                    <Image
                        fadeDuration={0}
                        source={label}
                        style={{ width: 16, height: 16, borderRadius: 8 }}
                    />
                ) : (
                    <View
                        style={{
                            width: 16,
                            height: 16,
                            borderRadius: 8,
                            backgroundColor: 'rgba(255,255,255,0.3)',
                        }}
                    />
                )}
                <View
                    style={{
                        position: 'absolute',
                        width: 3,
                        height: 3,
                        borderRadius: 1.5,
                        backgroundColor: Vinyl,
                    }}
                />
            </Animated.View>
            <View
                style={{
                    width: Sleeve,
                    height: Sleeve,
                    borderRadius: 8,
                    overflow: 'hidden',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: 'rgba(255,255,255,0.14)',
                }}
            >
                {label ? (
                    <Image
                        fadeDuration={0}
                        source={label}
                        style={{ width: Sleeve, height: Sleeve }}
                    />
                ) : (
                    <Image
                        fadeDuration={0}
                        source={getIcon('MusicIcon')}
                        style={{ width: 22, height: 22, tintColor: White }}
                    />
                )}
            </View>
        </View>
    )
}

/// SOUND BARS

const BarTimes = [420, 560, 360, 500]
const BarHeight = 10

/** Small bars that move while the song plays. */
function Bars() {
    const [values] = useState(() =>
        BarTimes.map(() => new Animated.Value(0.35)),
    )

    useEffect(() => {
        const loops = values.map((value, i) => {
            const step = (toValue: number) =>
                Animated.timing(value, {
                    toValue,
                    duration: BarTimes[i]!,
                    easing: Easing.inOut(Easing.quad),
                    useNativeDriver: true,
                })
            return Animated.loop(Animated.sequence([step(1), step(0.35)]))
        })
        for (const loop of loops) loop.start()
        return () => {
            for (const loop of loops) loop.stop()
        }
    }, [values])

    return (
        <View
            style={{
                flexDirection: 'row',
                alignItems: 'flex-end',
                gap: 1.5,
                width: 12,
                height: BarHeight,
            }}
        >
            {values.map((value, i) => (
                <Animated.View
                    key={i}
                    style={{
                        width: 2,
                        height: BarHeight,
                        borderRadius: 1,
                        backgroundColor: White,
                        // Grows from its lower end
                        transform: [
                            { translateY: BarHeight / 2 },
                            { scaleY: value },
                            { translateY: -BarHeight / 2 },
                        ],
                    }}
                />
            ))}
        </View>
    )
}

/// PROGRESS

/** A thin line at the lower edge that fills while the song plays. */
function Progress({ state }: { state: PlayState }) {
    const [width, setWidth] = useState(0)
    const [value] = useState(() => new Animated.Value(0))
    const { status, played, since, length } = state
    const isShown = length > 0 && (status === 'playing' || status === 'paused')

    useEffect(() => {
        if (!isShown) return value.setValue(0)
        if (status === 'paused') return value.setValue(played / length)

        const done = Math.min(1, (played + Date.now() - since) / length)
        value.setValue(done)
        const run = Animated.timing(value, {
            toValue: 1,
            duration: Math.max(0, (1 - done) * length),
            easing: Easing.linear,
            useNativeDriver: true,
        })
        run.start()
        return () => run.stop()
    }, [isShown, status, played, since, length, value])

    return (
        <View
            onLayout={event => setWidth(event.nativeEvent.layout.width)}
            pointerEvents="none"
            style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                height: 3,
                overflow: 'hidden',
                backgroundColor: isShown ? 'rgba(255,255,255,0.16)' : undefined,
            }}
        >
            {isShown && width > 0 && (
                <Animated.View
                    style={{
                        width,
                        height: 3,
                        backgroundColor: White,
                        transform: [
                            {
                                translateX: value.interpolate({
                                    inputRange: [0, 1],
                                    outputRange: [-width, 0],
                                }),
                            },
                        ],
                    }}
                />
            )}
        </View>
    )
}

/// CARD

function PlayButton({
    hasSound,
    isBusy,
    state,
}: {
    hasSound: boolean
    /** The sound is on its way. */
    isBusy: boolean
    state: PlayState
}) {
    const isBright = hasSound
    const name = !hasSound
        ? 'LinkExternalSmallIcon'
        : state.status === 'playing'
          ? 'PauseIcon'
          : 'PlayIcon'

    return (
        <View
            style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: isBright
                    ? 'rgba(255,255,255,0.95)'
                    : 'rgba(255,255,255,0.16)',
            }}
        >
            {isBusy ? (
                <ActivityIndicator color={Vinyl} size="small" />
            ) : (
                <Image
                    fadeDuration={0}
                    source={getIcon(name)}
                    style={{
                        width: 18,
                        height: 18,
                        tintColor: isBright ? Vinyl : White,
                    }}
                />
            )}
        </View>
    )
}

export interface SongCardProps {
    info: SongInfo
    source: Source
    /** Nothing if there is no sound for the song. */
    track?: Track
    /** Marks a song that only its owner sees. */
    isPrivate?: boolean
    onLongPress?(): void
    /**
     * The sound file of the song can't play.
     *
     * A card that gets this goes on with the 30 seconds of the music service.
     */
    onFileFailed?(): void
}

export function SongCard({
    info,
    isPrivate,
    onFileFailed,
    onLongPress,
    source,
    track,
}: SongCardProps) {
    const state = usePlayState(track)
    const isPlaying = state.status === 'playing'
    const service = ServiceNames[source]

    function tellFileFailed(reason: string) {
        const hasOther = !!onFileFailed && !!info.preview
        toast(
            hasOther
                ? `${reason} Tap again for the 30 seconds from ${service}.`
                : reason,
        )
        onFileFailed?.()
    }
    const starter = useStarter(track, tellFileFailed)

    const hasFailed = state.status === 'failed'
    useEffect(() => {
        if (!hasFailed) return
        if (track?.file) {
            // Asked about again the next time, with a new link if Discord keeps it
            forgetFile(track.file)
            tellFileFailed("The sound file of this song couldn't be loaded.")
        } else
            toast(
                `Couldn't play the song. Hold the card to open it in ${service}.`,
            )
        // Said once, also if the card is drawn again
        getPlayer().stop()
    }, [hasFailed, service])

    // The song belongs to the card, so it ends when the card goes away
    const trackId = track?.id
    useEffect(() => {
        if (!trackId) return
        return () => {
            const player = getPlayer()
            if (player.getState().id === trackId) player.stop()
        }
    }, [trackId])

    const press = () => {
        if (track) starter.press()
        else openLink(info.link)
    }

    const action = !track ? `Opens in ${service}` : isPlaying ? 'Pause' : 'Play'
    const names = info.artist ? `${info.title} by ${info.artist}` : info.title

    return (
        <Pressable
            accessibilityHint={action}
            accessibilityLabel={`Profile song: ${names}`}
            accessibilityRole="button"
            android_ripple={{ color: 'rgba(255,255,255,0.14)' }}
            delayLongPress={350}
            onLongPress={onLongPress}
            onPress={press}
            style={{
                height: CardHeight,
                borderRadius: getRadius(),
                overflow: 'hidden',
                backgroundColor: info.color ?? '#202127',
            }}
        >
            {info.cover && (
                <Image
                    blurRadius={24}
                    fadeDuration={0}
                    resizeMode="cover"
                    source={{ uri: info.cover }}
                    style={[Fill, { opacity: 0.5 }]}
                />
            )}
            <View style={[Fill, { backgroundColor: 'rgba(0,0,0,0.3)' }]} />
            <View
                style={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingLeft: 10,
                    paddingRight: 12,
                }}
            >
                <RecordArt cover={info.cover} isPlaying={isPlaying} />
                <View
                    style={{ flex: 1, marginLeft: 4, marginRight: 10, gap: 2 }}
                >
                    <View
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 6,
                        }}
                    >
                        <View style={{ flexShrink: 1 }}>
                            <Design.Text
                                lineClamp={1}
                                style={{ color: White }}
                                variant="text-sm/semibold"
                            >
                                {info.title}
                            </Design.Text>
                        </View>
                        {isPrivate && (
                            <Image
                                accessibilityLabel="Only you see this"
                                fadeDuration={0}
                                source={getIcon('EyeSlashIcon')}
                                style={{
                                    width: 13,
                                    height: 13,
                                    tintColor: Soft,
                                }}
                            />
                        )}
                    </View>
                    <View
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                        }}
                    >
                        {isPlaying ? (
                            <Bars />
                        ) : (
                            <Image
                                fadeDuration={0}
                                source={getIcon(SourceIcons[source])}
                                style={{
                                    width: 12,
                                    height: 12,
                                    tintColor: Soft,
                                }}
                            />
                        )}
                        <View style={{ flexShrink: 1 }}>
                            <Design.Text
                                lineClamp={1}
                                style={{ color: Soft }}
                                variant="text-xs/medium"
                            >
                                {info.artist || service}
                            </Design.Text>
                        </View>
                    </View>
                </View>
                <PlayButton
                    hasSound={!!track}
                    isBusy={state.status === 'loading' || starter.isChecking}
                    state={state}
                />
            </View>
            <Progress state={state} />
        </Pressable>
    )
}

/** Stands in for a card while the music service is asked about the song. */
export function SongSkeleton() {
    const [pulse] = useState(() => new Animated.Value(1))

    useEffect(() => {
        const step = (toValue: number) =>
            Animated.timing(pulse, {
                toValue,
                duration: 700,
                easing: Easing.inOut(Easing.quad),
                useNativeDriver: true,
            })
        const loop = Animated.loop(Animated.sequence([step(0.45), step(1)]))
        loop.start()
        return () => loop.stop()
    }, [pulse])

    const line = (width: number, height: number): ViewStyle => ({
        width,
        height,
        borderRadius: height / 2,
        backgroundColor: 'rgba(128,128,128,0.3)',
    })
    return (
        <Animated.View
            accessibilityLabel="Loading the profile song"
            style={{
                height: CardHeight,
                borderRadius: getRadius(),
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 10,
                backgroundColor: 'rgba(128,128,128,0.16)',
                opacity: pulse,
            }}
        >
            <View style={{ ...line(Sleeve, Sleeve), borderRadius: 8 }} />
            <View style={{ gap: 8 }}>
                <View style={line(132, 10)} />
                <View style={line(84, 8)} />
            </View>
        </Animated.View>
    )
}
