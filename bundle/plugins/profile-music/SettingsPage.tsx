import { Design } from '@duskcord/discord/design'
import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { ServiceNames } from './Card'
import { findSong, withoutSong } from './code'
import {
    getCurrentUserId,
    getFetchProfile,
    useBio,
    useListening,
} from './discord'
import { EditPage, getWholeName } from './EditPage'
import {
    getActiveFile,
    getModel,
    getPlayer,
    getShared,
    useModelState,
    Volume,
} from './model'
import { chooseSpotifySong, SearchPage, SpotifyPage } from './pages'
import { Caption, Facts, Stage, Tiles } from './parts'
import { OwnCard } from './profile'
import { getManualCode, getShareStatus, shareSong, unshareSong } from './share'
import { describeClip, getSiteName } from './song'
import { loadSong } from './sources'
import {
    confirm,
    Hint,
    Icon,
    inform,
    NumberSlider,
    Pages,
    Screen,
    toast,
    useIsOpen,
} from './ui'
import type { PluginApi } from '@duskcord/plugins/types'
import type { Model, OwnSong, Storage } from './model'
import type { ShareResult, ShareStatus } from './share'
import type { Clip } from './song'
import type { Navigation } from './ui'

type Api = PluginApi<{ jsonStorage: Storage }>

export default function SettingsPage({ api }: { api: Api }) {
    const model = getModel(api.jsonStorage)
    // Nothing that was chosen stays only in memory when the page closes
    useEffect(() => () => model.flush(), [model])
    return <Pages>{nav => <HomePage model={model} nav={nav} />}</Pages>
}

const FactList = [
    {
        icon: 'TimerIcon',
        text: 'Music services share 30 seconds of each song and no more. For the whole song, choose its sound file from your phone under "Sound and timing".',
    },
    {
        icon: 'GlobeEarthIcon',
        text: 'Names, covers and the 30 seconds come straight from Spotify and Apple. The plugin has no server, and it tells them nothing about you.',
    },
    {
        icon: 'FileIcon',
        text: "A whole song is a sound file that its owner chose. It loads from Discord, or from a site of their choice. For a site that the plugin doesn't know, it asks you first.",
    },
    {
        icon: 'HeadphonesIcon',
        text: 'Only people who use Profile Music see and hear songs on profiles.',
    },
]

/**
 * A profile that already has a song gives it to a phone that has none.
 *
 * So a new phone, or the plugin after it was installed again, knows the song.
 */
function useSongOfProfile(
    model: Model,
    userId: string | undefined,
    bio: string | undefined,
    hasSong: boolean,
) {
    // The song of this phone comes first, and it isn't known before the file is read
    const isReady = model.isReady()
    useEffect(() => {
        if (hasSong || !userId || !isReady) return
        const found = findSong(bio)
        if (!found) return

        let isCurrent = true
        loadSong(found.ref).then(info => {
            if (!isCurrent || !info) return
            // The file came meanwhile, with the song of this phone
            if (model.get().song?.owner === userId) return
            model.adopt(userId, found.ref, info, found.clip, found.file)
        })
        return () => {
            isCurrent = false
        }
    }, [model, userId, bio, hasSong, isReady])
}

function HomePage({ model, nav }: { model: Model; nav: Navigation }) {
    const state = useModelState(model)
    const userId = getCurrentUserId()
    const bio = useBio(userId ?? '')
    const song = userId && state.song?.owner === userId ? state.song : undefined
    const status = song
        ? getShareStatus(bio, getShared(song, state.clip))
        : undefined

    useSongOfProfile(model, userId, bio, !!song)
    const openEditor = () =>
        nav.open(nav => <EditPage model={model} nav={nav} />)

    // Discord loads the user's own profile when they first look at it
    const isUnknown = bio === undefined
    useEffect(() => {
        if (!userId || !isUnknown) return
        try {
            Promise.resolve(getFetchProfile()?.(userId)).catch(() => {})
        } catch {}
    }, [userId, isUnknown])

    return (
        <Screen>
            <Stage
                note={
                    song
                        ? describeClip(state.clip, getWholeName(song))
                        : undefined
                }
                status={status}
            >
                {song && (
                    <OwnCard
                        bio={bio}
                        clip={state.clip}
                        model={model}
                        song={song}
                    />
                )}
            </Stage>
            {song && <HowItPlays onPress={openEditor} song={song} />}
            <AddSong
                hasSong={!!song}
                model={model}
                nav={nav}
                onAdded={openEditor}
            />
            {song && status && (
                <OnProfile
                    bio={bio}
                    clip={state.clip}
                    model={model}
                    song={song}
                    status={status}
                />
            )}
            <Others model={model} state={state} />
            <Facts facts={FactList} />
        </Screen>
    )
}

/// ADDING

/** The way to the page that sets up the sound, with what is chosen there now. */
function HowItPlays({ onPress, song }: { onPress(): void; song: OwnSong }) {
    const file = getActiveFile(song)
    const sound = file
        ? `The whole song, from your sound file on ${getSiteName(file)}`
        : song.info.preview
          ? `30 seconds from ${ServiceNames[song.ref.source]}`
          : 'No sound yet'

    return (
        <Design.TableRowGroup title="How it plays">
            <Design.TableRow
                arrow
                icon={<Icon name="WaveformIcon" />}
                label="Sound and timing"
                onPress={onPress}
                subLabel={`${sound}. Choose the whole song or a part of it, and how it fades.`}
            />
        </Design.TableRowGroup>
    )
}

function AddSong({
    hasSong,
    model,
    nav,
    onAdded,
}: {
    hasSong: boolean
    model: Model
    nav: Navigation
    /** Opens the page that sets up the sound of the new song. */
    onAdded(): void
}) {
    const listening = useListening()
    const [isBusy, setBusy] = useState(false)
    const isOpen = useIsOpen()

    async function addListening() {
        if (!listening)
            return toast(
                "Discord doesn't show a song from Spotify now. Play one, with Spotify connected to Discord.",
            )

        setBusy(true)
        const isAdded = await chooseSpotifySong(
            model,
            listening.id,
            listening,
        ).catch(() => false)
        if (!isOpen.current) return
        setBusy(false)
        if (isAdded) onAdded()
    }

    return (
        <View style={{ gap: 10 }}>
            <Caption>{hasSong ? 'Change the song' : 'Add a song'}</Caption>
            <Tiles
                tiles={[
                    {
                        icon: 'SpotifyNeutralIcon',
                        label: 'Playing now',
                        text: listening?.title ?? 'Nothing on Spotify',
                        isBusy,
                        isDisabled: !listening,
                        onPress: addListening,
                    },
                    {
                        icon: 'LinkIcon',
                        label: 'Spotify link',
                        text: 'Paste a link',
                        onPress: () =>
                            nav.open(nav => (
                                <SpotifyPage
                                    model={model}
                                    nav={nav}
                                    onAdded={onAdded}
                                />
                            )),
                    },
                    {
                        icon: 'MagnifyingGlassIcon',
                        label: 'Search',
                        text: 'Any song',
                        onPress: () =>
                            nav.open(nav => (
                                <SearchPage
                                    model={model}
                                    nav={nav}
                                    onAdded={onAdded}
                                />
                            )),
                    },
                ]}
            />
        </View>
    )
}

/// ON THE PROFILE

const StatusRows: Record<ShareStatus, { label: string; text: string }> = {
    on: {
        label: 'Everyone with Profile Music sees your song',
        text: 'It is written at the end of your About Me, in letters that no font draws.',
    },
    old: {
        label: 'Others still see what you chose before',
        text: 'You changed the song or how it plays. Update your profile to show that.',
    },
    off: {
        label: 'Only you see your song',
        text: 'Show it on your profile, and everyone with Profile Music sees it there.',
    },
    unknown: {
        label: 'Checking your profile…',
        text: "Discord hasn't loaded your profile yet.",
    },
}

const Failed: ShareResult = {
    ok: false,
    text: 'Something went wrong. Try again.',
}

function OnProfile({
    bio,
    clip,
    model,
    song,
    status,
}: {
    bio: string | undefined
    clip: Clip
    model: Model
    song: OwnSong
    status: ShareStatus
}) {
    const [isSaving, setSaving] = useState(false)
    const [isManual, setManual] = useState(false)
    const isOpen = useIsOpen()

    /** @returns Whether the profile changed. */
    async function run(action: () => Promise<ShareResult>, done: string) {
        if (isSaving) return false
        setSaving(true)
        const result = await action().catch(() => Failed)
        if (isOpen.current) setSaving(false)

        if (result.ok) {
            toast(done)
            return true
        }
        if (result.isManual && isOpen.current) setManual(true)
        inform({ title: "Couldn't change your profile", content: result.text })
        return false
    }

    const shared = getShared(song, clip)
    const share = () =>
        run(() => shareSong(shared), 'Your song is on your profile')
    const unshare = () => run(unshareSong, 'Took the song off your profile')

    const isEmpty = bio !== undefined && !withoutSong(bio).trim()
    const askToShare = () =>
        confirm({
            title: 'Show the song on your profile?',
            content: `Others can only see your song if it is part of your profile. So the plugin adds a short code to the end of your About Me. No font draws its letters, so your text looks the same as before.${
                isEmpty
                    ? ' Your About Me is empty, so it will show a music note.'
                    : ''
            } You can take it off again at any time.`,
            action: 'Show it',
            onConfirm: share,
        })

    const remove = () =>
        confirm({
            title: 'Remove your song?',
            content:
                status === 'off'
                    ? 'The card goes away from your own page.'
                    : 'It also comes off your profile, so others no longer see it.',
            action: 'Remove',
            isDangerous: true,
            async onConfirm() {
                // A song that stays on the profile would come back from there
                if (status !== 'off' && !(await unshare())) return
                getPlayer().stop()
                model.removeSong()
            },
        })

    const row = StatusRows[status]
    const isShared = status === 'on' || status === 'old'
    return (
        <View style={{ gap: 12 }}>
            <Design.TableRowGroup title="On your profile">
                <Design.TableRow
                    icon={
                        <Icon
                            name={status === 'on' ? 'EyeIcon' : 'EyeSlashIcon'}
                        />
                    }
                    label={row.label}
                    subLabel={row.text}
                />
            </Design.TableRowGroup>
            {status !== 'on' && (
                <Design.Button
                    disabled={isSaving}
                    onPress={status === 'old' ? share : askToShare}
                    text={
                        isSaving
                            ? 'Saving…'
                            : status === 'old'
                              ? 'Update my profile'
                              : 'Show on my profile'
                    }
                />
            )}
            {isShared && (
                <Design.Button
                    disabled={isSaving}
                    onPress={unshare}
                    text="Take it off my profile"
                    variant="secondary"
                />
            )}
            {isManual && (
                <>
                    <Hint>
                        This Discord version doesn't let the plugin save About
                        Me. You can do it by hand: copy the hidden code, open
                        Edit Profile, and paste it at the very end of your About
                        Me.
                    </Hint>
                    <Design.Button
                        onPress={() => {
                            Clipboard.setString(getManualCode(shared))
                            toast(
                                'Copied. Paste it at the end of your About Me.',
                            )
                        }}
                        text="Copy the hidden code"
                        variant="secondary"
                    />
                </>
            )}
            <Design.Button
                disabled={isSaving}
                onPress={remove}
                text="Remove my song"
                variant="destructive"
            />
        </View>
    )
}

/// OTHER PEOPLE

function Others({ model, state }: { model: Model; state: Storage }) {
    return (
        <View style={{ gap: 12 }}>
            <Design.TableRowGroup title="Songs of other people">
                <Design.TableSwitchRow
                    icon={<Icon name="UserIcon" />}
                    label="Show songs on profiles"
                    onValueChange={model.setShowOthers}
                    subLabel="Asks the music service about a song when you open a profile that has one"
                    value={state.showOthers}
                />
                <Design.TableSwitchRow
                    disabled={!state.showOthers}
                    icon={<Icon name="PlayIcon" />}
                    label="Start by itself"
                    onValueChange={model.setAutoplay}
                    subLabel="Plays the song as soon as you open a profile. Music of other apps goes on under it"
                    value={state.autoplay}
                />
            </Design.TableRowGroup>
            <NumberSlider
                label="Volume"
                max={Volume.max}
                min={Volume.min}
                onChange={model.setVolume}
                step={Volume.step}
                text={`${state.volume}%`}
                value={state.volume}
            />
        </View>
    )
}
