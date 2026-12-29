import { cleanText, isAppleId, isCountry, Limits } from '../song'
import { Hosts } from './hosts'
import { getJson, pickUrl, WebError } from './web'
import type { SongInfo, SongRef } from '../song'

/**
 * Songs from Apple's list of music.
 *
 * Apple has a search for everyone, without an account. It knows nearly every
 * song, and gives 30 seconds of each.
 */

const {
    cover: CoverHosts,
    preview: PreviewHosts,
    link: LinkHosts,
} = Hosts.apple

const Base = 'https://itunes.apple.com'
export const SearchLimit = 25
export const MaxTerm = 100

/** A song that the search found. */
export interface FoundSong {
    ref: SongRef
    info: SongInfo
}

interface Result {
    wrapperType?: unknown
    kind?: unknown
    trackId?: unknown
    trackName?: unknown
    artistName?: unknown
    previewUrl?: unknown
    artworkUrl100?: unknown
    trackViewUrl?: unknown
}

/** Apple gives small covers, and the same address has larger ones. */
const getLargeCover = (url: string) =>
    url.replace(/\/\d{2,3}x\d{2,3}bb\.(jpg|png|webp)$/, '/300x300bb.$1')

/** One song of Apple's answer. */
export function readAppleSong(
    result: Result | null | undefined,
    country: string,
): FoundSong | undefined {
    if (result?.wrapperType !== 'track' || result.kind !== 'song') return

    const id = String(result.trackId)
    const title = cleanText(result.trackName, Limits.title)
    if (!isAppleId(id) || !title) return

    const cover = pickUrl(result.artworkUrl100, CoverHosts)
    return {
        ref: { source: 'apple', id, country },
        info: {
            title,
            artist: cleanText(result.artistName, Limits.artist),
            cover: cover && getLargeCover(cover),
            preview: pickUrl(result.previewUrl, PreviewHosts),
            link:
                pickUrl(result.trackViewUrl, LinkHosts) ??
                `https://music.apple.com/${country}/song/${id}`,
        },
    }
}

const readResults = (answer: any): Result[] =>
    Array.isArray(answer?.results) ? answer.results : []

/** What the user typed, as Apple's search takes it. */
export const cleanTerm = (term: string) =>
    term.replace(/\s+/g, ' ').trim().slice(0, MaxTerm)

const getSearchUrl = (term: string, country: string) =>
    `${Base}/search?media=music&entity=song&limit=${SearchLimit}` +
    `&country=${country}&term=${encodeURIComponent(term)}`

/**
 * Searches Apple's list.
 *
 * Only the words that the user typed and the country leave the phone.
 */
export async function searchSongs(
    term: string,
    country: string,
    signal?: AbortSignal,
): Promise<FoundSong[]> {
    const words = cleanTerm(term)
    if (words.length < 2) return []
    let store = isCountry(country) ? country : 'us'

    let answer: unknown
    try {
        answer = await getJson(getSearchUrl(words, store), signal)
    } catch (error) {
        // Apple has no store in some countries
        const isUnknownStore = error instanceof WebError && error.status === 400
        if (!isUnknownStore || store === 'us') throw error
        store = 'us'
        answer = await getJson(getSearchUrl(words, store), signal)
    }

    const seen = new Set<string>()
    return readResults(answer).flatMap(result => {
        const song = readAppleSong(result, store)
        if (!song || seen.has(song.ref.id)) return []
        seen.add(song.ref.id)
        return [song]
    })
}

/** Asks Apple about a song. */
export async function loadAppleSong({
    id,
    country,
}: SongRef): Promise<SongInfo | undefined> {
    if (!isAppleId(id)) return
    const store = isCountry(country) ? country : 'us'

    const answer = await getJson(`${Base}/lookup?id=${id}&country=${store}`)
    for (const result of readResults(answer)) {
        const song = readAppleSong(result, store)
        if (song?.ref.id === id) return song.info
    }
}

/** Countries whose language has another short name than the country. */
const Stores: Record<string, string> = {
    en: 'us',
    ja: 'jp',
    ko: 'kr',
    da: 'dk',
    cs: 'cz',
    el: 'gr',
    hi: 'in',
    uk: 'ua',
    vi: 'vn',
    zh: 'tw',
    sv: 'se',
    he: 'il',
    ar: 'sa',
}

/** The store of Apple for Discord's language, such as `tr` or `en-GB`. */
export function getStore(locale: unknown) {
    if (typeof locale !== 'string') return 'us'
    const [language, region] = locale.toLowerCase().split(/[-_]/)

    // Spanish of Latin America has no country
    if (isCountry(region)) return region
    if (!isCountry(language)) return 'us'
    return Stores[language] ?? language
}
