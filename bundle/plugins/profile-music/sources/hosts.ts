import { cleanText, Limits } from '../song'
import { pickUrl } from './web'
import type { SongInfo, Source } from '../song'

/** The only sites that covers, sounds and links of a song can point to. */
export const Hosts: Record<
    Source,
    Record<'cover' | 'preview' | 'link', readonly string[]>
> = {
    spotify: {
        cover: ['scdn.co', 'spotifycdn.com'],
        preview: ['scdn.co'],
        link: ['open.spotify.com'],
    },
    apple: {
        cover: ['mzstatic.com'],
        preview: ['itunes.apple.com'],
        link: ['music.apple.com', 'itunes.apple.com'],
    },
}

const Color = /^#[0-9a-f]{6}$/

/** The details of a song from the settings file, checked like new ones. */
export function fixInfo(source: Source, value: unknown): SongInfo | undefined {
    if (typeof value !== 'object' || value === null) return
    const info = value as Record<string, unknown>
    const hosts = Hosts[source]

    const title = cleanText(info.title, Limits.title)
    const link = pickUrl(info.link, hosts.link)
    if (!title || !link) return

    return {
        title,
        artist: cleanText(info.artist, Limits.artist),
        cover: pickUrl(info.cover, hosts.cover),
        preview: pickUrl(info.preview, hosts.preview),
        color:
            typeof info.color === 'string' && Color.test(info.color)
                ? info.color
                : undefined,
        link,
    }
}
