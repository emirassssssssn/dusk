/** What a song on a profile is made of. Nothing here needs Discord. */

/** Where a song comes from. */
export type Source = 'spotify' | 'apple'

/**
 * A song by its number at the music service.
 *
 * The names, the cover and the 30 seconds of a song always come from the
 * service itself, so a profile can't put its own in their place.
 */
export interface SongRef {
    source: Source
    /** Spotify: 22 letters and digits. Apple: digits. */
    id: string
    /** The store of Apple that has the song, such as `tr`. */
    country?: string
}

/** How a song plays. */
export interface Clip {
    /** In seconds from the start of the sound. */
    start: number
    /** In seconds. 0 plays the whole sound. */
    length: number
    /** How long the sound gets louder at the start, in seconds. */
    fadeIn: number
    /** How long it gets quieter at the end. */
    fadeOut: number
    repeat: boolean
}

/** What a profile says about a song. */
export interface Shared {
    ref: SongRef
    clip: Clip
    /**
     * The address of the owner's sound file, if the song plays from one.
     *
     * Without `https://`. For a file that Discord keeps, it is the address of
     * the file without the part that lets it load, as that part changes.
     */
    file?: string
}

/** What the card shows. It comes from the music service. */
export interface SongInfo {
    title: string
    artist: string
    /** The picture of the album. */
    cover?: string
    /** 30 seconds of the song as a sound file. */
    preview?: string
    /** A dark color that fits the cover, such as `#005977`. */
    color?: string
    /** The page of the song at the music service. */
    link: string
}

/** Music services give this much of a song. */
export const PreviewSeconds = 30

export const Limits = {
    /** A part can't be shorter. */
    minLength: 5,
    /** Times are chosen in half seconds. */
    step: 0.5,
    /** The longest fade, in seconds. */
    fade: 5,
    /** The longest sound that a part can be chosen from. */
    seconds: 3 * 60 * 60,
    /** The longest address of a sound file, without `https://`. */
    file: 160,
    title: 120,
    artist: 120,
}

/** The fades that the settings offer, in seconds. */
export const FadeChoices = [0, 0.5, 1, 2, 3, 5] as const

export const DefaultClip: Clip = {
    start: 0,
    length: 0,
    fadeIn: 1,
    fadeOut: 1,
    repeat: false,
}

const SpotifyId = /^[0-9A-Za-z]{22}$/
const AppleId = /^[1-9][0-9]{0,11}$/
const Country = /^[a-z]{2}$/

export const isSpotifyId = (id: unknown): id is string =>
    typeof id === 'string' && SpotifyId.test(id)

export const isAppleId = (id: unknown): id is string =>
    typeof id === 'string' && AppleId.test(id)

export const isCountry = (country: unknown): country is string =>
    typeof country === 'string' && Country.test(country)

/** A song number that is safe to use, or nothing. */
export function fixRef(value: unknown): SongRef | undefined {
    if (typeof value !== 'object' || value === null) return
    const { source, id, country } = value as Record<string, unknown>

    if (source === 'spotify' && isSpotifyId(id)) return { source, id }
    if (source === 'apple' && isAppleId(id))
        return { source, id, country: isCountry(country) ? country : 'us' }
}

export const isSameRef = (a?: SongRef, b?: SongRef) =>
    a?.source === b?.source && a?.id === b?.id && a?.country === b?.country

/** One name for a song, such as `spotify:4cOd…` or `apple:tr:499334149`. */
export const getSongKey = ({ source, id, country }: SongRef) =>
    source === 'apple' ? `apple:${country ?? 'us'}:${id}` : `spotify:${id}`

/// SOUND FILES

/**
 * The address of a sound file of a user's own, without `https://`.
 *
 * It is the only address that travels on a profile, so it is held to strict
 * rules: a plain site name (no numbers of a device at home, no port, no
 * account), letters that an address may have, and the name of a sound file at
 * its end. Discord names the copy on the phone after that last part.
 *
 * Discord's own addresses are only taken for a file of a message. Such an
 * address stops working after a day, so the plugin asks Discord for one that
 * works each time it plays the file.
 */
const FileAddress =
    /^([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24})(\/[A-Za-z0-9\-._~!$&'()*+,;=:@%/]*)(\?[A-Za-z0-9\-._~!$&'()*+,;=:@%/?]*)?$/

/** Sound files that Android plays. */
export const FileTypes = [
    'mp3',
    'm4a',
    'aac',
    'ogg',
    'oga',
    'opus',
    'wav',
    'flac',
    'mp4',
    'webm',
]
const FileType = new RegExp(`[^/]\\.(?:${FileTypes.join('|')})$`, 'i')

/** Discord's own links to files stop working after a day. */
const ExpiringSites = ['discordapp.com', 'discordapp.net', 'discord.com']

const isSiteOf = (site: string, list: readonly string[]) =>
    list.some(known => site === known || site.endsWith(`.${known}`))

export const isExpiringSite = (site: string) => isSiteOf(site, ExpiringSites)

/// SOUND FILES ON DISCORD

/** Where Discord gives out the files of messages. */
export const DiscordSite = 'cdn.discordapp.com'

/** A number of Discord, such as the one of a channel. */
const DiscordId = '[1-9][0-9]{16,19}'
/** The name of a file as Discord keeps it: plain letters, and no folders. */
const DiscordName = '[A-Za-z0-9_-]{1,40}\\.[A-Za-z0-9]{2,5}'
const DiscordFile = new RegExp(
    `^cdn\\.discordapp\\.com/attachments/(${DiscordId})/(${DiscordId})/(${DiscordName})$`,
)

/** A file that a message on Discord holds. */
export interface DiscordFileRef {
    /** The channel of the message. */
    channel: string
    /** The number of the file. */
    id: string
    name: string
}

/** The parts of the address of a sound file that Discord keeps. */
export function readDiscordFile(file: unknown): DiscordFileRef | undefined {
    if (typeof file !== 'string' || file.length > Limits.file) return
    const match = DiscordFile.exec(file)
    if (!match || !FileType.test(match[3]!)) return
    return { channel: match[1]!, id: match[2]!, name: match[3]! }
}

export const getDiscordFile = ({ channel, id, name }: DiscordFileRef) =>
    `${DiscordSite}/attachments/${channel}/${id}/${name}`

/** Whether Discord keeps this sound file. */
export const isDiscordFile = (file: string | undefined) =>
    !!readDiscordFile(file)

/** The address of a sound file that is safe to use, or nothing. */
export function fixFile(value: unknown): string | undefined {
    if (typeof value !== 'string' || value.length > Limits.file) return
    const slash = value.indexOf('/')
    if (slash < 1) return

    // Site names have no capital letters. The rest of an address can.
    const file = value.slice(0, slash).toLowerCase() + value.slice(slash)
    if (readDiscordFile(file)) return file

    const match = FileAddress.exec(file)
    if (!match || !FileType.test(match[2]!)) return
    if (isExpiringSite(match[1]!)) return
    return file
}

export const getFileUrl = (file: string) => `https://${file}`

/** The site of a sound file, such as `files.catbox.moe`. */
export const getSite = (file: string) => file.slice(0, file.indexOf('/'))

/** What to call the place of a sound file, such as `Discord` or `files.catbox.moe`. */
export const getSiteName = (file: string) =>
    isDiscordFile(file) ? 'Discord' : getSite(file)

/**
 * Sites that only keep files, and that don't tell the owner of a file who
 * loaded it. A sound from any other site asks the user first.
 */
const KnownSites = [
    'catbox.moe',
    'githubusercontent.com',
    'github.io',
    'jsdelivr.net',
    'archive.org',
    'dropboxusercontent.com',
    'dropbox.com',
]

/** Discord itself needs no question: the app loads from it all the time. */
export const isKnownSite = (site: string) =>
    site === DiscordSite || isSiteOf(site, KnownSites)

/// TIMES

const clamp = (value: number, min: number, max: number) =>
    Math.min(max, Math.max(min, value))

export const toStep = (seconds: number) =>
    Math.round(seconds / Limits.step) * Limits.step

const floorStep = (seconds: number) =>
    Math.floor(seconds / Limits.step + 1e-6) * Limits.step

const isNumber = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value)

/** How much of a sound parts can use, as a sound can end between two half seconds. */
const getRoom = (total?: number) =>
    total && total > 0
        ? Math.min(floorStep(total), Limits.seconds)
        : Limits.seconds

/**
 * The last second a part of this length can start at.
 *
 * @param total How long the sound is, in seconds.
 */
export const getMaxStart = (total: number, length: number = Limits.minLength) =>
    Math.max(0, getRoom(total) - Math.max(Limits.minLength, length))

/** The longest part that can start at this second. */
export const getMaxLength = (total: number, start: number) =>
    Math.max(0, getRoom(total) - start)

/** Whether a sound is long enough to choose a part of it. */
export const hasRoomForPart = (total: number) =>
    getRoom(total) >= Limits.minLength

function fixFade(value: unknown, old: unknown) {
    if (isNumber(value)) return clamp(toStep(value), 0, Limits.fade)
    // What version 1.0 kept: off, soft or long
    if (old === 0) return 0
    if (old === 2) return 2.5
    return 1
}

/**
 * A part that fits into the sound.
 *
 * @param total How long the sound is in seconds, if that is known. A profile
 * of someone else doesn't say it, and the player fits the part when it plays.
 */
export function fixClip(value: unknown, total?: number): Clip {
    const clip = (
        typeof value === 'object' && value !== null ? value : {}
    ) as Record<string, unknown>

    const whole: Clip = {
        start: 0,
        length: 0,
        fadeIn: fixFade(clip.fadeIn, clip.fade),
        fadeOut: fixFade(clip.fadeOut, clip.fade),
        repeat: clip.repeat === true,
    }

    const room = getRoom(total)
    const length = isNumber(clip.length) ? toStep(clip.length) : 0
    // A sound that is shorter than the shortest part only plays as a whole
    if (length <= 0 || room < Limits.minLength) return whole

    const start = clamp(
        isNumber(clip.start) ? toStep(clip.start) : 0,
        0,
        room - Limits.minLength,
    )
    return {
        ...whole,
        start,
        length: clamp(length, Limits.minLength, room - start),
    }
}

export const isSameClip = (a: Clip, b: Clip) =>
    a.start === b.start &&
    a.length === b.length &&
    a.fadeIn === b.fadeIn &&
    a.fadeOut === b.fadeOut &&
    a.repeat === b.repeat

/** Such as `0:07`, `1:07.5` or `1:02:03`. */
export function showSeconds(seconds: number) {
    const halves = Math.max(0, Math.floor(seconds * 2 + 1e-6))
    const whole = Math.floor(halves / 2)
    const rest = halves % 2 ? '.5' : ''

    const two = (value: number) => String(value).padStart(2, '0')
    const hours = Math.floor(whole / 3600)
    const minutes = Math.floor(whole / 60) % 60
    const clock = hours
        ? `${hours}:${two(minutes)}:${two(whole % 60)}`
        : `${minutes}:${two(whole % 60)}`
    return clock + rest
}

/** Such as `20 s` or `7.5 s`. */
export const showLength = (seconds: number) =>
    `${Math.round(seconds * 10) / 10} s`

function describeFades({ fadeIn, fadeOut }: Clip) {
    if (!fadeIn && !fadeOut) return
    if (fadeIn === fadeOut) return `${showLength(fadeIn)} fade`
    if (!fadeOut) return `fades in ${showLength(fadeIn)}`
    if (!fadeIn) return `fades out ${showLength(fadeOut)}`
    return `fades in ${showLength(fadeIn)}, out ${showLength(fadeOut)}`
}

/**
 * Such as `0:05 to 0:20, 1 s fade, repeats`.
 *
 * @param whole What to call a song that plays without a cut.
 */
export function describeClip(clip: Clip, whole = 'The whole sound') {
    const { start, length, repeat } = clip
    const parts = [
        length
            ? `${showSeconds(start)} to ${showSeconds(start + length)}`
            : whole,
    ]
    const fades = describeFades(clip)
    if (fades) parts.push(fades)
    if (repeat) parts.push('repeats')
    return parts.join(', ')
}

/** Letters that turn the direction of a line, or that nobody sees. */
const isHidden = (code: number) =>
    code < 0x20 ||
    (code >= 0x7f && code <= 0x9f) ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2060 && code <= 0x2069) ||
    code === 0xfeff ||
    (code >= 0xe0000 && code <= 0xe007f)

/** A name from a music service, as one short line. */
export function cleanText(value: unknown, max: number) {
    if (typeof value !== 'string') return ''

    let shown = ''
    // Names can be much longer than what fits on a card
    for (const letter of value.slice(0, max * 4))
        shown += isHidden(letter.codePointAt(0) ?? 0) ? ' ' : letter

    const text = shown.replace(/\s+/g, ' ').trim()
    return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}
