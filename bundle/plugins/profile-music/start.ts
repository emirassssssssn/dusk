import { useRef, useState } from 'react'
import { refreshLink } from './hosting'
import { getPlayer, isAllowedSite, running } from './model'
import { getSite } from './song'
import { checkFile, getKnownUrl } from './sources/file'
import { confirm, toast, useIsOpen } from './ui'
import type { Track } from './player'

/**
 * Starts songs for cards and buttons.
 *
 * The 30 seconds of a song come from the music service. A whole song is a
 * sound file that the owner of the profile chose: one that Discord keeps, or
 * one on a site of their choice. Loading from a site shows it the internet
 * address of the phone, so for a site that the plugin doesn't know, the user
 * is asked once. And no file is loaded before its place said that it is a
 * file, and how big it is.
 */

/** The track as the player loads it: a file of Discord from the link that works now. */
const from = (track: Track, url: string): Track =>
    url === track.url ? track : { ...track, load: url }

/**
 * Starts a song again without asking anyone, such as after a change of its
 * settings.
 *
 * @returns `false` if the sound file needs a new link first.
 */
export function startAgain(track: Track) {
    const url = track.file ? getKnownUrl(track.file) : track.url
    if (!url) return false
    getPlayer().play(from(track, url))
    return true
}

export interface Starter {
    /** Plays, pauses or goes on, like a tap on the card. */
    press(): void
    /** The site of the sound file is being asked about it. */
    isChecking: boolean
}

/**
 * @param onFileFailed Gets why a sound file can't play. Without it, the reason is shown.
 */
export function useStarter(
    track: Track | undefined,
    onFileFailed?: (reason: string) => void,
): Starter {
    const [checking, setChecking] = useState<string>()
    const isOpen = useIsOpen()
    /** Changes when a check isn't wanted anymore. */
    const turn = useRef(0)
    const latest = useRef({ track, onFileFailed })
    latest.current = { track, onFileFailed }

    async function load(own: Track) {
        const mine = ++turn.current
        setChecking(own.id)
        const check = await checkFile(own.file!, refreshLink)

        // The card went away, was tapped again, or shows another song now
        if (!isOpen.current || mine !== turn.current) return
        setChecking(undefined)
        if (latest.current.track?.id !== own.id) return

        if (check.ok) return getPlayer().play(from(own, check.url))
        const tell = latest.current.onFileFailed ?? toast
        tell(check.text)
    }

    function press() {
        if (!track) return
        const player = getPlayer()
        // Pausing and going on never asks again
        if (!track.file || player.getState().id === track.id)
            return player.toggle(track)

        // A second tap while the site is asked takes the first one back
        if (checking !== undefined) {
            turn.current++
            return setChecking(undefined)
        }

        const site = getSite(track.file)
        if (isAllowedSite(site)) return void load(track)
        confirm({
            title: 'Load the sound from this site?',
            content: `The whole song is a sound file on ${site}, which the owner of this song chose. Profile Music doesn't know that site. Like every site that you open, it sees the internet address of your phone when the file loads.`,
            action: 'Play',
            onConfirm() {
                running.model?.allowSite(site)
                load(track)
            },
        })
    }

    return {
        press,
        isChecking: checking !== undefined && checking === track?.id,
    }
}

/**
 * Starts a song by itself, if nothing else plays.
 *
 * A sound file only starts from a site that needs no question.
 *
 * @param isWanted Whether the card is still there after the site answered.
 */
export async function startQuietly(track: Track, isWanted: () => boolean) {
    let url = track.url
    if (track.file) {
        if (!isAllowedSite(getSite(track.file))) return
        const check = await checkFile(track.file, refreshLink)
        if (!check.ok || !isWanted()) return
        url = check.url
    }

    const player = getPlayer()
    if (player.getState().status === 'idle') player.play(from(track, url))
}
