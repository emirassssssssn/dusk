import { Design } from '@duskcord/discord/design'
import { useEffect, useMemo, useRef } from 'react'
import { View } from 'react-native'
import { ServiceNames, usePlayState, useSongState } from './Card'
import { getCurrentUserId, useBio } from './discord'
import { PlaceName } from './hosting'
import {
    getActiveFile,
    getPlayer,
    getShared,
    getTotal,
    getTrack,
    isTrackOf,
    useModelState,
} from './model'
import { FilePage } from './pages'
import { Caption, Choice, Stage, Timeline } from './parts'
import { OwnCard } from './profile'
import { getShareStatus } from './share'
import {
    describeClip,
    FadeChoices,
    getMaxLength,
    getMaxStart,
    getSiteName,
    getSongKey,
    hasRoomForPart,
    isDiscordFile,
    Limits,
    showLength,
    showSeconds,
    toStep,
} from './song'
import { startAgain, useStarter } from './start'
import {
    ButtonRow,
    Chips,
    confirm,
    Hint,
    Icon,
    NumberSlider,
    Screen,
    toast,
} from './ui'
import type { Model, OwnSong } from './model'
import type { PlayState, PlayStatus, Track } from './player'
import type { Clip } from './song'
import type { Navigation } from './ui'

/**
 * The page that sets up how the song sounds: which sound it plays, which part
 * of it, and how it fades.
 *
 * Everything can be set in more than one way. A finger moves the part on the
 * timeline, sliders set its start and length, and small buttons move them by a
 * step. While the song plays, every change starts it again the new way.
 */

/** What a song that plays without a cut is called. */
export const getWholeName = (song: OwnSong) =>
    getActiveFile(song) ? 'The whole song' : 'All 30 seconds'

export function EditPage({ model, nav }: { model: Model; nav: Navigation }) {
    const state = useModelState(model)
    const userId = getCurrentUserId()
    const song = userId && state.song?.owner === userId ? state.song : undefined

    return (
        <Screen nav={nav} title="Sound and timing">
            {song ? (
                <Editor clip={state.clip} model={model} nav={nav} song={song} />
            ) : (
                <Hint>There is no song to set up. Go back and add one.</Hint>
            )}
        </Screen>
    )
}

/// PLAYING AGAIN

/** How long the settings have to rest before the song starts again. */
const ReplayDelay = 450

/**
 * After a change, a song that was playing starts again the new way.
 *
 * So the user hears right away what a part or a fade sounds like.
 */
function useReplay(track: Track | undefined, key: string, state: PlayState) {
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
    const last = useRef(track?.id)
    // Read while the page is drawn: the card stops its old sound before the effect runs
    const isHeard = state.status === 'playing' || state.status === 'loading'

    useEffect(() => {
        if (last.current === track?.id) return
        last.current = track?.id

        const wasHeard = timer.current !== undefined || isHeard
        clearTimeout(timer.current)
        timer.current = undefined
        // The old way doesn't go on under the new settings
        const player = getPlayer()
        if (isTrackOf(player.getState().id, key)) player.stop()
        if (!wasHeard || !track) return

        timer.current = setTimeout(() => {
            timer.current = undefined
            startAgain(track)
        }, ReplayDelay)
    }, [track, key])

    useEffect(() => () => clearTimeout(timer.current), [])
}

/// EDITOR

interface PartProps {
    clip: Clip
    model: Model
    song: OwnSong
}

function Editor({ clip, model, nav, song }: PartProps & { nav: Navigation }) {
    const userId = getCurrentUserId()
    const bio = useBio(userId ?? '')
    const key = getSongKey(song.ref)
    const file = getActiveFile(song)
    const track = useMemo(
        () => getTrack(key, song.info, clip, file),
        [key, song.info, clip, file],
    )
    const state = useSongState(key)
    useReplay(track, key, state)
    // Read again when the player has loaded the sound, as it then knows its length
    const total = getTotal(song)
    const status = getShareStatus(bio, getShared(song, clip))

    return (
        <>
            <Stage
                note={describeClip(clip, getWholeName(song))}
                status={status}
            >
                <OwnCard bio={bio} clip={clip} model={model} song={song} />
            </Stage>
            <SoundPart model={model} nav={nav} song={song} />
            {track ? (
                <>
                    <TimingPart
                        clip={clip}
                        model={model}
                        song={song}
                        state={state}
                        total={total}
                    />
                    <FadePart clip={clip} model={model} />
                    <ListenPart track={track} />
                </>
            ) : (
                <Hint>
                    This song has no sound yet, so the card only shows it. Give
                    it a sound file of your own above, and it plays the whole
                    song.
                </Hint>
            )}
            {status === 'old' && (
                <Hint>
                    Others still see what you chose before. Update your profile
                    on the page before this one.
                </Hint>
            )}
            <Design.Button onPress={nav.back} text="Done" variant="secondary" />
        </>
    )
}

/// SOUND

function SoundPart({
    model,
    nav,
    song,
}: {
    model: Model
    nav: Navigation
    song: OwnSong
}) {
    const service = ServiceNames[song.ref.source]
    const { preview } = song.info
    const own = song.file
    const isFromFile = !!getActiveFile(song)

    const openFile = () => nav.open(nav => <FilePage model={model} nav={nav} />)
    /** The plugin can delete a file that this phone put on Discord. */
    const canDelete = !!own?.message
    const askToRemove = () =>
        confirm({
            title: 'Remove the sound file?',
            content: `The song then plays its 30 seconds from ${service} again. ${
                canDelete
                    ? 'The file is also deleted from your private group on Discord.'
                    : own && isDiscordFile(own.address)
                      ? `The file itself stays in your group "${PlaceName}" on Discord. You can delete it there.`
                      : 'The file itself stays on its site.'
            }`,
            action: 'Remove',
            isDangerous: true,
            onConfirm() {
                getPlayer().stop()
                model.removeFile()
            },
        })

    return (
        <View style={{ gap: 10 }}>
            <Caption>Sound</Caption>
            <Choice
                icon={
                    song.ref.source === 'spotify'
                        ? 'SpotifyNeutralIcon'
                        : 'MusicIcon'
                }
                isChosen={!isFromFile}
                isDisabled={!preview}
                label="30 seconds"
                onPress={() => model.useFile(false)}
                text={
                    preview
                        ? `What ${service} shares of the song. Nothing to set up.`
                        : `${service} shares no sound of this song.`
                }
            />
            <Choice
                icon="FileIcon"
                isChosen={isFromFile}
                label="Whole song"
                onPress={() => (own ? model.useFile(true) : openFile())}
                text={
                    own
                        ? `Your sound file on ${getSiteName(own.address)}${
                              own.seconds
                                  ? `, ${showSeconds(own.seconds)} long`
                                  : ''
                          }`
                        : 'From a sound file on your phone. Tap to choose it.'
                }
            />
            {own && (
                <ButtonRow
                    buttons={[
                        { label: 'Change the file', onPress: openFile },
                        { label: 'Remove the file', onPress: askToRemove },
                    ]}
                />
            )}
        </View>
    )
}

/// TIMING

const clamp = (value: number, min: number, max: number) =>
    Math.min(max, Math.max(min, value))

/** The lengths that one tap sets, in seconds. */
const Lengths = [10, 15, 20, 30, 45, 60, 90]

/** How far the small buttons move the start, in seconds. */
const Nudges = [-5, -0.5, 0.5, 5]

/** Where the song is now in its sound, in seconds. Nothing while it doesn't play. */
function getPosition({ status, played, since, length, offset }: PlayState) {
    if (!length || (status !== 'playing' && status !== 'paused')) return
    const gone = status === 'playing' ? played + Date.now() - since : played
    return (offset + clamp(gone, 0, length)) / 1000
}

function TimingPart({
    clip,
    model,
    song,
    state,
    total,
}: PartProps & {
    /** What the player does with the song. */
    state: PlayState
    /** How long the sound is, in seconds. 0 if the phone hasn't loaded it yet. */
    total: number
}) {
    const whole = getWholeName(song)
    const kinds = useMemo(
        () =>
            [
                { value: 'whole', label: whole },
                { value: 'part', label: 'A part' },
            ] as const,
        [whole],
    )

    if (!total)
        return (
            <View style={{ gap: 10 }}>
                <Caption>What plays</Caption>
                <Hint>
                    This phone hasn't loaded the sound file yet. Listen to it
                    once below. Then the plugin knows how long the song is, and
                    you can choose a part of it.
                </Hint>
            </View>
        )

    const isPart = clip.length > 0
    const maxStart = getMaxStart(total, clip.length)
    const maxLength = getMaxLength(total, clip.start)
    // A whole song is too long for half seconds on a slider. The small buttons have them.
    const sliderStep = total > 90 ? 1 : Limits.step

    const setStart = (start: number) =>
        model.setClip({ start: clamp(toStep(start), 0, maxStart) })
    const setLength = (length: number) =>
        model.setClip({
            length: clamp(toStep(length), Limits.minLength, maxLength),
        })

    const lengths = Lengths.filter(length => length < maxLength).map(
        length => ({ value: length, label: showLength(length) }),
    )
    // The song moves on while the page stands still, so the place is read at the tap
    const isHeard = getPosition(state) !== undefined
    const startHere = () => {
        const position = getPosition(state)
        if (position !== undefined) setStart(position)
    }
    const endHere = () => {
        const position = getPosition(state)
        if (position === undefined) return
        if (position - clip.start < Limits.minLength)
            return toast(
                `A part is at least ${Limits.minLength} seconds long. Let it play a bit more.`,
            )
        setLength(position - clip.start)
    }

    return (
        <View style={{ gap: 14 }}>
            <Caption>What plays</Caption>
            {hasRoomForPart(total) && (
                <Chips
                    chosen={isPart ? 'part' : 'whole'}
                    items={kinds}
                    onPress={kind =>
                        model.setClip(
                            kind === 'whole'
                                ? { start: 0, length: 0 }
                                : {
                                      start: 0,
                                      length: Math.min(
                                          total >= 60 ? 30 : 15,
                                          getMaxLength(total, 0),
                                      ),
                                  },
                        )
                    }
                />
            )}
            <Timeline
                clip={clip}
                onChange={isPart ? model.setClip : undefined}
                songKey={getSongKey(song.ref)}
                state={state}
                total={total}
            />
            {isPart && (
                <Hint>
                    Drag the frame to where the part should be, or one of its
                    edges to make it longer or shorter.
                </Hint>
            )}
            {isPart && maxStart <= 0 && (
                <Hint>
                    The part is as long as the sound, so it has nowhere to move.
                    Make it shorter, and you can choose where it starts.
                </Hint>
            )}
            {isPart && maxStart > 0 && (
                <View style={{ gap: 8 }}>
                    <NumberSlider
                        label="Starts at"
                        max={maxStart}
                        min={0}
                        onChange={setStart}
                        step={sliderStep}
                        text={showSeconds(clip.start)}
                        value={clip.start}
                    />
                    <ButtonRow
                        buttons={Nudges.map(by => ({
                            label: `${by > 0 ? '+' : '−'}${showLength(Math.abs(by))}`,
                            hint: `Start ${showLength(Math.abs(by))} ${by > 0 ? 'later' : 'earlier'}`,
                            isDisabled:
                                by > 0
                                    ? clip.start >= maxStart
                                    : clip.start <= 0,
                            onPress: () => setStart(clip.start + by),
                        }))}
                    />
                </View>
            )}
            {isPart && (
                <View style={{ gap: 8 }}>
                    {maxLength > Limits.minLength && (
                        <NumberSlider
                            label="Length"
                            max={maxLength}
                            min={Limits.minLength}
                            onChange={setLength}
                            step={sliderStep}
                            text={showLength(clip.length)}
                            value={clip.length}
                        />
                    )}
                    <Chips
                        chosen={clip.length}
                        items={[
                            ...lengths,
                            { value: maxLength, label: 'To the end' },
                        ]}
                        onPress={setLength}
                    />
                </View>
            )}
            {isPart && (
                <ButtonRow
                    buttons={[
                        {
                            label: 'Start here',
                            hint: 'Starts the part where the song is now',
                            isDisabled: !isHeard,
                            onPress: startHere,
                        },
                        {
                            label: 'End here',
                            hint: 'Ends the part where the song is now',
                            isDisabled: !isHeard,
                            onPress: endHere,
                        },
                    ]}
                />
            )}
            {isPart && (
                <Hint>
                    While the song plays, "Start here" and "End here" cut the
                    part at the place that you hear.
                </Hint>
            )}
        </View>
    )
}

/// FADES

const Fades = FadeChoices.map(value => ({
    value,
    label: value ? showLength(value) : 'Off',
}))

function FadePart({ clip, model }: { clip: Clip; model: Model }) {
    return (
        <View style={{ gap: 14 }}>
            <Caption>Fades</Caption>
            <View style={{ gap: 8 }}>
                <Design.Text color="text-default" variant="text-md/medium">
                    Fade in
                </Design.Text>
                <Chips
                    chosen={clip.fadeIn}
                    items={Fades}
                    onPress={fadeIn => model.setClip({ fadeIn })}
                />
            </View>
            <View style={{ gap: 8 }}>
                <Design.Text color="text-default" variant="text-md/medium">
                    Fade out
                </Design.Text>
                <Chips
                    chosen={clip.fadeOut}
                    items={Fades}
                    onPress={fadeOut => model.setClip({ fadeOut })}
                />
            </View>
            <Design.TableRowGroup>
                <Design.TableSwitchRow
                    icon={<Icon name="RefreshIcon" />}
                    label="Repeat"
                    onValueChange={(repeat: boolean) =>
                        model.setClip({ repeat })
                    }
                    subLabel="Starts again at its end, until someone stops it"
                    value={clip.repeat}
                />
            </Design.TableRowGroup>
        </View>
    )
}

/// LISTENING

const ListenTexts: Record<PlayStatus, string> = {
    idle: 'Listen',
    failed: 'Listen',
    loading: 'Loading…',
    playing: 'Pause',
    paused: 'Go on',
}

/** How much of the end "Hear the end" plays, in seconds. */
const EndSeconds = 6

function ListenPart({ track }: { track: Track }) {
    const state = usePlayState(track)
    const starter = useStarter(track)
    const asking = isDiscordFile(track.file)
        ? 'Asking Discord…'
        : 'Asking the site…'

    // The last seconds alone, to hear how the song goes out
    const endTrack = useMemo(
        (): Track => ({
            ...track,
            id: `${track.id}|end`,
            clip: { ...track.clip, repeat: false },
            tail: EndSeconds,
        }),
        [track],
    )
    const end = usePlayState(endTrack)
    const endStarter = useStarter(endTrack)
    const isEndBusy = end.status !== 'idle' && end.status !== 'failed'

    return (
        <View style={{ gap: 10 }}>
            <Caption>Listen</Caption>
            <Design.Button
                onPress={starter.press}
                text={starter.isChecking ? asking : ListenTexts[state.status]}
            />
            <Design.Button
                onPress={() =>
                    isEndBusy ? getPlayer().stop() : endStarter.press()
                }
                text={
                    endStarter.isChecking
                        ? asking
                        : end.status === 'loading'
                          ? 'Loading…'
                          : isEndBusy
                            ? 'Stop'
                            : 'Hear the end'
                }
                variant="secondary"
            />
        </View>
    )
}
