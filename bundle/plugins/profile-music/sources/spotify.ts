import { cleanText, isSpotifyId, Limits } from '../song'
import { Hosts } from './hosts'
import { getJson, getText, pickUrl } from './web'
import type { SongInfo, SongRef } from '../song'

/**
 * Songs of Spotify.
 *
 * Spotify has a small page for every song that other sites show in a frame.
 * It needs no account, and it has the names, the cover and 30 seconds of sound.
 * The plugin reads only these from it.
 */

const { cover: CoverHosts, preview: PreviewHosts } = Hosts.spotify

export const getSpotifyLink = (id: string) =>
    `https://open.spotify.com/track/${id}`

const getPageUrl = (id: string) => `https://open.spotify.com/embed/track/${id}`

const getDetailsUrl = (id: string) =>
    `https://open.spotify.com/oembed?url=${encodeURIComponent(getSpotifyLink(id))}`

/** What a text from the clipboard is. */
export type ReadLink =
    | { id: string }
    /** A link of Spotify, but not to one song. */
    | { other: string }
    | undefined

const Kinds = 'track|album|playlist|artist|episode|show'
const WebLink = new RegExp(
    `open\\.spotify\\.com/(?:intl-[a-z-]+/)?(?:embed/)?(${Kinds})/([0-9A-Za-z]+)`,
)
const AppLink = new RegExp(`spotify:(${Kinds}):([0-9A-Za-z]+)`)

const OtherNames: Record<string, string> = {
    album: 'an album',
    playlist: 'a playlist',
    artist: 'an artist',
    episode: 'a podcast episode',
    show: 'a podcast',
}

/**
 * The song of a link that Spotify gives with "Share" and "Copy link".
 *
 * The text around the link doesn't matter, as Spotify adds some.
 */
export function readSpotifyLink(text: string): ReadLink {
    const input = text.trim().slice(0, 2000)
    if (isSpotifyId(input)) return { id: input }

    const match = WebLink.exec(input) ?? AppLink.exec(input)
    if (!match) {
        if (/spotify\.link|spotify\.app\.link/.test(input))
            return { other: 'a short link' }
        return
    }

    const [, kind, id] = match
    if (kind !== 'track')
        return { other: OtherNames[kind!] ?? 'something else' }
    return isSpotifyId(id) ? { id } : undefined
}

interface Page {
    props?: {
        pageProps?: {
            state?: { data?: { entity?: Entity } }
        }
    }
}

interface Entity {
    type?: unknown
    id?: unknown
    name?: unknown
    title?: unknown
    artists?: unknown
    audioPreview?: { url?: unknown } | null
    visualIdentity?: {
        backgroundBase?: Record<string, unknown>
        image?: unknown
    }
    coverArt?: { sources?: unknown }
}

const Marker = '__NEXT_DATA__'

/** The data that Spotify's page carries for its own script. */
function readPageData(html: string): Page | undefined {
    const marker = html.indexOf(Marker)
    if (marker < 0) return
    const start = html.indexOf('>', marker) + 1
    const end = html.indexOf('</script>', start)
    if (!start || end < 0) return

    try {
        return JSON.parse(html.slice(start, end))
    } catch {}
}

/** The size that fits the card best. */
function pickCover(images: unknown) {
    if (!Array.isArray(images)) return
    let best: { url: string; size: number } | undefined

    for (const image of images) {
        const url = pickUrl(image?.url, CoverHosts)
        if (!url) continue

        const height = image.maxHeight ?? image.height
        const size = typeof height === 'number' ? height : 300
        const isBetter =
            !best ||
            (size >= 300
                ? best.size < 300 || size < best.size
                : size > best.size)
        if (isBetter) best = { url, size }
    }
    return best?.url
}

function readColor(color?: Record<string, unknown>) {
    if (!color) return
    const parts = [color.red, color.green, color.blue]
    const isPart = (part: unknown): part is number =>
        typeof part === 'number' &&
        Number.isInteger(part) &&
        part >= 0 &&
        part <= 255
    if (!parts.every(isPart)) return
    return `#${parts.map(part => part.toString(16).padStart(2, '0')).join('')}`
}

/** What the page of a song says about it. Nothing if it is about another song. */
export function readSpotifyPage(
    html: string,
    id: string,
): SongInfo | undefined {
    const entity = readPageData(html)?.props?.pageProps?.state?.data?.entity
    if (entity?.type !== 'track' || entity.id !== id) return

    const title = cleanText(entity.name ?? entity.title, Limits.title)
    if (!title) return

    const artists = Array.isArray(entity.artists)
        ? entity.artists
              .map(artist => cleanText(artist?.name, Limits.artist))
              .filter(Boolean)
        : []

    return {
        title,
        artist: cleanText(artists.join(', '), Limits.artist),
        cover:
            pickCover(entity.visualIdentity?.image) ??
            pickCover(entity.coverArt?.sources),
        preview: pickUrl(entity.audioPreview?.url, PreviewHosts),
        color: readColor(entity.visualIdentity?.backgroundBase),
        link: getSpotifyLink(id),
    }
}

/** The name and the cover, from the list that Spotify keeps for other sites. */
export function readSpotifyDetails(
    details: any,
    id: string,
): SongInfo | undefined {
    const title = cleanText(details?.title, Limits.title)
    if (!title) return
    return {
        title,
        artist: '',
        cover: pickUrl(details.thumbnail_url, CoverHosts),
        link: getSpotifyLink(id),
    }
}

/** Asks Spotify about a song. */
export async function loadSpotifySong({
    id,
}: SongRef): Promise<SongInfo | undefined> {
    if (!isSpotifyId(id)) return

    try {
        const song = readSpotifyPage(await getText(getPageUrl(id)), id)
        if (song) return song
    } catch {}

    // Without the sound, but a card with a name is better than none
    return readSpotifyDetails(await getJson(getDetailsUrl(id)), id)
}

/** The picture that Discord keeps for a song of Spotify, such as `spotify:ab67…`. */
export function getActivityCover(image: unknown) {
    if (typeof image !== 'string') return
    const match = /^spotify:([0-9a-f]{40})$/.exec(image)
    return match ? `https://i.scdn.co/image/${match[1]}` : undefined
}
