import {
    BioLimit,
    countLetters,
    findSong,
    hide,
    withoutSong,
    withSong,
    writeCode,
} from './code'
import {
    getBio,
    getCurrentUserId,
    getFetchProfile,
    getProfile,
    getSaveProfile,
} from './discord'
import { isDiscordFile, isSameClip, isSameRef } from './song'
import type { SaveAnswer } from './discord'
import type { Shared } from './song'

/**
 * Puts the song on the user's profile, and takes it off again.
 *
 * The song is a hidden code at the end of "About Me". The text of the user is
 * never changed: it is read fresh from Discord right before, and only the code
 * is added or removed. If it can't be read fresh, nothing is saved, as an old
 * copy would overwrite what the user wrote somewhere else.
 */

export type ShareStatus =
    /** Discord hasn't loaded the profile yet. */
    | 'unknown'
    | 'off'
    /** The profile has this song, and it plays this way. */
    | 'on'
    /** The profile has another song, or it plays another way. */
    | 'old'

/** What others see, compared to what the user chose. */
export function getShareStatus(
    bio: string | undefined,
    { ref, clip, file }: Shared,
): ShareStatus {
    if (bio === undefined) return 'unknown'
    const found = findSong(bio)
    if (!found) return 'off'
    return isSameRef(found.ref, ref) &&
        isSameClip(found.clip, clip) &&
        found.file === file
        ? 'on'
        : 'old'
}

export type ShareResult =
    | { ok: true }
    | {
          ok: false
          /** For the user. */
          text: string
          /** Discord has no way to save here, so the user can paste the code. */
          isManual?: boolean
      }

const fail = (text: string, isManual?: boolean): ShareResult => ({
    ok: false,
    text,
    isManual,
})

/** The invisible text for the end of "About Me", to paste by hand. */
export const getManualCode = ({ ref, clip, file }: Shared) =>
    ` ${hide(writeCode(ref, clip, file))}`

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** How long Discord's list of profiles gets to take a fresh answer. */
const FreshWait = { step: 100, tries: 20 }

/** "About Me" as Discord's servers have it now. */
async function loadOwnBio(userId: string): Promise<string | ShareResult> {
    const fetchProfile = getFetchProfile()
    if (!fetchProfile)
        return fail(
            "This Discord version doesn't let plugins read your profile fresh, so it isn't safe to change it.",
            true,
        )

    const before = getProfile(userId)
    try {
        await fetchProfile(userId)
    } catch {
        return fail(
            "Discord couldn't load your profile. Check your connection and try again.",
        )
    }

    // The answer becomes a new profile in Discord's list, a moment later if Discord is busy
    for (let i = 0; i < FreshWait.tries && getProfile(userId) === before; i++)
        await sleep(FreshWait.step)

    const bio = getProfile(userId) === before ? undefined : getBio(userId)
    if (bio === undefined)
        return fail(
            "Discord hasn't loaded your profile yet. Open your profile once and try again.",
        )
    return bio
}

function describeRefusal(answer: SaveAnswer | undefined, isAdding: boolean) {
    const status = typeof answer?.status === 'number' ? answer.status : 0
    if (status === 429)
        return 'Discord asks you to wait a bit before changing your profile again.'
    if (status === 400 && isAdding)
        return 'Discord refused the change. About Me is probably too long for the song: shorten it a bit and try again.'
    if (status >= 400) return `Discord refused the change (error ${status}).`
    return "Discord didn't save the change. Check your connection and try again."
}

let isBusy = false

async function change(
    getNext: (bio: string) => string | ShareResult,
    isAdding: boolean,
): Promise<ShareResult> {
    if (isBusy) return fail('The last change is still being saved.')
    isBusy = true
    try {
        const userId = getCurrentUserId()
        if (!userId) return fail('Discord is still starting. Try again soon.')

        const save = getSaveProfile()
        if (!save)
            return fail(
                "This Discord version doesn't let plugins save About Me.",
                true,
            )

        const bio = await loadOwnBio(userId)
        if (typeof bio !== 'string') return bio

        const next = getNext(bio)
        if (typeof next !== 'string') return next
        if (next === bio) return { ok: true }

        let answer: SaveAnswer | undefined
        try {
            answer = await save({ bio: next })
        } catch {
            return fail(describeRefusal(undefined, isAdding))
        }

        // Discord answers with the text that it kept
        const kept =
            answer?.ok === true && typeof answer.body?.bio === 'string'
                ? answer.body.bio
                : getBio(userId)
        const hasSong = findSong(kept) !== undefined

        if (hasSong === isAdding) return { ok: true }
        if (answer?.ok === true)
            return fail(
                isAdding
                    ? 'Discord saved About Me, but took the hidden code out of it. So others can not see the song on this account.'
                    : "Discord saved About Me, but the song is still in it. Remove it in Discord's profile editor.",
            )
        return fail(describeRefusal(answer, isAdding))
    } finally {
        isBusy = false
    }
}

/** Shows the song to everyone who uses the plugin. */
export const shareSong = ({ ref, clip, file }: Shared) =>
    change(bio => {
        const next = withSong(bio, ref, clip, file)
        const tooMany = countLetters(next) - BioLimit
        if (tooMany <= 0) return next

        return fail(
            `About Me can hold ${BioLimit} letters, and the song needs ${
                countLetters(next) - countLetters(withoutSong(bio).trimEnd())
            } of them. Shorten your About Me by ${tooMany} ${
                tooMany === 1 ? 'letter' : 'letters'
            } and try again.${
                file && !isDiscordFile(file)
                    ? ' A shorter link of the sound file also makes room.'
                    : ''
            }`,
        )
    }, true)

/** Takes the song off the profile. The text of the user stays. */
export const unshareSong = () => change(bio => withoutSong(bio), false)
