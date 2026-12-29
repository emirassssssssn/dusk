import SearchInput from '@duskcord/components/SearchInput'
import { Tokens } from '@duskcord/discord/common/tokens'
import { Design } from '@duskcord/discord/design'
import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Image, Pressable, View } from 'react-native'
import { usePlayState } from './Card'
import { getCurrentUserId, getLocale, getSoundManager } from './discord'
import {
    canPick,
    deleteSound,
    describeLimit,
    findPlace,
    PlaceName,
    pickSound,
    refreshLink,
    uploadSound,
} from './hosting'
import { getPlayer, getTrack } from './model'
import { getFileUrl, getSongKey, showSeconds } from './song'
import { loadSong } from './sources'
import { getStore, searchSongs } from './sources/apple'
import { checkFile, MaxBytes, readFileLink, showSize } from './sources/file'
import { getSpotifyLink, readSpotifyLink } from './sources/spotify'
import {
    confirm,
    getIcon,
    Hint,
    Icon,
    inform,
    Problem,
    Screen,
    toast,
    useIsOpen,
} from './ui'
import type { Listening } from './discord'
import type { PickedFile, UploadStep } from './hosting'
import type { Model } from './model'
import type { Clip, SongInfo, SongRef } from './song'
import type { FoundSong } from './sources/apple'
import type { Navigation } from './ui'

/** The pages that add a song, or the sound of one. */

/// CHOOSING

/** Makes a song the user's own. Tells them how it went. */
export function chooseSong(model: Model, ref: SongRef, info: SongInfo) {
    const userId = getCurrentUserId()
    if (!userId || !model.setSong(userId, ref, info)) {
        toast('Discord is still starting. Try again soon.')
        return false
    }

    getPlayer().stop()
    if (info.preview) toast(`Added "${info.title}"`)
    else
        inform({
            title: 'Added without sound',
            content:
                "The music service shares no 30 seconds of this song, so the card can't play it yet. It shows the song and opens it there. For sound, try another version of the song from the search, or give the song a sound file of your own.",
        })
    return true
}

/**
 * Asks Spotify about a song and makes it the user's own.
 *
 * @param listening What Discord knows about the song, if Spotify can't be reached.
 */
export async function chooseSpotifySong(
    model: Model,
    id: string,
    listening?: Listening,
) {
    const ref: SongRef = { source: 'spotify', id }
    const info: SongInfo | undefined =
        (await loadSong(ref)) ??
        (listening && {
            title: listening.title,
            artist: listening.artist,
            cover: listening.cover,
            link: getSpotifyLink(id),
        })

    if (!info) {
        toast("Spotify doesn't have this song, or it can't be reached now.")
        return false
    }
    return chooseSong(model, ref, info)
}

/// SPOTIFY LINK

/** What to tell about a text that is no link to a song. */
function describeLink(text: string) {
    if (!text.trim()) return 'Paste the link of a song first.'
    const link = readSpotifyLink(text)
    if (!link) return "That doesn't look like a link from Spotify."
    if ('id' in link) return
    if (link.other === 'a short link')
        return "Short links can't be read. Open the song in Spotify and copy its link there."
    return `That link goes to ${link.other}. Copy the link of one song.`
}

const Steps = [
    'Open the song in Spotify.',
    'Tap the three dots, then Share, then Copy link.',
    'Come back here and tap Paste.',
]

/** Numbered steps, one below the other. */
const StepList = ({ steps }: { steps: string[] }) => (
    <View style={{ gap: 10 }}>
        {steps.map((step, i) => (
            <View key={step} style={{ flexDirection: 'row', gap: 10 }}>
                <Design.Text color="text-brand" variant="text-md/bold">
                    {String(i + 1)}
                </Design.Text>
                <View style={{ flex: 1 }}>
                    <Design.Text color="text-default" variant="text-md/medium">
                        {step}
                    </Design.Text>
                </View>
            </View>
        ))}
    </View>
)

interface AddPageProps {
    model: Model
    nav: Navigation
    /** The song is the user's now. The page closes itself before. */
    onAdded?(): void
}

export function SpotifyPage({ model, nav, onAdded }: AddPageProps) {
    const [text, setText] = useState('')
    /** Changes when the field gets a text that wasn't typed. */
    const [fieldKey, setFieldKey] = useState(0)
    const [error, setError] = useState<string>()
    const [isBusy, setBusy] = useState(false)
    const isOpen = useIsOpen()

    async function add(value: string) {
        const problem = describeLink(value)
        setError(problem)
        if (problem || isBusy) return

        const link = readSpotifyLink(value)
        if (!link || !('id' in link)) return
        setBusy(true)
        const isAdded = await chooseSpotifySong(model, link.id).catch(
            () => false,
        )
        if (!isOpen.current) return
        setBusy(false)
        if (!isAdded) return
        nav.back()
        onAdded?.()
    }

    async function paste() {
        let pasted = ''
        try {
            pasted = String((await Clipboard.getString()) ?? '').slice(0, 2000)
        } catch {}
        if (!isOpen.current) return

        setText(pasted)
        setFieldKey(key => key + 1)
        add(pasted)
    }

    return (
        <Screen nav={nav} title="Add from Spotify">
            <StepList steps={Steps} />
            <Design.TextInput
                defaultValue={text}
                errorMessage={error}
                isClearable
                key={fieldKey}
                label="Link of the song"
                onChange={(value: string) => {
                    setText(value)
                    setError(undefined)
                }}
                onClear={() => setText('')}
                placeholder="https://open.spotify.com/track/…"
                status={error ? 'error' : 'default'}
            />
            <View style={{ gap: 10 }}>
                <Design.Button
                    disabled={isBusy}
                    onPress={paste}
                    text={isBusy ? 'Asking Spotify…' : 'Paste'}
                />
                <Design.Button
                    disabled={isBusy || !text.trim()}
                    onPress={() => add(text)}
                    text="Add this link"
                    variant="secondary"
                />
            </View>
            <Hint>
                The plugin asks Spotify only about the song of the link. It
                needs no Spotify account.
            </Hint>
        </Screen>
    )
}

/// SOUND FILE

type SendStep = UploadStep | 'choosing' | 'sound'

const SendTexts: Record<SendStep, string> = {
    choosing: 'Waiting for your choice…',
    place: 'Making your private group…',
    room: 'Asking Discord…',
    sending: 'Sending the file…',
    saving: 'Keeping it on Discord…',
    sound: 'Loading the file…',
}

/** One file at a time, also if the page closes while it is sent. */
let isSending = false

/**
 * Puts a sound file of the phone on Discord and gives it to the user's song.
 *
 * It goes on if the page closes, as the user asked for the file.
 *
 * @returns How long the sound is in seconds, or what went wrong.
 */
async function keepSound(
    model: Model,
    userId: string,
    file: PickedFile,
    report: (step: SendStep, share?: number) => void,
): Promise<{ seconds: number } | { text: string }> {
    const place = model.get().place
    const result = await uploadSound({
        userId,
        file,
        place: place?.owner === userId ? place.channel : undefined,
        onPlace: channel => model.setPlace(userId, channel),
        onStep: report,
    })
    if (!result.ok) return { text: result.text }
    const { sound } = result

    /** Nothing stays on Discord that the card can't play. */
    const giveUp = async (text: string) => {
        await deleteSound(sound.file, sound.message)
        return { text }
    }

    // The same way as every card loads it later
    report('sound')
    const check = await checkFile(sound.file, refreshLink)
    if (!check.ok)
        return giveUp(
            `Discord took the file, but it doesn't load from there. ${check.text}`,
        )

    // Tells whether the phone can play the file, and how long it is
    let duration = 0
    try {
        duration = await getPlayer().measure(
            check.url,
            true,
            getFileUrl(sound.file),
        )
    } catch {}
    if (!duration)
        return giveUp(
            "The phone couldn't read this file as sound. Try an .mp3 or .m4a file.",
        )

    const seconds = Math.round(duration / 100) / 10
    getPlayer().stop()
    // The file that the song had before goes away with this
    if (!model.setFile(sound.file, seconds, sound.message))
        return giveUp('There is no song to give this file to.')
    return { seconds }
}

/** Gives the user's song a sound file of their own, for the whole song. */
export function FilePage({ model, nav }: { model: Model; nav: Navigation }) {
    const [error, setError] = useState<string>()
    const [busy, setBusy] = useState<{ step: SendStep; share?: number }>()
    const isOpen = useIsOpen()

    async function send(userId: string) {
        if (isSending) return
        isSending = true
        setBusy({ step: 'choosing' })

        let failure: string | undefined
        try {
            const picked = await pickSound()
            if (picked.kind === 'problem') failure = picked.text
            if (picked.kind !== 'file') return

            const done = await keepSound(
                model,
                userId,
                picked.file,
                (step, share) => {
                    if (isOpen.current) setBusy({ step, share })
                },
            )
            if ('text' in done) {
                failure = done.text
                return
            }

            toast(`The whole song is there (${showSeconds(done.seconds)})`)
            if (isOpen.current) nav.back()
        } catch (cause) {
            console.error('Profile Music', "Couldn't add the sound file", cause)
            failure = "Something went wrong, and the file wasn't added."
        } finally {
            isSending = false
            if (isOpen.current) {
                setBusy(undefined)
                setError(failure)
            } else if (failure) toast(failure)
        }
    }

    function choose() {
        if (busy || isSending) return
        setError(undefined)

        const userId = getCurrentUserId()
        if (!userId || model.get().song?.owner !== userId)
            return setError('Discord is still starting. Try again soon.')
        if (!getSoundManager())
            return setError(
                "This Discord version can't play sounds for plugins, so a file can't be used.",
            )
        if (!canPick())
            return setError(
                "This Discord version doesn't let plugins open the phone's files. Use a link below.",
            )

        // Said once, before anything of the user goes to Discord
        if (findPlace(userId, model.get().place?.channel))
            return void send(userId)
        confirm({
            title: 'Keep the file on Discord?',
            content: `Discord only keeps a file that is part of a message. So Profile Music makes a group named "${PlaceName}" with nobody but you in it, and puts your sound file there. Whoever plays your song loads the file from Discord. Stay in that group and leave the file there, or your song plays its 30 seconds again.`,
            action: 'Continue',
            onConfirm: () => void send(userId),
        })
    }

    const percent =
        busy?.step === 'sending' && busy.share !== undefined
            ? ` ${Math.round(busy.share * 100)}%`
            : ''

    return (
        <Screen nav={nav} title="Whole song">
            <Hint>
                Music services share 30 seconds of a song and no more. For the
                whole song, choose its sound file from your phone. Profile Music
                keeps the file on Discord, and the card plays it from there.
            </Hint>
            <View style={{ gap: 10 }}>
                <Design.Button
                    disabled={!!busy}
                    onPress={choose}
                    text={
                        busy
                            ? SendTexts[busy.step] + percent
                            : 'Choose a sound file'
                    }
                />
                {error && <Problem>{error}</Problem>}
            </View>
            <Hint>
                {`${describeLimit()} The card plays .mp3, .m4a, .ogg, .wav and .flac files. Use only sound that you may share.`}
            </Hint>
            <Design.TableRowGroup title="Another way">
                <Design.TableRow
                    arrow
                    icon={<Icon name="LinkIcon" />}
                    label="Use a link"
                    onPress={() =>
                        nav.open(above => (
                            <LinkPage
                                model={model}
                                nav={above}
                                onAdded={nav.back}
                            />
                        ))
                    }
                    subLabel="For a sound file that is already on the web"
                />
            </Design.TableRowGroup>
        </Screen>
    )
}

/// LINK OF A SOUND FILE

const FileSteps = [
    'Put the sound file of the song on a file site that gives a direct link, such as catbox.moe.',
    'Copy the link of the file. It ends in .mp3, .m4a or the like.',
    'Come back here and tap Paste.',
]

const BusyTexts = {
    site: 'Asking the site…',
    sound: 'Loading the file…',
}

/** Gives the user's song a sound file that is on the web already. */
function LinkPage({ model, nav, onAdded }: AddPageProps) {
    const [text, setText] = useState('')
    /** Changes when the field gets a text that wasn't typed. */
    const [fieldKey, setFieldKey] = useState(0)
    const [error, setError] = useState<string>()
    const [busy, setBusy] = useState<keyof typeof BusyTexts>()
    const isOpen = useIsOpen()

    async function add(value: string) {
        if (busy) return
        const link = readFileLink(value)
        if ('problem' in link) return setError(link.problem)
        setError(undefined)

        if (!getSoundManager())
            return setError(
                "This Discord version can't play sounds for plugins, so the file can't be tried.",
            )

        setBusy('site')
        const check = await checkFile(link.file)
        if (!isOpen.current) return
        if (!check.ok) {
            setBusy(undefined)
            return setError(check.text)
        }

        // Tells whether the phone can play the file, and how long it is
        setBusy('sound')
        let duration = 0
        try {
            duration = await getPlayer().measure(getFileUrl(link.file), true)
        } catch {}
        if (!isOpen.current) return
        setBusy(undefined)
        if (!duration)
            return setError(
                "The phone couldn't read this file as sound. Try an .mp3 or .m4a file.",
            )

        getPlayer().stop()
        const seconds = Math.round(duration / 100) / 10
        if (!model.setFile(link.file, seconds))
            return setError('There is no song to give this file to.')
        toast(`The whole song is there (${showSeconds(seconds)})`)
        nav.back()
        onAdded?.()
    }

    async function paste() {
        let pasted = ''
        try {
            pasted = String((await Clipboard.getString()) ?? '').slice(0, 2000)
        } catch {}
        if (!isOpen.current) return

        setText(pasted)
        setFieldKey(key => key + 1)
        add(pasted)
    }

    return (
        <Screen nav={nav} title="Link of a sound file">
            <Hint>
                The card can also play a sound file that is on the web already,
                if you have a direct link to it.
            </Hint>
            <StepList steps={FileSteps} />
            <Design.TextInput
                defaultValue={text}
                errorMessage={error}
                isClearable
                key={fieldKey}
                label="Link of the sound file"
                onChange={(value: string) => {
                    setText(value)
                    setError(undefined)
                }}
                onClear={() => setText('')}
                placeholder="https://files.catbox.moe/abc123.mp3"
                status={error ? 'error' : 'default'}
            />
            <View style={{ gap: 10 }}>
                <Design.Button
                    disabled={!!busy}
                    onPress={paste}
                    text={busy ? BusyTexts[busy] : 'Paste'}
                />
                <Design.Button
                    disabled={!!busy || !text.trim()}
                    onPress={() => add(text)}
                    text="Use this link"
                    variant="secondary"
                />
            </View>
            <Hint>
                {`Everyone who plays your song loads the file from that site, so use one that you trust, and only sound that you may share. A file can have up to ${showSize(MaxBytes)}.`}
            </Hint>
        </Screen>
    )
}

/// SEARCH

const createRowStyles = () => {
    const { colors } = Tokens.default
    return Design.createStyles({
        row: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            padding: 8,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: colors.BORDER_SUBTLE,
            backgroundColor: colors.CARD_BACKGROUND_DEFAULT,
        },
        cover: {
            width: 44,
            height: 44,
            borderRadius: 8,
            backgroundColor: colors.BACKGROUND_MOD_NORMAL,
        },
        listen: {
            alignItems: 'center',
            justifyContent: 'center',
            width: 36,
            height: 36,
            borderRadius: 18,
            backgroundColor: colors.BACKGROUND_MOD_NORMAL,
        },
        icon: { tintColor: colors.INTERACTIVE_ICON_DEFAULT },
    })
}
let useRowStyles: ReturnType<typeof createRowStyles> | undefined

/** Songs of the search play as a whole, without a fade. */
const PlainClip: Clip = {
    start: 0,
    length: 0,
    fadeIn: 0,
    fadeOut: 0,
    repeat: false,
}
/** The tracks of the list have names of their own, apart from the user's song. */
const SearchMark = 'search:'

function ResultRow({ onPress, song }: { onPress(): void; song: FoundSong }) {
    useRowStyles ??= createRowStyles()
    const styles = useRowStyles()
    const { info, ref } = song

    const track = getTrack(SearchMark + getSongKey(ref), info, PlainClip)
    const state = usePlayState(track)
    const isPlaying = state.status === 'playing'

    return (
        <Pressable
            accessibilityHint="Makes this your profile song"
            accessibilityLabel={`${info.title} by ${info.artist}`}
            accessibilityRole="button"
            onPress={onPress}
            style={styles.row}
        >
            {info.cover ? (
                <Image
                    fadeDuration={0}
                    source={{ uri: info.cover }}
                    style={styles.cover}
                />
            ) : (
                <View style={styles.cover} />
            )}
            <View style={{ flex: 1, gap: 2 }}>
                <Design.Text
                    color="text-default"
                    lineClamp={1}
                    variant="text-sm/semibold"
                >
                    {info.title}
                </Design.Text>
                <Design.Text
                    color="text-muted"
                    lineClamp={1}
                    variant="text-xs/medium"
                >
                    {info.artist}
                </Design.Text>
            </View>
            {track && (
                <Pressable
                    accessibilityLabel={isPlaying ? 'Stop' : 'Listen'}
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() => getPlayer().toggle(track)}
                    style={styles.listen}
                >
                    {state.status === 'loading' ? (
                        <ActivityIndicator size="small" />
                    ) : (
                        <Image
                            fadeDuration={0}
                            source={getIcon(
                                isPlaying ? 'PauseIcon' : 'PlayIcon',
                            )}
                            style={[{ width: 18, height: 18 }, styles.icon]}
                        />
                    )}
                </Pressable>
            )}
        </Pressable>
    )
}

const SearchDelay = 450

type Search =
    | { kind: 'idle' }
    | { kind: 'loading' }
    | { kind: 'failed' }
    | { kind: 'done'; songs: FoundSong[] }

export function SearchPage({ model, nav, onAdded }: AddPageProps) {
    const [text, setText] = useState('')
    const [search, setSearch] = useState<Search>({ kind: 'idle' })

    const words = text.replace(/\s+/g, ' ').trim()
    useEffect(() => {
        if (words.length < 2) return setSearch({ kind: 'idle' })

        setSearch({ kind: 'loading' })
        const stopper = new AbortController()
        // Not for every letter
        const timer = setTimeout(() => {
            searchSongs(words, getStore(getLocale()), stopper.signal).then(
                songs => {
                    if (!stopper.signal.aborted)
                        setSearch({ kind: 'done', songs })
                },
                () => {
                    if (!stopper.signal.aborted) setSearch({ kind: 'failed' })
                },
            )
        }, SearchDelay)
        return () => {
            clearTimeout(timer)
            stopper.abort()
        }
    }, [words])

    // A song of the list doesn't go on in the settings
    useEffect(
        () => () => {
            const player = getPlayer()
            if (player.getState().id?.startsWith(SearchMark)) player.stop()
        },
        [],
    )

    return (
        <Screen nav={nav} title="Search a song">
            <SearchInput autoFocus onChange={setText} value={text} />
            {search.kind === 'idle' && (
                <Hint>
                    Type the name of a song or an artist. Tap a song to make it
                    yours, or its button to listen first.
                </Hint>
            )}
            {search.kind === 'loading' && <ActivityIndicator />}
            {search.kind === 'failed' && (
                <Hint>
                    The list of songs can't be reached now. Check your
                    connection and try again.
                </Hint>
            )}
            {search.kind === 'done' && !search.songs.length && (
                <Hint>No song with these words. Try fewer of them.</Hint>
            )}
            {search.kind === 'done' && search.songs.length > 0 && (
                <View style={{ gap: 8 }}>
                    {search.songs.map(song => (
                        <ResultRow
                            key={song.ref.id}
                            onPress={() => {
                                if (!chooseSong(model, song.ref, song.info))
                                    return
                                nav.back()
                                onAdded?.()
                            }}
                            song={song}
                        />
                    ))}
                </View>
            )}
            <Hint>
                Spotify has no search without an account, so this list comes
                from Apple Music. For a song from Spotify, paste its link.
            </Hint>
        </Screen>
    )
}
