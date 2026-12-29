import type { Clip } from './song'

/**
 * Plays one song at a time with the part of Discord that plays its own sounds.
 *
 * That part (DCDSoundManager) downloads a sound as a whole, keeps the newest
 * twenty on the phone, and plays it with Android's MediaPlayer. It can start,
 * pause, jump and change the volume, but it never tells where the sound is. So
 * the player keeps the time itself, and ends a part, fades and repeats with its
 * own clock.
 *
 * Discord names its copy of a sound after the last part of the address. Two
 * addresses that end the same way would share one copy, so the plugin only
 * takes sound files whose address ends in the name of a file.
 *
 * Three rules come from how Discord 352 and 360 wrote that part:
 * - A sound is only used after Discord said that it is loaded, and never after
 *   it was given back. Discord doesn't check, and the app would close.
 * - Every sound gets a number that was never used before, for the same reason.
 * - A part ends a bit before the file does. At the end of the file, Discord
 *   throws the sound away by itself, which also stops it if the plugin can't.
 */

export interface SoundManager {
    prepare(
        url: string,
        usage: string,
        key: number,
        callback: (
            error: unknown,
            details?: { duration?: number } | null,
        ) => void,
    ): void
    play(key: number): void
    pause(key: number): void
    release(key: number): void
    setVolume(key: number, volume: number): void
    /** In milliseconds. */
    setCurrentTime(key: number, time: number): void
}

const Needed = [
    'prepare',
    'play',
    'pause',
    'release',
    'setVolume',
    'setCurrentTime',
] as const

/** Whether this Discord has everything that the player uses. */
export const isSoundManager = (value: any): value is SoundManager =>
    value != null && Needed.every(name => typeof value[name] === 'function')

export interface Track {
    /** The song and how it plays. Another part of the same song is another track. */
    id: string
    url: string
    clip: Clip
    /**
     * The address of a sound file of a user's own, without `https://`.
     *
     * Such a file is a whole song from a site of the user's choice. It gets
     * more time to load, and a card checks it before it plays.
     */
    file?: string
    /**
     * Where the sound loads from now, if that isn't `url`.
     *
     * A file of Discord loads from a link that changes every day, while `url`
     * stays the name of the sound.
     */
    load?: string
    /** Starts this many seconds before the end of the part, to hear how it ends. */
    tail?: number
}

export type PlayStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'failed'

export interface PlayState {
    id?: string
    status: PlayStatus
    /** How much of the part had played at `since`, in milliseconds. */
    played: number
    /** When it went on from `played`. 0 unless it plays. */
    since: number
    /** How long the part is. 0 until the sound is loaded. */
    length: number
    /** Where the part starts in the sound, in milliseconds. */
    offset: number
    /** How long the whole sound is. 0 until it is loaded. */
    duration: number
}

export interface Player {
    getState(): PlayState
    subscribe(listener: () => void): () => void
    /** Starts the track, or pauses and goes on if it is the current one. */
    toggle(track: Track): void
    play(track: Track): void
    pause(): void
    stop(): void
    /** Follows a change of the volume setting. */
    updateVolume(): void
    /**
     * Loads a sound without playing it.
     *
     * @param name What to call the sound when telling its length, if not its address.
     * @returns How long it is, in milliseconds.
     */
    measure(url: string, isLong?: boolean, name?: string): Promise<number>
    /** Stops for good, such as when the plugin is turned off. */
    dispose(): void
}

interface Options {
    /** Nothing if this Discord can't play sounds for plugins. */
    getSound(): SoundManager | undefined
    /** From 0 to 1. */
    getVolume(): number
    now?(): number
    onError?(text: string, error: unknown): void
    /** Discord has loaded a sound. The time is in milliseconds. */
    onLoaded?(url: string, duration: number): void
}

export const Idle: PlayState = {
    status: 'idle',
    played: 0,
    since: 0,
    length: 0,
    offset: 0,
    duration: 0,
}

/** Discord counts its own sounds from zero. */
const FirstKey = 1_000_000_000
const KeyRange = 900_000_000

const LoadTimeout = 25_000
/** A whole song is some megabytes, and Discord downloads all of it first. */
const LongLoadTimeout = 120_000
/** Discord tells that a sound is loaded a moment before it has stored it. */
const SettleDelay = 80
/** A part ends this long before the file. */
const EndMargin = 300
const ShortestPart = 1000
const FadeStep = 50
const IdleStep = 500
/** The clock was so late that the file has ended. */
const LateBy = 400
const AssumedDuration = 30_000

interface Session {
    track: Track
    key: number
    sound: SoundManager
    phase: 'loading' | 'ready' | 'gone'
    /** All in milliseconds of the sound file. */
    duration: number
    start: number
    end: number
    fadeIn: number
    fadeOut: number
    /** Where the sound was at `since`. */
    position: number
    since: number
    isPlaying: boolean
    hasPlayed: boolean
    /** When Discord said that the sound is there. */
    loadedAt: number
    /** The volume that Discord has. */
    sent: number
    timer?: ReturnType<typeof setTimeout>
}

const clamp = (value: number, min: number, max: number) =>
    Math.min(max, Math.max(min, value))

export function createPlayer({
    getSound,
    getVolume,
    now = Date.now,
    onError,
    onLoaded,
}: Options): Player {
    let state = Idle
    let session: Session | undefined
    let isDisposed = false
    let nextKey = FirstKey + Math.floor(Math.random() * KeyRange)
    const listeners = new Set<() => void>()

    function set(next: PlayState) {
        state = next
        for (const listener of [...listeners]) listener()
    }

    /** A change of Discord can't break the page that shows the song. */
    function call(name: string, action: () => void) {
        try {
            action()
        } catch (error) {
            onError?.(`Discord's sound part failed at "${name}"`, error)
        }
    }

    function tell(url: string, duration: number) {
        try {
            onLoaded?.(url, duration)
        } catch (error) {
            onError?.("Couldn't keep how long a sound is", error)
        }
    }

    const getPosition = (own: Session) =>
        own.isPlaying ? own.position + (now() - own.since) : own.position

    /** From 0 to 1: quiet at the ends of the part that fade. */
    function getGain(own: Session, position: number) {
        const rise = own.fadeIn
            ? clamp((position - own.start) / own.fadeIn, 0, 1)
            : 1
        const fall = own.fadeOut
            ? clamp((own.end - position) / own.fadeOut, 0, 1)
            : 1
        const linear = Math.min(rise, fall)
        // Ears hear a straight line as a jump at the quiet end
        return linear * linear * (3 - 2 * linear)
    }

    function sendVolume(own: Session, gain: number, isForced = false) {
        const volume =
            Math.round(clamp(getVolume(), 0, 1) * clamp(gain, 0, 1) * 100) / 100
        if (!isForced && volume === own.sent) return
        own.sent = volume
        call('setVolume', () => own.sound.setVolume(own.key, volume))
    }

    /** Gives the sound back to Discord. Its number is never used again. */
    function release(own: Session) {
        clearTimeout(own.timer)
        own.isPlaying = false
        if (own.phase !== 'ready') return
        own.phase = 'gone'

        const giveBack = () => call('release', () => own.sound.release(own.key))
        const wait = own.loadedAt + SettleDelay - now()
        if (wait > 0) setTimeout(giveBack, wait)
        else giveBack()
    }

    function fail(own: Session) {
        if (session !== own) return
        session = undefined
        set({ ...Idle, id: own.track.id, status: 'failed' })
    }

    function finish(own: Session) {
        if (session === own) session = undefined
        release(own)
        set(Idle)
    }

    function schedule(own: Session) {
        clearTimeout(own.timer)
        const position = getPosition(own)
        const left = own.end - position

        const isFading =
            position - own.start < own.fadeIn || left <= own.fadeOut
        const delay = isFading
            ? FadeStep
            : Math.min(left - own.fadeOut, IdleStep)
        own.timer = setTimeout(() => tick(own), Math.max(10, delay))
    }

    function tick(own: Session) {
        if (session !== own || own.phase !== 'ready' || !own.isPlaying) return
        const position = getPosition(own)

        if (position > own.duration + LateBy) return finish(own)
        if (position >= own.end) {
            if (!own.track.clip.repeat) return finish(own)
            call('pause', () => own.sound.pause(own.key))
            return startAt(own, own.start, true)
        }

        sendVolume(own, getGain(own, position))
        schedule(own)
    }

    function startAt(own: Session, position: number, isJump: boolean) {
        own.position = position
        own.since = now()
        own.isPlaying = true

        sendVolume(own, getGain(own, position), true)
        if (isJump)
            call('setCurrentTime', () =>
                own.sound.setCurrentTime(own.key, Math.round(position)),
            )
        call('play', () => own.sound.play(own.key))
        own.hasPlayed = true

        set({
            id: own.track.id,
            status: 'playing',
            played: position - own.start,
            since: own.since,
            length: own.end - own.start,
            offset: own.start,
            duration: own.duration,
        })
        schedule(own)
    }

    /** Fits the part into the sound that came. */
    function begin(own: Session) {
        const { clip } = own.track
        const last = Math.max(0, own.duration - EndMargin)

        let start = clip.length ? Math.min(clip.start * 1000, last) : 0
        let end = clip.length
            ? Math.min(start + clip.length * 1000, last)
            : last
        // The sound can be shorter than the part was chosen for
        if (end - start < ShortestPart) {
            start = 0
            end = last
        }

        // Two fades that are longer than the part share it
        let fadeIn = Math.max(0, clip.fadeIn) * 1000
        let fadeOut = Math.max(0, clip.fadeOut) * 1000
        const room = end - start
        if (fadeIn + fadeOut > room) {
            const share = room / (fadeIn + fadeOut)
            fadeIn *= share
            fadeOut *= share
        }

        own.start = start
        own.end = end
        own.fadeIn = fadeIn
        own.fadeOut = fadeOut

        const tail = Number(own.track.tail)
        const first = tail > 0 ? Math.max(start, end - tail * 1000) : start
        startAt(own, first, first > 0)
    }

    function load(track: Track) {
        const sound = getSound()
        const own: Session = {
            track,
            key: nextKey++,
            sound: sound!,
            phase: 'loading',
            duration: 0,
            start: 0,
            end: 0,
            fadeIn: 0,
            fadeOut: 0,
            position: 0,
            since: 0,
            isPlaying: false,
            hasPlayed: false,
            loadedAt: 0,
            sent: -1,
        }
        session = own
        if (!sound) return fail(own)

        set({ ...Idle, id: track.id, status: 'loading' })

        const giveUp = setTimeout(
            () => {
                if (own.phase === 'loading') fail(own)
            },
            track.file ? LongLoadTimeout : LoadTimeout,
        )

        try {
            const from = track.load ?? track.url
            sound.prepare(from, 'media', own.key, (error, details) => {
                clearTimeout(giveUp)
                if (own.phase !== 'loading') return
                if (error != null) {
                    // Discord keeps nothing of a sound that didn't load
                    own.phase = 'gone'
                    return fail(own)
                }

                own.phase = 'ready'
                own.loadedAt = now()
                const duration = Number(details?.duration)
                own.duration = duration > 0 ? duration : AssumedDuration
                if (duration > 0) tell(track.url, duration)

                own.timer = setTimeout(() => {
                    // Stopped or replaced while it loaded
                    if (session !== own || isDisposed) release(own)
                    else begin(own)
                }, SettleDelay)
            })
        } catch (error) {
            clearTimeout(giveUp)
            own.phase = 'gone'
            onError?.("Discord's sound part didn't take the song", error)
            fail(own)
        }
    }

    function stop() {
        const own = session
        session = undefined
        // A sound that still loads is given back when it arrives
        if (own) release(own)
        if (state !== Idle) set(Idle)
    }

    function pause() {
        const own = session
        if (own?.phase !== 'ready' || !own.isPlaying) return

        own.position = Math.min(getPosition(own), own.end)
        own.isPlaying = false
        clearTimeout(own.timer)
        call('pause', () => own.sound.pause(own.key))

        set({
            id: own.track.id,
            status: 'paused',
            played: own.position - own.start,
            since: 0,
            length: own.end - own.start,
            offset: own.start,
            duration: own.duration,
        })
    }

    function play(track: Track) {
        if (isDisposed) return
        stop()
        load(track)
    }

    /** Has a sound of its own, so it doesn't touch the song that plays. */
    function measure(url: string, isLong = false, name = url) {
        return new Promise<number>((resolve, reject) => {
            const sound = getSound()
            if (!sound || isDisposed)
                return reject(new Error("Discord can't play sounds here"))

            const key = nextKey++
            const giveUp = setTimeout(
                () => reject(new Error('The sound took too long')),
                isLong ? LongLoadTimeout : LoadTimeout,
            )

            try {
                sound.prepare(url, 'media', key, (error, details) => {
                    clearTimeout(giveUp)
                    // Discord keeps nothing of a sound that didn't load
                    if (error != null)
                        return reject(new Error("The sound didn't load"))

                    // Also given back if nobody waits for the answer anymore
                    setTimeout(
                        () => call('release', () => sound.release(key)),
                        SettleDelay,
                    )
                    const duration = Number(details?.duration)
                    if (!(duration > 0))
                        return reject(new Error('The sound has no length'))
                    tell(name, duration)
                    resolve(duration)
                })
            } catch (error) {
                clearTimeout(giveUp)
                onError?.("Discord's sound part didn't take the song", error)
                reject(new Error("The sound didn't load"))
            }
        })
    }

    return {
        getState: () => state,
        subscribe(listener) {
            listeners.add(listener)
            return () => {
                listeners.delete(listener)
            }
        },
        toggle(track) {
            const own = session
            if (!own || own.track.id !== track.id) return play(track)

            // A second tap while it loads takes the first one back
            if (own.phase !== 'ready' || !own.hasPlayed) return stop()
            if (own.isPlaying) return pause()
            startAt(own, own.position, false)
        },
        play,
        pause,
        stop,
        updateVolume() {
            const own = session
            if (own?.phase === 'ready' && own.hasPlayed)
                sendVolume(own, getGain(own, getPosition(own)), true)
        },
        measure,
        dispose() {
            stop()
            isDisposed = true
            listeners.clear()
        },
    }
}
