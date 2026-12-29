import {
    FileTypes,
    fixFile,
    getFileUrl,
    isDiscordFile,
    isExpiringSite,
    Limits,
} from '../song'

/**
 * Sound files of the users' own.
 *
 * Music services share 30 seconds of a song and nothing more. For a whole
 * song, a user gives the song a sound file: one from their phone, which the
 * plugin puts on Discord, or the link of one somewhere on the web. The plugin
 * never loads such a file before it knows that the place answers, that the
 * answer is a file and not a page, and how big it is.
 */

/** The largest sound file that is loaded, in bytes. */
export const MaxBytes = 25 * 1024 * 1024
const Timeout = 12_000

/** Pages of music that people paste instead of a file. */
const Pages: [name: string, sites: string[]][] = [
    ['YouTube', ['youtube.com', 'youtu.be', 'music.youtube.com']],
    ['Spotify', ['spotify.com', 'spotify.link']],
    ['Apple Music', ['music.apple.com']],
    ['SoundCloud', ['soundcloud.com']],
    ['Deezer', ['deezer.com', 'deezer.page.link']],
    ['TikTok', ['tiktok.com']],
    ['Instagram', ['instagram.com']],
    ['Google Drive', ['drive.google.com', 'docs.google.com']],
]

const Link = /^(https?):\/\/([^/?#\s]+)([^\s]*)$/i

export type LinkAnswer = { file: string } | { problem: string }

/** Reads what the user pasted as the link of their sound file. */
export function readFileLink(text: string): LinkAnswer {
    const trimmed = text.trim()
    if (!trimmed) return { problem: 'Paste the link of a sound file first.' }

    const link = Link.exec(trimmed)
    if (!link) return { problem: "That doesn't look like a link." }
    if (link[1]!.toLowerCase() !== 'https')
        return { problem: 'The link has to start with https://.' }

    const site = link[2]!.toLowerCase().replace(/^www\./, '')
    if (isExpiringSite(site))
        return {
            problem:
                "Discord's own file links stop working after a day. Choose the file from your phone on the page before this one, and the plugin keeps it on Discord the right way.",
        }
    const page = Pages.find(([, sites]) =>
        sites.some(known => site === known || site.endsWith(`.${known}`)),
    )
    if (page)
        return {
            problem: `That is a page of ${page[0]}, not a sound file. The link has to lead to the file itself.`,
        }

    // What comes after "#" never reaches the site
    const address = (link[2]! + link[3]!).split('#')[0]!
    if (address.length > Limits.file)
        return {
            problem: 'This link is too long for a profile. Use a shorter one.',
        }

    const file = fixFile(address)
    if (file) return { file }

    const path = link[3]!.split(/[?#]/)[0]!
    const hasType = FileTypes.some(type =>
        path.toLowerCase().endsWith(`.${type}`),
    )
    return {
        problem: hasType
            ? "This link can't be used. It needs a plain site name, and no spaces or unusual letters."
            : 'The link has to end in the name of a sound file, such as .mp3 or .m4a.',
    }
}

export type FileCheck =
    | {
          ok: true
          bytes: number
          /** Where the file loads from now. */
          url: string
      }
    | { ok: false; text: string }

const refuse = (text: string): FileCheck => ({ ok: false, text })

const KeepFor = 10 * 60_000
const MaxKept = 50
const checked = new Map<string, { bytes: number; until: number }>()

/// LINKS OF DISCORD
// A link to a file of Discord works for about a day. Discord gives a new one to whoever asks.

/**
 * Asks Discord for a link that works now.
 *
 * @returns Nothing if Discord has no such file.
 */
export type Refresher = (url: string) => Promise<string | undefined>

const links = new Map<string, { url: string; until: number }>()
/** A link isn't used in its last minutes, as a whole song takes time to load. */
const LinkMargin = 5 * 60_000
const LinkLife = 60 * 60_000

/** Whether a link leads to this file and to nothing else. */
const isLinkOf = (file: string, url: string) =>
    url.startsWith(`${getFileUrl(file)}?`) && !/[\s#]/.test(url)

/** Keeps a link that Discord gave for one of its files. */
export function keepLink(file: string, url: string) {
    if (!isDiscordFile(file) || !isLinkOf(file, url)) return false

    // Discord writes into the link when it ends, in seconds
    const end = /[?&]ex=([0-9a-f]{6,10})(?:&|$)/i.exec(url)
    const until = end
        ? Number.parseInt(end[1]!, 16) * 1000 - LinkMargin
        : Date.now() + LinkLife
    if (!(until > Date.now())) return false

    links.delete(file)
    links.set(file, { url, until })
    for (const old of links.keys()) {
        if (links.size <= MaxKept) break
        links.delete(old)
    }
    return true
}

/**
 * Where a sound file loads from now, if that is known without asking.
 *
 * A file on the web always loads from its address. A file of Discord needs a
 * link that still works.
 */
export function getKnownUrl(file: string) {
    if (!isDiscordFile(file)) return getFileUrl(file)
    const link = links.get(file)
    return link && link.until > Date.now() ? link.url : undefined
}

async function findUrl(
    file: string,
    refresh?: Refresher,
): Promise<string | FileCheck> {
    const known = getKnownUrl(file)
    if (known) return known

    if (!refresh)
        return refuse(
            "This Discord version doesn't let plugins load files from Discord.",
        )
    let url: string | undefined
    try {
        url = await refresh(getFileUrl(file))
    } catch {
        return refuse("Discord can't be reached now.")
    }
    if (!url || !keepLink(file, url))
        return refuse("The sound file isn't on Discord anymore.")
    return url
}

/** Such as `4.2 MB`. */
export const showSize = (bytes: number) =>
    `${Math.max(0.1, Math.round(bytes / 104857.6) / 10)} MB`

/**
 * Asks the site about a sound file without loading it.
 *
 * Sends nothing but the address. For a file of Discord, it first asks Discord
 * for a link that works now.
 *
 * @param refresh The way to ask Discord. Without it, only files on the web
 * and files of Discord with a link that still works are checked.
 */
export async function checkFile(
    file: string,
    refresh?: Refresher,
): Promise<FileCheck> {
    const url = await findUrl(file, refresh)
    if (typeof url !== 'string') return url

    const known = checked.get(file)
    if (known && known.until > Date.now())
        return { ok: true, bytes: known.bytes, url }

    const stopper = new AbortController()
    const timer = setTimeout(() => stopper.abort(), Timeout)
    let response: Response
    try {
        response = await fetch(url, {
            method: 'HEAD',
            credentials: 'omit',
            signal: stopper.signal,
        })
    } catch {
        return refuse("The site of the sound file can't be reached now.")
    } finally {
        clearTimeout(timer)
    }

    // A link of Discord that didn't work isn't tried a second time
    if (!response.ok) links.delete(file)
    if (response.status === 404 || response.status === 410)
        return refuse("The sound file isn't there anymore.")
    if (!response.ok)
        return refuse(
            `The site of the sound file answered with error ${response.status}.`,
        )
    // A site can send the phone on to another place
    if (response.url && !/^https:\/\//i.test(response.url))
        return refuse("The link leads to a place that isn't safe.")

    const type = String(response.headers?.get('content-type') ?? '')
    if (/^text\/|json|xml/i.test(type))
        return refuse('The link gives a page, not a sound file.')

    const size = response.headers?.get('content-length')
    const bytes = size == null ? Number.NaN : Number(size)
    if (!(bytes > 0))
        return refuse(
            "The site doesn't say how big the sound file is, so it isn't loaded.",
        )
    if (bytes > MaxBytes)
        return refuse(
            `The sound file has ${showSize(bytes)}. The most is ${showSize(MaxBytes)}.`,
        )

    checked.delete(file)
    checked.set(file, { bytes, until: Date.now() + KeepFor })
    for (const old of checked.keys()) {
        if (checked.size <= MaxKept) break
        checked.delete(old)
    }
    return { ok: true, bytes, url }
}

/** A file that went away is asked about again the next time. */
export function forgetFile(file: string) {
    checked.delete(file)
    links.delete(file)
}

export function forgetFiles() {
    checked.clear()
    links.clear()
}
