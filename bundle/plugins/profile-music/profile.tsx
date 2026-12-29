import { Design } from '@duskcord/discord/design'
import { getModuleWithImportedPath } from '@duskcord/discord/utils/modules/finders'
import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { afterJSX } from '@duskcord/react/jsx-runtime'
import {
    createElement,
    useEffect,
    useMemo,
    useReducer,
    useRef,
    useState,
} from 'react'
import { openLink, ServiceNames, SongCard, SongSkeleton } from './Card'
import { findSong } from './code'
import { getCurrentUserId, isBot, useBio } from './discord'
import {
    getActiveFile,
    getShared,
    getTrack,
    running,
    useModelState,
    useRunning,
} from './model'
import { getShareStatus } from './share'
import { getSiteName, getSongKey } from './song'
import { getKnownSong, loadSong } from './sources'
import { startQuietly } from './start'
import { closeSheet, getGuard, Hint, Icon, openSheet, toast } from './ui'
import type { PluginApi } from '@duskcord/plugins/types'
import type { FC, ReactElement } from 'react'
import type { FoundSong } from './code'
import type { Model, OwnSong, Storage } from './model'
import type { Track } from './player'
import type { Clip, SongInfo, SongRef, Source } from './song'

type Api = PluginApi<{ jsonStorage: Storage }>

/// SONG DETAILS

/**
 * How long a card waits before it asks a music service again that couldn't be
 * reached, in milliseconds. After the last one, the card gives up.
 */
export const AskAgain = [3000, 8000, 20_000, 45_000, 90_000]

/**
 * What the music service says about a song.
 *
 * A service that can't be reached is asked again, as a slow connection
 * shouldn't take a song off a profile.
 *
 * @param stored What the plugin kept from the last time, for the user's own song.
 */
export function useSong(ref: SongRef, stored?: SongInfo) {
    const key = getSongKey(ref)
    const [, refresh] = useReducer((count: number) => count + 1, 0)
    const [gaveUpOn, setGaveUpOn] = useState<string>()

    // An answer that got old doesn't empty a card that shows it
    const last = useRef<{ key: string; info: SongInfo | null }>(undefined)
    const fromList = getKnownSong(ref)
    if (fromList !== undefined) last.current = { key, info: fromList }
    const known = last.current?.key === key ? last.current.info : undefined

    useEffect(() => {
        if (getKnownSong(ref) !== undefined) return
        let isCurrent = true
        let timer: ReturnType<typeof setTimeout> | undefined
        let tries = 0

        const ask = () =>
            loadSong(ref).then(() => {
                if (!isCurrent) return
                if (getKnownSong(ref) !== undefined) return refresh()

                const wait = AskAgain[tries++]
                if (wait === undefined) return setGaveUpOn(key)
                timer = setTimeout(ask, wait)
            })
        ask()

        return () => {
            isCurrent = false
            clearTimeout(timer)
        }
    }, [key])

    return {
        info: known ?? stored,
        /** The service's own answer, if it came. */
        fresh: known ?? undefined,
        isLoading: known === undefined && !stored && gaveUpOn !== key,
    }
}

/// MENU

const SheetKey = 'SONG'

interface SongSheetProps {
    info: SongInfo
    source: Source
    note?: string
    /** The address of the sound file that the whole song plays from. */
    file?: string
}

function SongSheet({ file, info, note, source }: SongSheetProps) {
    const run = (action: () => void) => () => {
        closeSheet(SheetKey)
        action()
    }
    const words = `${info.title} ${info.artist}`.trim()

    return (
        <Design.ActionSheet
            header={
                <Design.BottomSheetTitleHeader
                    subtitle={info.artist || undefined}
                    title={info.title}
                />
            }
        >
            <Design.Stack spacing={16} style={{ paddingVertical: 16 }}>
                {note && <Hint>{note}</Hint>}
                {file && (
                    <Hint>
                        {`The whole song plays from a sound file on ${getSiteName(file)}, which the owner of the song chose.`}
                    </Hint>
                )}
                <Design.TableRowGroup>
                    <Design.TableRow
                        arrow
                        icon={
                            <Icon
                                name={
                                    source === 'spotify'
                                        ? 'SpotifyNeutralIcon'
                                        : 'MusicIcon'
                                }
                            />
                        }
                        label={`Open in ${ServiceNames[source]}`}
                        onPress={run(() => openLink(info.link))}
                        subLabel={file ? undefined : 'For the whole song'}
                    />
                    {source !== 'spotify' && (
                        <Design.TableRow
                            arrow
                            icon={<Icon name="SpotifyNeutralIcon" />}
                            label="Find on Spotify"
                            onPress={run(() =>
                                openLink(
                                    `https://open.spotify.com/search/${encodeURIComponent(words)}`,
                                ),
                            )}
                        />
                    )}
                    <Design.TableRow
                        icon={<Icon name="CopyIcon" />}
                        label="Copy link"
                        onPress={run(() => {
                            Clipboard.setString(info.link)
                            toast('Copied the link')
                        })}
                    />
                </Design.TableRowGroup>
            </Design.Stack>
        </Design.ActionSheet>
    )
}

export const openSongSheet = (props: SongSheetProps) =>
    openSheet(SheetKey, SongSheet, props)

/// CARDS

/** Starts the song of someone's profile by itself, once, if the user wants that. */
function useAutoplay(track: Track | undefined, isOn: boolean) {
    const id = track?.id
    useEffect(() => {
        if (!isOn || !track) return
        let isWanted = true
        const timer = setTimeout(
            () => startQuietly(track, () => isWanted).catch(() => {}),
            700,
        )
        return () => {
            isWanted = false
            clearTimeout(timer)
        }
    }, [id, isOn])
}

/** A song that is written on a profile. */
function SharedCard({
    autoplay,
    found,
}: {
    autoplay: boolean
    found: FoundSong
}) {
    const { ref, clip } = found
    const key = getSongKey(ref)
    const { info, isLoading } = useSong(ref)
    // A sound file that can't play gives way to the 30 seconds of the music service
    const [hasFileFailed, setFileFailed] = useState(false)
    const file = hasFileFailed ? undefined : found.file
    const track = useMemo(
        () => getTrack(key, info, clip, file),
        [key, info, found, file],
    )
    useAutoplay(track, autoplay)

    if (isLoading) return <SongSkeleton />
    // The music service doesn't have the song anymore
    if (!info) return null
    return (
        <SongCard
            info={info}
            onFileFailed={() => setFileFailed(true)}
            onLongPress={() =>
                openSongSheet({ file, info, source: ref.source })
            }
            source={ref.source}
            track={track}
        />
    )
}

const Notes = {
    off: 'Only you see this song. To show it to others, open the settings of Profile Music.',
    old: 'Others still see what you chose before. Update your profile in the settings of Profile Music.',
}

/** The song that the user chose on this phone. */
export function OwnCard({
    bio,
    clip,
    model,
    song,
}: {
    bio: string | undefined
    clip: Clip
    model: Model
    song: OwnSong
}) {
    const key = getSongKey(song.ref)
    const { fresh } = useSong(song.ref, song.info)
    // A music service can move a cover or a sound
    useEffect(() => {
        if (fresh) model.refreshInfo(song.ref, fresh)
    }, [fresh, model, song.ref])

    const { info } = song
    const file = getActiveFile(song)
    const track = useMemo(
        () => getTrack(key, info, clip, file),
        [key, info, clip, file],
    )
    const status = getShareStatus(bio, getShared(song, clip))
    const note =
        status === 'off' || status === 'old' ? Notes[status] : undefined

    return (
        <SongCard
            info={info}
            isPrivate={status === 'off'}
            onLongPress={() =>
                openSongSheet({ file, info, note, source: song.ref.source })
            }
            source={song.ref.source}
            track={track}
        />
    )
}

function LiveCard({ model, userId }: { model: Model; userId: string }) {
    const state = useModelState(model)
    const bio = useBio(userId)

    const isOwn = userId === getCurrentUserId()
    const own = isOwn && state.song?.owner === userId ? state.song : undefined
    const found = useMemo(() => (own ? undefined : findSong(bio)), [own, bio])

    if (own)
        return <OwnCard bio={bio} clip={state.clip} model={model} song={own} />
    if (!found || (!isOwn && !state.showOthers) || isBot(userId)) return null
    return (
        <SharedCard
            autoplay={state.autoplay && !isOwn}
            found={found}
            key={`${getSongKey(found.ref)}|${found.file ?? ''}`}
        />
    )
}

/** Goes away when the plugin is turned off, even on a profile that is open. */
function ProfileCard({ userId }: { userId: string }) {
    const isRunning = useRunning()
    const { model } = running
    if (!isRunning || !model) return null
    return <LiveCard model={model} userId={userId} />
}

/** The card above what Discord shows in this place. */
function WithSong({
    element,
    userId,
}: {
    element: ReactElement
    userId: string
}) {
    const Guard = getGuard()
    return (
        <>
            <Guard isQuiet>
                <ProfileCard userId={userId} />
            </Guard>
            {element}
        </>
    )
}

/// PROFILES

interface AboutMeProps {
    userId?: unknown
    /** Only given by the previews of Discord's shop and profile editor. */
    themeType?: unknown
}

const AboutMePath = 'modules/user_profile/native/UserProfileAboutMeCard.tsx'

/**
 * Puts the card above "About Me", on the user's own page and on every profile.
 *
 * Discord draws that box on both, with the number of the user.
 */
export function addProfileCards({ cleanup }: Api) {
    cleanup(
        getModuleWithImportedPath<Record<string, FC<AboutMeProps>>>(
            AboutMePath,
            exports => {
                const component = exports.default
                if (!component) return

                cleanup(
                    afterJSX(component, element => {
                        if (!element) return element
                        const { userId, themeType } = element.props
                        if (typeof userId !== 'string' || themeType != null)
                            return element

                        return createElement(WithSong, {
                            element,
                            key: element.key ?? undefined,
                            userId,
                        })
                    }),
                )
            },
        ),
    )
}
