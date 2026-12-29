import { Stores } from '@duskcord/discord/flux'
import { lookupModule } from '@duskcord/modules/finders'
import { withProps } from '@duskcord/modules/finders/filters'
import { NativeModules, TurboModuleRegistry } from 'react-native'
import {
    cleanText,
    FileTypes,
    fixFile,
    getDiscordFile,
    readDiscordFile,
} from './song'
import { keepLink, MaxBytes, showSize } from './sources/file'
import type { Refresher } from './sources/file'

/**
 * Keeps the sound file of the user's song on Discord.
 *
 * Discord only keeps a file that is part of a message. So the plugin makes a
 * group with nobody but the user in it, and puts the file there as a message.
 * Whoever plays the song asks Discord for a link to that file.
 *
 * Every request to Discord goes through Discord's own part that sends
 * requests. That part signs them itself, so the plugin never sees the key of
 * the account. The file itself goes to the storage address that Discord gives
 * for it, the same way as every file that the app sends.
 */

/// REQUESTS

interface Answer {
    ok?: unknown
    status?: unknown
    body?: any
}

interface Request {
    url: string
    body?: object
    oldFormErrors?: boolean
    /** Failures then come as the answer of Discord, not as an error of the app. */
    rejectWithError: boolean
    timeout: number
}

type Send = (request: Request) => Promise<Answer>

interface Requests {
    post: Send
    patch: Send
    del: Send
}

interface HttpModule {
    HTTP?: Partial<Requests>
    getAPIBaseURL?: unknown
}

const Timeout = 20_000

function getRequests(): Requests | undefined {
    try {
        const [found] = lookupModule(
            withProps<HttpModule>('HTTP', 'getAPIBaseURL'),
        )
        const http = found?.HTTP
        if (
            typeof http?.post === 'function' &&
            typeof http.patch === 'function' &&
            typeof http.del === 'function'
        )
            return http as Requests
    } catch {}
}

type Reply =
    | { ok: true; body: any }
    | {
          ok: false
          /** What went wrong, in words for the user, such as `error 403: Missing Access`. */
          detail: string
          status?: number
          /** Discord's own number for the problem. */
          code?: number
      }

function readAnswer(answer: Answer | null | undefined): Reply {
    const status = Number(answer?.status)
    if (answer?.ok === true || (status >= 200 && status < 300))
        return { ok: true, body: answer?.body }
    if (!(status > 0)) return { ok: false, detail: 'no connection' }

    const { code, message } = (answer?.body ?? {}) as Record<string, unknown>
    const words = cleanText(message, 80)
    return {
        ok: false,
        detail: `error ${status}${words ? `: ${words}` : ''}`,
        status,
        code: typeof code === 'number' ? code : undefined,
    }
}

async function ask(
    method: keyof Requests,
    url: string,
    body?: object,
    more?: Partial<Request>,
): Promise<Reply> {
    const http = getRequests()
    if (!http)
        return {
            ok: false,
            detail: "this Discord version doesn't let plugins ask Discord",
        }

    try {
        return readAnswer(
            await http[method]({
                url,
                body,
                rejectWithError: false,
                timeout: Timeout,
                ...more,
            }),
        )
    } catch (error) {
        // Discord throws its answer if it is a failure
        return readAnswer(error as Answer)
    }
}

const isId = (value: unknown): value is string =>
    typeof value === 'string' && /^[1-9][0-9]{16,19}$/.test(value)

/// LIMITS

const getStore = <T>(name: string) =>
    (Stores as Record<string, unknown>)[name] as T | undefined

/** Discord takes files up to this size from an account without Nitro. */
const FreeBytes = 10 * 1024 * 1024

interface UserStore {
    getCurrentUser?(): { premiumType?: unknown } | null | undefined
}

function hasNitro() {
    try {
        const type =
            getStore<UserStore>('UserStore')?.getCurrentUser?.()?.premiumType
        return typeof type === 'number' && type > 0
    } catch {
        return false
    }
}

/** The largest sound file that the user can put on Discord, in bytes. */
export const getUploadLimit = () => (hasNitro() ? MaxBytes : FreeBytes)

/** Such as "A file can have up to 10 MB, or 25 MB with Nitro." */
export const describeLimit = () =>
    hasNitro()
        ? `A file can have up to ${showSize(MaxBytes)}.`
        : `A file can have up to ${showSize(FreeBytes)}, or ${showSize(MaxBytes)} with Nitro.`

/// CHOOSING A FILE

/** The part of Discord's Android app that opens the phone's file chooser. */
interface Picker {
    pick(options: {
        mode: 'import'
        type: string[]
        allowMultiSelection: boolean
    }): Promise<unknown>
}

function getPicker(): Picker | undefined {
    for (const read of [
        () => TurboModuleRegistry.get('RNDocumentPicker'),
        () => NativeModules.RNDocumentPicker,
    ])
        try {
            const picker = read() as Picker | null | undefined
            if (typeof picker?.pick === 'function') return picker
        } catch {}
}

/** Whether this Discord can open the phone's file chooser for a plugin. */
export const canPick = () => !!getPicker()

/** The kinds of sound that phones name, with the ending that a file of each gets. */
const Kinds: Record<string, string> = {
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/mp4': 'm4a',
    'audio/x-m4a': 'm4a',
    'audio/m4a': 'm4a',
    'audio/aac': 'aac',
    'audio/ogg': 'ogg',
    'application/ogg': 'ogg',
    'audio/opus': 'opus',
    'audio/wav': 'wav',
    'audio/x-wav': 'wav',
    'audio/wave': 'wav',
    'audio/flac': 'flac',
    'audio/x-flac': 'flac',
    'audio/webm': 'webm',
}

const KindOfEnding: Record<string, string> = {
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    ogg: 'audio/ogg',
    oga: 'audio/ogg',
    opus: 'audio/ogg',
    wav: 'audio/wav',
    flac: 'audio/flac',
    mp4: 'audio/mp4',
    webm: 'audio/webm',
}

/** A sound file on the phone that is ready to be sent. */
export interface PickedFile {
    /** Where the phone has the file. */
    uri: string
    /** The name that the file gets on Discord. */
    name: string
    /** The name that the file has on the phone. */
    shown: string
    /** Such as `audio/mpeg`. */
    kind: string
    bytes: number
}

export type Picked =
    | { kind: 'file'; file: PickedFile }
    /** The user closed the chooser without a file. */
    | { kind: 'none' }
    | { kind: 'problem'; text: string }

const problem = (text: string): Picked => ({ kind: 'problem', text })

const NameLength = 8

/**
 * A name that no other sound file has.
 *
 * Discord names its copy of a sound on the phone after the name of the file,
 * so two files with the same name would play as one.
 */
function makeName(ending: string) {
    let name = ''
    while (name.length < NameLength)
        name += Math.floor(Math.random() * 36).toString(36)
    return `${name}.${ending}`
}

function getEnding(name: string, kind: string) {
    const dot = name.lastIndexOf('.')
    const ending = dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
    if (FileTypes.includes(ending)) return ending
    return Kinds[kind]
}

/** Opens the phone's file chooser for one sound file. */
export async function pickSound(): Promise<Picked> {
    const picker = getPicker()
    if (!picker)
        return problem(
            "This Discord version doesn't let plugins open the phone's files.",
        )

    let answer: unknown
    try {
        answer = await picker.pick({
            mode: 'import',
            type: ['audio/*', 'application/ogg'],
            allowMultiSelection: false,
        })
    } catch (error) {
        const { code, message } = (error ?? {}) as Record<string, unknown>
        // Older versions of the chooser name it another way
        if (/cancel/i.test(`${String(code)} ${String(message)}`))
            return { kind: 'none' }
        if (code === 'ASYNC_OP_IN_PROGRESS')
            return problem('The file chooser is already open.')
        return problem("The phone couldn't open its file chooser.")
    }

    const first: unknown = Array.isArray(answer) ? answer[0] : undefined
    if (typeof first !== 'object' || first === null) return { kind: 'none' }
    const { uri, name, size, type, error, isVirtual } = first as Record<
        string,
        unknown
    >

    if (typeof uri !== 'string' || !uri || error || isVirtual === true)
        return problem(
            "The phone couldn't read this file. Copy it to the phone itself, such as into Downloads, and choose it there.",
        )

    const shown = cleanText(name, 60) || 'The file'
    const said = typeof type === 'string' ? type.toLowerCase() : ''
    const ending = getEnding(typeof name === 'string' ? name : '', said)
    if (!ending)
        return problem(
            `"${shown}" isn't a sound file that the card can play. Choose an .mp3 or .m4a file.`,
        )

    if (typeof size !== 'number' || !(size > 0))
        return problem(
            "The phone doesn't say how big this file is. Copy it to the phone itself, such as into Downloads, and choose it there.",
        )
    const limit = getUploadLimit()
    if (size > limit)
        return problem(
            `"${shown}" has ${showSize(size)}. ${
                limit < MaxBytes
                    ? `Discord takes up to ${showSize(limit)} from an account without Nitro.`
                    : `The most is ${showSize(limit)}.`
            } A song as .mp3 or .m4a is mostly smaller.`,
        )

    return {
        kind: 'file',
        file: {
            uri,
            name: makeName(ending),
            shown,
            kind: /^audio\/[a-z0-9.+-]+$/.test(said)
                ? said
                : (KindOfEnding[ending] ?? 'application/octet-stream'),
            bytes: size,
        },
    }
}

/// THE PLACE
// A group with nobody but the user in it

/** What the plugin calls its group, so that the user knows what it is. */
export const PlaceName = 'Profile Music'

const GroupType = 3

interface Channel {
    id?: unknown
    type?: unknown
    name?: unknown
    ownerId?: unknown
    /** Everyone in the channel but the user. */
    recipients?: unknown
}

interface ChannelStore {
    getChannel?(id: string): Channel | null | undefined
    getMutablePrivateChannels?(): Record<string, Channel> | null | undefined
}

/** Whether nobody but the user reads this channel. */
function isOwnGroup(channel: Channel | null | undefined, userId: string) {
    if (!channel || channel.type !== GroupType || !isId(channel.id))
        return false
    if (channel.ownerId != null && channel.ownerId !== userId) return false
    return !Array.isArray(channel.recipients) || !channel.recipients.length
}

/**
 * The group that holds the user's sound files, if Discord has one.
 *
 * @param known The group that the plugin used before.
 */
export function findPlace(userId: string, known?: string) {
    try {
        const store = getStore<ChannelStore>('ChannelStore')
        if (known && isOwnGroup(store?.getChannel?.(known), userId))
            return known

        // After the plugin was installed again, the group is known by its name
        const all = store?.getMutablePrivateChannels?.() ?? {}
        for (const channel of Object.values(all))
            if (isOwnGroup(channel, userId) && channel.name === PlaceName)
                return channel.id as string
    } catch {}
}

async function makePlace(): Promise<Reply> {
    // What Discord's own "ensurePrivateChannel" sends for a group without others
    const made = await ask(
        'post',
        '/users/@me/channels',
        { recipients: [] },
        { oldFormErrors: true },
    )
    if (!made.ok) return made

    const { id, type, recipients } = (made.body ?? {}) as Channel
    const isAlone = !Array.isArray(recipients) || !recipients.length
    if (!isId(id) || type !== GroupType || !isAlone)
        return { ok: false, detail: 'Discord made no group' }

    // Only for the user's eyes. The group works without its name.
    await ask('patch', `/channels/${id}`, { name: PlaceName })
    return { ok: true, body: id }
}

/// SENDING

export type UploadStep = 'place' | 'room' | 'sending' | 'saving'

/** A sound file that Discord keeps now. */
export interface KeptSound {
    /** The address of the file, as a profile holds it. */
    file: string
    /** The message that holds the file. */
    message: string
    /** A link that loads the file now, if Discord gave one. */
    url?: string
}

export type UploadResult =
    | { ok: true; sound: KeptSound }
    | { ok: false; text: string }

const fail = (text: string): UploadResult => ({ ok: false, text })

const SendTimeout = 5 * 60_000

/**
 * Sends the file to the storage address that Discord gave for it.
 *
 * No account goes with it: the address itself is the permission.
 *
 * @returns `true`, or what went wrong.
 */
function sendBytes(
    url: string,
    file: PickedFile,
    onProgress: (share: number) => void,
) {
    return new Promise<true | string>(resolve => {
        try {
            const request = new XMLHttpRequest()
            request.open('PUT', url)
            request.setRequestHeader('Content-Type', file.kind)
            request.withCredentials = false
            request.timeout = SendTimeout
            request.onload = () =>
                resolve(
                    request.status >= 200 && request.status < 300
                        ? true
                        : `error ${request.status}`,
                )
            request.onerror = () => resolve('no connection')
            request.ontimeout = () => resolve('it took too long')
            request.onabort = () => resolve('it was stopped')
            if (request.upload)
                request.upload.onprogress = event => {
                    if (event.total > 0)
                        onProgress(Math.min(1, event.loaded / event.total))
                }

            // React Native reads the file itself. The app hands its own files over the same way.
            request.send({
                uri: file.uri,
                type: file.kind,
                name: file.name,
            } as never)
        } catch {
            resolve("the phone couldn't send it")
        }
    })
}

const TooBig =
    'Discord says that this file is too big for your account. Choose a smaller one.'

interface UploadOptions {
    userId: string
    file: PickedFile
    /** The group that the plugin used before. */
    place?: string
    /** The group that holds the files from now on. */
    onPlace(channel: string): void
    /** @param share How much of the file is sent, from 0 to 1. */
    onStep(step: UploadStep, share?: number): void
}

/** Puts a sound file into the user's own group on Discord. */
export async function uploadSound({
    userId,
    file,
    place,
    onPlace,
    onStep,
}: UploadOptions): Promise<UploadResult> {
    onStep('place')
    let channel = findPlace(userId, place)
    if (!channel) {
        const made = await makePlace()
        if (!made.ok)
            return fail(
                `Discord couldn't make your private group (${made.detail}). Try again later.`,
            )
        channel = made.body as string
    }
    if (channel !== place) onPlace(channel)

    onStep('room')
    const room = await ask('post', `/channels/${channel}/attachments`, {
        files: [
            {
                filename: file.name,
                file_size: file.bytes,
                id: '0',
                is_clip: false,
            },
        ],
    })
    if (!room.ok)
        return fail(
            room.status === 413 || room.code === 40005
                ? TooBig
                : `Discord didn't make room for the file (${room.detail}).`,
        )
    const slot = room.body?.attachments?.[0]
    const target: unknown = slot?.upload_url
    const stored: unknown = slot?.upload_filename
    if (
        typeof target !== 'string' ||
        !/^https:\/\/[^\s]+$/.test(target) ||
        typeof stored !== 'string' ||
        !stored
    )
        return fail("Discord's answer about the upload couldn't be read.")

    onStep('sending', 0)
    const sent = await sendBytes(target, file, share =>
        onStep('sending', share),
    )
    if (sent !== true)
        return fail(
            `The file didn't reach Discord (${sent}). Check your connection and try again.`,
        )

    onStep('saving')
    const saved = await ask('post', `/channels/${channel}/messages`, {
        content: '',
        attachments: [
            { id: '0', filename: file.name, uploaded_filename: stored },
        ],
    })
    if (!saved.ok)
        return fail(
            saved.status === 413 || saved.code === 40005
                ? TooBig
                : `Discord couldn't keep the file (${saved.detail}).`,
        )

    const message: unknown = saved.body?.id
    const kept = saved.body?.attachments?.[0]
    const address =
        isId(kept?.id) && typeof kept?.filename === 'string'
            ? fixFile(
                  getDiscordFile({
                      channel,
                      id: kept.id,
                      name: kept.filename,
                  }),
              )
            : undefined
    if (!isId(message) || !address) {
        // Nothing stays on Discord that the plugin can't use
        if (isId(message))
            await ask('del', `/channels/${channel}/messages/${message}`)
        return fail("Discord kept the file in a way that the card can't play.")
    }

    const url: unknown = kept.url
    return {
        ok: true,
        sound: {
            file: address,
            message,
            url:
                typeof url === 'string' && keepLink(address, url)
                    ? url
                    : undefined,
        },
    }
}

/**
 * Deletes the message that holds a sound file.
 *
 * @returns Whether the file is gone from Discord now.
 */
export async function deleteSound(file: string, message: string | undefined) {
    const ref = readDiscordFile(file)
    if (!ref || !isId(message)) return false

    const gone = await ask(
        'del',
        `/channels/${ref.channel}/messages/${message}`,
    )
    return gone.ok || gone.status === 404
}

/// PLAYING

/** Asks Discord for a link to one of its files that works now. */
export const refreshLink: Refresher = async url => {
    const answer = await ask('post', '/attachments/refresh-urls', {
        attachment_urls: [url],
    })
    if (!answer.ok) {
        // Discord knows no such file
        if (answer.status === 400 || answer.status === 404) return
        throw new Error(answer.detail)
    }

    const fresh: unknown = answer.body?.refreshed_urls?.[0]?.refreshed
    return typeof fresh === 'string' ? fresh : undefined
}
