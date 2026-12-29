import { getSongKey } from '../song'
import { loadAppleSong } from './apple'
import { loadSpotifySong } from './spotify'
import { WebError } from './web'
import type { SongInfo, SongRef } from '../song'

/**
 * What the plugin knows about songs, so that it asks a music service once.
 *
 * A profile only carries the number of a song. The names, the cover and the
 * sound come from the service when someone first looks at the profile.
 */

/** Names and covers don't change. This is for sounds that a service moves. */
const KeepFor = 6 * 60 * 60_000
/** A song that wasn't there is asked for again after this. */
const RetryAfter = 2 * 60_000
const MaxKnown = 200

interface Known {
    info?: SongInfo
    until: number
}

const known = new Map<string, Known>()
const loading = new Map<string, Promise<SongInfo | undefined>>()

function keep(key: string, info: SongInfo | undefined) {
    known.delete(key)
    known.set(key, {
        info,
        until: Date.now() + (info ? KeepFor : RetryAfter),
    })
    // The oldest goes first
    for (const old of known.keys()) {
        if (known.size <= MaxKnown) break
        known.delete(old)
    }
}

/**
 * Whether a service said that it doesn't have the song.
 *
 * Anything else is a service that couldn't be reached, or that is busy: the
 * song is probably there, so that isn't kept as an answer.
 */
const isGone = (error: unknown) =>
    error instanceof WebError &&
    (error.status === 400 || error.status === 404 || error.status === 410)

/** A song that is already known, without asking. `null` if it isn't there. */
export function getKnownSong(ref: SongRef): SongInfo | null | undefined {
    const entry = known.get(getSongKey(ref))
    if (!entry || entry.until < Date.now()) return
    return entry.info ?? null
}

/** Remembers a song that the user chose, as its details are already here. */
export const rememberSong = (ref: SongRef, info: SongInfo) =>
    keep(getSongKey(ref), info)

/**
 * The details of a song. Nothing if the service doesn't have it or can't be reached.
 *
 * After a service that couldn't be reached, `getKnownSong` still knows nothing
 * about the song, and the next call asks again.
 */
export function loadSong(ref: SongRef): Promise<SongInfo | undefined> {
    const key = getSongKey(ref)
    const ready = getKnownSong(ref)
    if (ready !== undefined) return Promise.resolve(ready ?? undefined)

    const running = loading.get(key)
    if (running) return running

    const load = ref.source === 'apple' ? loadAppleSong : loadSpotifySong
    const request = load(ref).then(
        info => {
            if (loading.get(key) === request) loading.delete(key)
            keep(key, info)
            return info
        },
        (error: unknown) => {
            if (loading.get(key) === request) loading.delete(key)
            if (isGone(error)) keep(key, undefined)
            return undefined
        },
    )
    loading.set(key, request)
    return request
}

/** Forgets everything, such as when the plugin stops. */
export function forgetSongs() {
    known.clear()
    loading.clear()
}
