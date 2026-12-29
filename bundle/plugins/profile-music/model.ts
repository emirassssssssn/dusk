import { useSyncExternalStore } from 'react'
import { getCurrentUserId, getSoundManager } from './discord'
import { deleteSound, PlaceName } from './hosting'
import { createPlayer } from './player'
import {
    DefaultClip,
    fixClip,
    fixFile,
    fixRef,
    getFileUrl,
    getSite,
    isDiscordFile,
    isKnownSite,
    isSameClip,
    isSameRef,
    PreviewSeconds,
} from './song'
import { rememberSong } from './sources'
import { fixInfo } from './sources/hosts'
import { toast } from './ui'
import type { PluginApi } from '@duskcord/plugins/types'
import type { Player, Track } from './player'
import type { Clip, Shared, SongInfo, SongRef } from './song'

/**
 * The settings while the plugin runs.
 *
 * A slider changes them many times a second, for the card and the sound.
 * The file is written a moment later, not for each step.
 */

/** A sound file of the user's own, for the whole song. */
export interface OwnFile {
    /** Without `https://`. */
    address: string
    /** How long the sound is. 0 until this phone has loaded it once. */
    seconds: number
    /**
     * The message that holds the file, if this phone put it on Discord.
     *
     * With it, the plugin can delete the file again.
     */
    message?: string
}

/** The group on Discord that holds the sound files of an account. Only that account is in it. */
export interface Place {
    owner: string
    channel: string
}

/** The song that the user chose, with what the music service said about it. */
export interface OwnSong {
    /** The account that chose it, as a phone can have several. */
    owner: string
    ref: SongRef
    info: SongInfo
    file?: OwnFile
    /** Plays the file and not the 30 seconds of the music service. */
    usesFile?: boolean
}

export interface Storage {
    song?: OwnSong | null
    clip: Clip
    /** Shows the songs of other people on their profiles. */
    showOthers: boolean
    /** Starts the song of a profile by itself. */
    autoplay: boolean
    /** From 10 to 100. */
    volume: number
    /** Sites that the user let sound files load from. */
    sites: string[]
    /** Where the plugin keeps the sound files that the user chose from the phone. */
    place?: Place
}

export const Volume = { min: 10, max: 100, step: 5, default: 80 }

export const Defaults: Storage = {
    clip: DefaultClip,
    showOthers: true,
    autoplay: false,
    volume: Volume.default,
    sites: [],
}

const MaxSites = 100
const Site = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/

const isId = (value: unknown): value is string =>
    typeof value === 'string' && /^\d{5,25}$/.test(value)

function fixOwnFile(value: unknown): OwnFile | undefined {
    if (typeof value !== 'object' || value === null) return
    const { address, seconds, message } = value as Record<string, unknown>

    const file = fixFile(address)
    if (!file) return
    const isKnown =
        typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
    const own: OwnFile = { address: file, seconds: isKnown ? seconds : 0 }
    // Only a file of Discord sits in a message
    if (isId(message) && isDiscordFile(file)) own.message = message
    return own
}

function fixPlace(value: unknown): Place | undefined {
    if (typeof value !== 'object' || value === null) return
    const { owner, channel } = value as Record<string, unknown>
    if (isId(owner) && isId(channel)) return { owner, channel }
}

function fixSong(value: unknown): OwnSong | undefined {
    if (typeof value !== 'object' || value === null) return
    const { owner, ref, info, file, usesFile } = value as Record<
        string,
        unknown
    >

    const song = fixRef(ref)
    const details = song && fixInfo(song.source, info)
    if (!isId(owner) || !song || !details) return

    const own = fixOwnFile(file)
    return own
        ? { owner, ref: song, info: details, file: own, usesFile: !!usesFile }
        : { owner, ref: song, info: details }
}

export function fixVolume(value: unknown) {
    if (typeof value !== 'number' || !Number.isFinite(value))
        return Volume.default
    const steps = Math.round(value / Volume.step) * Volume.step
    return Math.min(Volume.max, Math.max(Volume.min, steps))
}

function fixSites(value: unknown) {
    if (!Array.isArray(value)) return []
    const sites = value.filter(
        (site): site is string =>
            typeof site === 'string' && site.length <= 80 && Site.test(site),
    )
    return [...new Set(sites)].slice(-MaxSites)
}

/** The address of the sound file that the song plays from, if it plays from one. */
export const getActiveFile = (song: OwnSong | undefined) =>
    song?.usesFile ? song.file?.address : undefined

/** What the profile says about the user's song, once it is shown there. */
export const getShared = (song: OwnSong, clip: Clip): Shared => ({
    ref: song.ref,
    clip,
    file: getActiveFile(song),
})

/// HOW LONG SOUNDS ARE
// Discord tells it when it has loaded a sound

const durations = new Map<string, number>()
const MaxDurations = 100

/**
 * How long the sound of the user's song is, in seconds.
 *
 * 0 for a sound file that this phone hasn't loaded yet.
 */
export function getTotal(song: OwnSong) {
    const file = getActiveFile(song)
    if (file) return song.file!.seconds || durations.get(getFileUrl(file)) || 0

    const { preview } = song.info
    return (preview && durations.get(preview)) || PreviewSeconds
}

/** Settings that are safe to use, whatever the file holds. */
export function normalizeStorage(value: unknown): Storage {
    const saved = (
        typeof value === 'object' && value !== null ? value : {}
    ) as Record<string, unknown>

    const song = fixSong(saved.song)
    return {
        song,
        clip: fixClip(
            saved.clip ?? DefaultClip,
            song ? getTotal(song) : undefined,
        ),
        showOthers: saved.showOthers !== false,
        autoplay: saved.autoplay === true,
        volume: fixVolume(saved.volume),
        sites: fixSites(saved.sites),
        place: fixPlace(saved.place),
    }
}

const isSameInfo = (a: SongInfo, b: SongInfo) =>
    a.title === b.title &&
    a.artist === b.artist &&
    a.cover === b.cover &&
    a.preview === b.preview &&
    a.color === b.color &&
    a.link === b.link

export type JsonStorage = PluginApi<{ jsonStorage: Storage }>['jsonStorage']

const SaveDelay = 600

/** How often the file is asked for again if the phone can't read it, and how long between. */
const Reading = { tries: 4, wait: 700 }

/** The parts of the settings. */
const Parts = [
    'song',
    'clip',
    'showOthers',
    'autoplay',
    'volume',
    'sites',
    'place',
] as const satisfies readonly (keyof Storage)[]

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Deletes a sound file from Discord that the user's song doesn't use anymore,
 * so that nothing piles up in their group.
 *
 * Only a file that this phone put there, and only for the account that owns it.
 */
function dropFile(old: OwnSong | undefined, next: OwnSong | undefined) {
    const file = old?.file
    if (!file?.message || next?.file?.address === file.address) return
    if (old?.owner !== getCurrentUserId()) return

    deleteSound(file.address, file.message).then(
        isGone => {
            if (!isGone)
                toast(
                    `Discord didn't delete the sound file from before. You can delete it in your group "${PlaceName}".`,
                )
        },
        () => {},
    )
}

export function createModel(storage: JsonStorage) {
    let state = normalizeStorage(storage.cache ?? Defaults)
    const listeners = new Set<() => void>()
    let saveTimer: ReturnType<typeof setTimeout> | undefined

    /**
     * Whether the file was read.
     *
     * Duskcord reads it while Discord starts, and the plugin can start before
     * that is done. Until then the settings are the ones of a new phone, and
     * nothing is written: it would replace the file, and the song in it.
     */
    let isReady = storage.cache != null
    /** What the user changed before the file was read. That wins over the file. */
    const early = new Set<(typeof Parts)[number]>()

    const tell = () => {
        for (const listener of [...listeners]) listener()
    }
    const saveSoon = () => {
        clearTimeout(saveTimer)
        saveTimer = setTimeout(save, SaveDelay)
    }

    /** The settings of the file, once. */
    function take(saved: unknown) {
        if (isReady) return
        isReady = true

        const now = state
        const changed: Partial<Storage> = Object.fromEntries(
            [...early].map(part => [part, now[part]]),
        )
        const merged = { ...normalizeStorage(saved ?? Defaults), ...changed }

        // Times of one song don't fit another
        state =
            early.has('song') === early.has('clip')
                ? merged
                : {
                      ...merged,
                      clip: fixClip(
                          merged.clip,
                          merged.song ? getTotal(merged.song) : undefined,
                      ),
                  }
        if (early.size) saveSoon()
        early.clear()
        tell()
    }

    let isReading = false

    /**
     * Reads the file, a few times if the phone can't.
     *
     * Without the file the plugin goes on in memory, and asks again with the
     * next change. It never writes over a file that it couldn't read.
     */
    async function read() {
        if (isReady || isReading) return
        isReading = true
        try {
            for (let attempt = 1; !isReady; attempt++) {
                try {
                    // Duskcord may already be reading it. Asking again gives the same file.
                    const saved = storage.cache ?? (await storage.get())
                    return take(storage.cache ?? saved)
                } catch (error) {
                    if (attempt >= Reading.tries)
                        return console.error(
                            'Profile Music',
                            "Couldn't read the settings",
                            error,
                        )
                    await sleep(Reading.wait)
                }
            }
        } finally {
            isReading = false
        }
    }
    void read()

    function save() {
        saveTimer = undefined
        // Merging would keep a song that was removed
        storage
            .set({ ...state, song: state.song ?? null }, true)
            .catch((error: unknown) =>
                console.error(
                    'Profile Music',
                    "Couldn't save the settings",
                    error,
                ),
            )
    }

    function set(next: Storage) {
        dropFile(state.song ?? undefined, next.song ?? undefined)
        if (!isReady)
            for (const part of Parts)
                if (next[part] !== state[part]) early.add(part)
        state = next
        if (isReady) saveSoon()
        else void read()
        tell()
    }

    /** Another sound has other times, so the song plays as a whole again. */
    const wholeClip = (): Clip => ({ ...state.clip, start: 0, length: 0 })

    function withSite(site: string) {
        if (!Site.test(site) || isKnownSite(site)) return state.sites
        if (state.sites.includes(site)) return state.sites
        return [...state.sites, site].slice(-MaxSites)
    }

    return {
        get: () => state,
        /** Whether the settings are the ones of the file. Before that, a song can be missing. */
        isReady: () => isReady,
        subscribe(listener: () => void) {
            listeners.add(listener)
            return () => {
                listeners.delete(listener)
            }
        },
        /** Writes the file now, if something waits. */
        flush() {
            if (!saveTimer) return
            clearTimeout(saveTimer)
            save()
        },

        /** A new song starts with its 30 seconds as a whole. */
        setSong(owner: string, ref: SongRef, info: SongInfo) {
            const song = fixSong({ owner, ref, info })
            if (!song) return false

            rememberSong(song.ref, song.info)
            const old = state.song
            const isSame = old?.owner === owner && isSameRef(old.ref, ref)
            set({
                ...state,
                // The same song keeps its sound file
                song: isSame
                    ? { ...song, file: old.file, usesFile: old.usesFile }
                    : song,
                clip: isSame ? state.clip : wholeClip(),
            })
            return true
        },
        removeSong() {
            if (state.song) set({ ...state, song: undefined })
        },
        /** What the music service says now, as it can move a cover or a sound. */
        refreshInfo(ref: SongRef, info: SongInfo) {
            const { song } = state
            if (!song || !isSameRef(song.ref, ref)) return
            const fresh = fixInfo(ref.source, info)
            if (!fresh) return

            // An answer can come without the sound or the artist. Rather the old ones than none.
            const old = song.info
            const merged: SongInfo = {
                ...fresh,
                artist: fresh.artist || old.artist,
                cover: fresh.cover ?? old.cover,
                preview: fresh.preview ?? old.preview,
                color: fresh.color ?? old.color,
            }
            if (!isSameInfo(old, merged))
                set({ ...state, song: { ...song, info: merged } })
        },

        /**
         * Gives the song a sound file of the user's own, and plays from it.
         *
         * @param seconds How long the sound is. 0 if this phone hasn't loaded it.
         * @param message The message on Discord that holds the file.
         */
        setFile(address: string, seconds: number, message?: string) {
            const { song } = state
            const file = fixOwnFile({ address, seconds, message })
            if (!song || !file) return false

            const isSame =
                song.usesFile === true && song.file?.address === file.address
            set({
                ...state,
                song: { ...song, file, usesFile: true },
                clip: isSame ? fixClip(state.clip, file.seconds) : wholeClip(),
                // The user chose this site themselves
                sites: withSite(getSite(file.address)),
            })
            return true
        },
        /** Switches between the sound file and the 30 seconds of the music service. */
        useFile(usesFile: boolean) {
            const { song } = state
            if (!song?.file || !!song.usesFile === usesFile) return
            set({ ...state, song: { ...song, usesFile }, clip: wholeClip() })
        },
        removeFile() {
            const { song } = state
            if (!song?.file) return
            const { file: _, usesFile, ...rest } = song
            set({
                ...state,
                song: rest,
                clip: usesFile ? wholeClip() : state.clip,
            })
        },
        /** Discord has loaded the sound file and knows how long it is. */
        setFileSeconds(address: string, seconds: number) {
            const { song } = state
            if (!song?.file || song.file.address !== address) return
            if (!(seconds > 0) || song.file.seconds === seconds) return

            const next = { ...song, file: { ...song.file, seconds } }
            set({
                ...state,
                song: next,
                clip: fixClip(state.clip, getTotal(next)),
            })
        },

        /** @param change Only the parts that change. */
        setClip(change: Partial<Clip>) {
            const total = state.song ? getTotal(state.song) : undefined
            const clip = fixClip({ ...state.clip, ...change }, total)
            if (!isSameClip(clip, state.clip)) set({ ...state, clip })
        },
        /**
         * The song as a profile has it, for a phone that has none.
         *
         * @param file The address of the sound file on the profile.
         */
        adopt(
            owner: string,
            ref: SongRef,
            info: SongInfo,
            clip: Clip,
            file?: string,
        ) {
            const song = fixSong({
                owner,
                ref,
                info,
                file: file ? { address: file, seconds: 0 } : undefined,
                usesFile: true,
            })
            if (!song) return false

            rememberSong(song.ref, song.info)
            // The times of a sound file are kept as they are until it is loaded
            set({
                ...state,
                song,
                clip: fixClip(clip, getTotal(song) || undefined),
            })
            return true
        },

        setShowOthers(showOthers: boolean) {
            if (showOthers !== state.showOthers) set({ ...state, showOthers })
        },
        setAutoplay(autoplay: boolean) {
            if (autoplay !== state.autoplay) set({ ...state, autoplay })
        },
        setVolume(value: number) {
            const volume = fixVolume(value)
            if (volume === state.volume) return
            set({ ...state, volume })
            running.player?.updateVolume()
        },
        /** The user agreed to load sound files from this site. */
        allowSite(site: string) {
            const sites = withSite(site)
            if (sites !== state.sites) set({ ...state, sites })
        },
        /** The group on Discord that holds the sound files of this account from now on. */
        setPlace(owner: string, channel: string) {
            const place = fixPlace({ owner, channel })
            if (!place) return
            const old = state.place
            if (old?.owner !== owner || old.channel !== channel)
                set({ ...state, place })
        },
    }
}

export type Model = ReturnType<typeof createModel>

/** The parts of the running plugin, so that its page and the profiles agree. */
export const running: { model?: Model; player?: Player } = {}

/** The page can open before the plugin runs. Then it changes only the file. */
export function getModel(storage: JsonStorage) {
    return (running.model ??= createModel(storage))
}

export const useModelState = (model: Model) =>
    useSyncExternalStore(model.subscribe, model.get)

/** Whether sound files may load from this site without asking. */
export const isAllowedSite = (site: string) =>
    isKnownSite(site) || !!running.model?.get().sites.includes(site)

/** Keeps how long a sound is. The time is in milliseconds. */
export function noteDuration(url: string, duration: number) {
    const seconds = Math.round(duration / 100) / 10
    if (!(seconds > 0)) return

    durations.delete(url)
    durations.set(url, seconds)
    for (const old of durations.keys()) {
        if (durations.size <= MaxDurations) break
        durations.delete(old)
    }

    const file = running.model?.get().song?.file
    if (file && getFileUrl(file.address) === url)
        running.model?.setFileSeconds(file.address, seconds)
}

export const forgetDurations = () => durations.clear()

/** One player for all cards, so that two songs never play together. */
export function getPlayer() {
    return (running.player ??= createPlayer({
        getSound: getSoundManager,
        getVolume: () => (running.model?.get().volume ?? Volume.default) / 100,
        onError: (text, error) => console.error('Profile Music', text, error),
        onLoaded: noteDuration,
    }))
}

/// WHETHER THE PLUGIN RUNS
// Cards that are on the screen go away when the plugin is turned off

let isRunning = false
const powerListeners = new Set<() => void>()

export function setRunning(value: boolean) {
    if (value === isRunning) return
    isRunning = value
    for (const listener of [...powerListeners]) listener()
}

const subscribeToPower = (listener: () => void) => {
    powerListeners.add(listener)
    return () => {
        powerListeners.delete(listener)
    }
}

export const useRunning = () =>
    useSyncExternalStore(subscribeToPower, () => isRunning)

/// TRACKS

/**
 * What the player gets for a song. Nothing if there is no sound for it.
 *
 * @param key One name for the song. Every track of it starts with that name.
 * @param file The address of the owner's sound file, for the whole song.
 */
export function getTrack(
    key: string,
    info: SongInfo | undefined,
    clip: Clip,
    file?: string,
): Track | undefined {
    const url = file ? getFileUrl(file) : info?.preview
    if (!url) return

    const { start, length, fadeIn, fadeOut, repeat } = clip
    const how = [start, length, fadeIn, fadeOut, repeat ? 1 : 0].join('|')
    return { id: `${key}|${file ?? ''}|${how}`, url, clip, file }
}

/** Whether the player's song is this one, however it plays. */
export const isTrackOf = (id: string | undefined, key: string) =>
    !!id?.startsWith(`${key}|`)
