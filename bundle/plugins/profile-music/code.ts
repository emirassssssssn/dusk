import { fixClip, fixFile, getDiscordFile, readDiscordFile } from './song'
import type { Clip, SongRef } from './song'

/**
 * The song inside of "About Me".
 *
 * Discord has no place for a song, and only the owner of a profile can change
 * its About Me. So the song is written there as a short code of letters that no
 * font draws. Everyone still sees the same text, and the plugin reads the song.
 *
 * The code holds the number of the song and how it plays:
 *
 * - Spotify: `pm2s` start length fade-in fade-out options number
 * - Apple: `pm2a` start length fade-in fade-out options country number `.`
 *
 * All times count half seconds, with digits and letters (base 36): three places
 * for start and length, one for each fade. The options are 1 for a repeat, plus
 * 2 if the address of a sound file follows: two places for its length, then the
 * address without `https://`. That address is the only one a code can hold.
 *
 * A sound file that Discord keeps is written shorter: `d/`, the numbers of its
 * channel and of the file with digits and letters, and its name. Version 1.1
 * doesn't know that form. It takes it for an address that isn't safe, and
 * plays the 30 seconds of the song.
 *
 * Version 1.0 wrote `pm1s` and `pm1a`, with two places for the times and one
 * for both fades. Those are still read.
 */

/** Discord takes this many letters in About Me. */
export const BioLimit = 190

/** Shown if About Me has no text, so that Discord doesn't show an empty box. */
export const Filler = '♪'

// Unicode has a copy of the keyboard's letters that stays out of sight
const TagStart = 0xe0000
const FirstTag = TagStart + 0x21
const LastTag = TagStart + 0x7e

/** Every code starts with it, and then the version of the format. */
const Mark = 'pm'

const OldSpotify = /^pm1s([0-9a-z]{2})([0-9a-z]{2})([0-5])([0-9A-Za-z]{22})/
const OldApple =
    /^pm1a([0-9a-z]{2})([0-9a-z]{2})([0-5])([a-z]{2})([1-9][0-9]{0,11})\./

const Head = /^pm2([sa])([0-9a-z]{3})([0-9a-z]{3})([0-9a])([0-9a])([0-3])/
const SpotifyNumber = /^[0-9A-Za-z]{22}/
const AppleNumber = /^([a-z]{2})([1-9][0-9]{0,11})\./
const FileSize = /^[0-9a-z]{2}/

const Repeats = 1
const HasFile = 2

const digits = (value: number, places: number) =>
    Math.round(value).toString(36).padStart(places, '0')

const halves = (text: string) => Number.parseInt(text, 36) / 2

/// NUMBERS OF DISCORD
// They have up to 20 digits, more than a number of JavaScript holds

/** Writes a long number with digits and letters (base 36). */
export function pack(number: string) {
    let left = [...number].map(Number)
    let packed = ''
    while (left.length) {
        let rest = 0
        const next: number[] = []
        for (const digit of left) {
            const value = rest * 10 + digit
            const whole = Math.floor(value / 36)
            rest = value % 36
            if (next.length || whole) next.push(whole)
        }
        packed = rest.toString(36) + packed
        left = next
    }
    return packed || '0'
}

/** Reads a number that `pack` wrote. */
export function unpack(packed: string) {
    // The last digit comes first
    const number = [0]
    for (const letter of packed) {
        let carry = Number.parseInt(letter, 36)
        for (let i = 0; i < number.length; i++) {
            const value = number[i]! * 36 + carry
            number[i] = value % 10
            carry = Math.floor(value / 10)
        }
        while (carry) {
            number.push(carry % 10)
            carry = Math.floor(carry / 10)
        }
    }
    return number.reverse().join('')
}

const PackedFile = /^d\/([0-9a-z]{9,13})\/([0-9a-z]{9,13})\/([^/]+)$/

/** The address of a sound file as the code holds it. */
function writeFile(file: string) {
    const discord = readDiscordFile(file)
    return discord
        ? `d/${pack(discord.channel)}/${pack(discord.id)}/${discord.name}`
        : file
}

function readFile(written: string) {
    const packed = PackedFile.exec(written)
    return fixFile(
        packed
            ? getDiscordFile({
                  channel: unpack(packed[1]!),
                  id: unpack(packed[2]!),
                  name: packed[3]!,
              })
            : written,
    )
}

/**
 * The code of a song, in letters of the keyboard.
 *
 * @param file The address of the user's own sound file, if the song plays from one.
 */
export function writeCode(ref: SongRef, clip: Clip, file?: string) {
    const { start, length, fadeIn, fadeOut, repeat } = fixClip(clip)
    const safe = fixFile(file)
    const address = safe && writeFile(safe)

    const how =
        digits(start * 2, 3) +
        digits(length * 2, 3) +
        digits(fadeIn * 2, 1) +
        digits(fadeOut * 2, 1) +
        ((repeat ? Repeats : 0) + (address ? HasFile : 0))
    const song =
        ref.source === 'apple'
            ? `a${how}${ref.country ?? 'us'}${ref.id}.`
            : `s${how}${ref.id}`

    return `pm2${song}${address ? digits(address.length, 2) + address : ''}`
}

export interface ReadCode {
    ref: SongRef
    clip: Clip
    /** The address of the owner's sound file, without `https://`. */
    file?: string
    /** How many letters the code has. */
    size: number
}

function readOld(text: string): ReadCode | undefined {
    const spotify = OldSpotify.exec(text)
    const apple = spotify ? null : OldApple.exec(text)
    const match = spotify ?? apple
    if (!match) return

    const options = Number(match[3])
    const clip = fixClip({
        start: halves(match[1]!),
        length: halves(match[2]!),
        fade: options % 3,
        repeat: options >= 3,
    })
    const ref: SongRef = spotify
        ? { source: 'spotify', id: match[4]! }
        : { source: 'apple', id: match[5]!, country: match[4]! }

    return { ref, clip, size: match[0].length }
}

function readNew(text: string): ReadCode | undefined {
    const head = Head.exec(text)
    if (!head) return
    const rest = text.slice(head[0].length)

    let ref: SongRef
    let at: number
    if (head[1] === 's') {
        const number = SpotifyNumber.exec(rest)
        if (!number) return
        ref = { source: 'spotify', id: number[0] }
        at = number[0].length
    } else {
        const number = AppleNumber.exec(rest)
        if (!number) return
        ref = { source: 'apple', id: number[2]!, country: number[1]! }
        at = number[0].length
    }

    const options = Number(head[6])
    let file: string | undefined
    if (options & HasFile) {
        const size = FileSize.exec(rest.slice(at))
        if (size) {
            const count = Number.parseInt(size[0], 36)
            const address = rest.slice(at + 2, at + 2 + count)
            // A code that was cut off still shows the song, with its 30 seconds
            if (address.length === count) file = readFile(address)
            at += 2 + address.length
        }
    }

    const clip = fixClip({
        start: halves(head[2]!),
        length: halves(head[3]!),
        fadeIn: halves(head[4]!),
        fadeOut: halves(head[5]!),
        repeat: (options & Repeats) === Repeats,
    })
    return { ref, clip, file, size: head[0].length + at }
}

/** The song of a text that starts with a code. */
export const readCode = (text: string): ReadCode | undefined =>
    readNew(text) ?? readOld(text)

/** Turns a code into letters that no font draws. */
export function hide(code: string) {
    let hidden = ''
    for (let i = 0; i < code.length; i++)
        hidden += String.fromCodePoint(TagStart + code.charCodeAt(i))
    return hidden
}

export interface FoundSong extends ReadCode {
    /** Where the hidden code starts and ends in the text. */
    start: number
    end: number
}

/** The first song in a text such as About Me. */
export function findSong(text: unknown): FoundSong | undefined {
    if (typeof text !== 'string' || text.length < 2) return

    // Every hidden letter takes two places of a JavaScript text
    let run = ''
    let runStart = 0

    const search = () => {
        let at = run.indexOf(Mark)
        while (at >= 0) {
            const found = readCode(run.slice(at))
            if (found) {
                const start = runStart + at * 2
                return { ...found, start, end: start + found.size * 2 }
            }
            at = run.indexOf(Mark, at + 1)
        }
    }

    for (let i = 0; i < text.length; i++) {
        const code = text.codePointAt(i)!
        if (code >= FirstTag && code <= LastTag) {
            if (!run) runStart = i
            run += String.fromCharCode(code - TagStart)
            i++
            continue
        }

        if (run) {
            const found = search()
            if (found) return found
            run = ''
        }
        if (code > 0xffff) i++
    }
    return run ? search() : undefined
}

/** A text without the songs that the plugin wrote into it. */
export function withoutSong(text: unknown): string {
    let rest = typeof text === 'string' ? text : ''

    // More than one can only come from pasting by hand
    for (let i = 0; i < 8; i++) {
        const found = findSong(rest)
        if (!found) break

        let before = rest.slice(0, found.start)
        const after = rest.slice(found.end)
        if (before === Filler && !after) return ''
        // The plugin puts one space in front of the code
        if (before.endsWith(' ')) before = before.slice(0, -1)
        rest = before + after
    }
    return rest
}

/** A text with this song at its end, and no other one. */
export function withSong(
    text: unknown,
    ref: SongRef,
    clip: Clip,
    file?: string,
) {
    const own = withoutSong(text).trimEnd()
    const code = hide(writeCode(ref, clip, file))
    return own ? `${own} ${code}` : Filler + code
}

/**
 * The letters of a text, with an emoji or a hidden letter as one.
 *
 * Discord's servers may count another way. They have the last word when the
 * profile is saved.
 */
export function countLetters(text: string) {
    let count = 0
    for (let i = 0; i < text.length; i++) {
        if (text.codePointAt(i)! > 0xffff) i++
        count++
    }
    return count
}
