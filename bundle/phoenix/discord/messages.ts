import { describe } from '../env/console'
import { hostLog, LogLevel } from '../host'
import { callApp } from '../native/app'
import { watchAlerts } from './overlays'

/**
 * Discord's actions for messages: `sendMessage` and `editMessage`.
 *
 * In the other client a plugin changes a message, or keeps it back, with a patch on these two functions. Phoenix
 * sends a message from its core, where no script reaches. So Duskcord's Kotlin side holds a message of the user at
 * the door to the network and gives it to {@link outgoing}, which calls the function here with it, the patches of
 * the plugins included. What reaches the function behind the patches is what leaves. See `docs/phoenix.md`.
 *
 * Duskcord can't send a message by itself in Phoenix. A call that no message of the user waits for fails.
 */

/** What the app tells about a message that the user sends or edits, see `MessageBody.kt`. */
export interface OutgoingFields {
    content: string
    flags: number
    tts: boolean
    nonce: string | null
    /** The message it answers. */
    replyTo: string | null
    stickers: number
    attachments: number
}

interface Message {
    content?: string
    [key: string]: unknown
}

interface Waiting {
    id: number
    edit: boolean
    channel: string
    /** The message that an edit changes. */
    message: string | null
    /** The text and the flags as Phoenix's core wrote them. */
    content: string
    flags: number
    nonce: string
    done: boolean
    /** Alerts that a patch opened for it. The user's answer decides about the message. */
    alerts: Set<string>
}

/** Discord's flag for a message without a notification. */
const Silent = 4096

/**
 * Discord takes this word off the start of a message and sends the message without a notification. Phoenix's core
 * does that before the message comes here.
 */
const SilentWord = /^@silent(?:\s+|$)/

/** After its alert closed, code of a plugin gets this long to send the message. */
const GraceMs = 300

const waiting = new Map<number, Waiting>()
const byOptions = new WeakMap<object, Waiting>()
const byAlert = new Map<string, Waiting>()

/** The message whose patches run right now. */
let running: Waiting | undefined

type Action = 'send' | 'keep' | 'wait'

function answer(
    request: Waiting,
    action: Action,
    changes?: { content?: string; flags?: number },
) {
    if (request.done) return

    if (action !== 'wait') {
        request.done = true
        waiting.delete(request.id)
        for (const key of request.alerts) byAlert.delete(key)
        request.alerts.clear()
    }

    callApp('discord.answer', request.id, { action, ...changes })
}

/** The message of the user that a call of Discord's function is about. */
function sentRequest(options: unknown): Waiting | undefined {
    if (running && !running.done && !running.edit) return running

    if (options && typeof options === 'object') {
        const known = byOptions.get(options)
        if (known && !known.done) return known

        // A patch can hand on a copy of the options
        const { nonce } = options as { nonce?: unknown }
        if (typeof nonce === 'string')
            for (const request of waiting.values())
                if (!request.edit && request.nonce === nonce) return request
    }

    return undefined
}

function editRequest(channel: string, message: string): Waiting | undefined {
    if (running && !running.done && running.edit) return running

    for (const request of waiting.values())
        if (
            request.edit &&
            request.channel === channel &&
            request.message === message
        )
            return request

    return undefined
}

const NotByItself = "Duskcord can't send a message by itself in Phoenix"

/** Discord's own function, behind every patch: the message leaves with the text that it got. */
function sendOriginal(
    _channel: string,
    message?: Message,
    _waitForChannelReady?: unknown,
    options?: unknown,
): Promise<void> {
    const request = sentRequest(options)
    if (!request) return Promise.reject(new Error(NotByItself))

    let content = typeof message?.content === 'string' ? message.content : ''
    let flags = request.flags & ~Silent
    if (SilentWord.test(content)) {
        content = content.replace(SilentWord, '')
        flags |= Silent
    }

    answer(request, 'send', {
        ...(content !== request.content && { content }),
        ...(flags !== request.flags && { flags }),
    })
    return Promise.resolve()
}

function editOriginal(
    channel: string,
    messageId: string,
    message?: Message,
): Promise<void> {
    const request = editRequest(channel, messageId)
    if (!request) return Promise.reject(new Error(NotByItself))

    const content =
        typeof message?.content === 'string' ? message.content : request.content
    answer(request, 'send', content === request.content ? {} : { content })
    return Promise.resolve()
}

let send: typeof sendOriginal = sendOriginal
let edit: typeof editOriginal = editOriginal

/** The kinds of the gateway's messages that have to wait for the scripts, see `incoming.ts`. */
let holds: readonly string[] = []

/** From now on the app waits with messages of the gateway of these kinds until the scripts looked at them. */
export function holdEvents(kinds: readonly string[]) {
    if (
        holds.length === kinds.length &&
        kinds.every(kind => holds.includes(kind))
    )
        return
    holds = kinds
    tellWants()
}

/**
 * Tells the app which messages have to wait for the scripts: only those that a patch looks at. The events of the
 * gateway, the messages that Phoenix loads and the hints of the open chat are always wanted, see `gateway.ts` and
 * `screens/channel.ts`.
 */
export function tellWants() {
    callApp('discord.want', {
        sent: send !== sendOriginal,
        edits: edit !== editOriginal,
        events: true,
        loaded: true,
        channel: true,
        holds,
    })
}

/**
 * Discord's module with the two functions, which the bundle and plugins find by these names. A patch replaces a
 * function on it, and takes its own away again when the plugin stops. Both tell the app. The functions that go to a
 * message join them in `modules/discord.ts`.
 */
export const MessageActions = Object.defineProperties(
    {},
    {
        sendMessage: {
            enumerable: true,
            configurable: true,
            get: () => send,
            set(next: typeof sendOriginal) {
                send = typeof next === 'function' ? next : sendOriginal
                tellWants()
            },
        },
        editMessage: {
            enumerable: true,
            configurable: true,
            get: () => edit,
            set(next: typeof editOriginal) {
                edit = typeof next === 'function' ? next : editOriginal
                tellWants()
            },
        },
    },
) as { sendMessage: typeof sendOriginal; editMessage: typeof editOriginal }

function isPromise(value: unknown): value is Promise<unknown> {
    return (
        value != null &&
        typeof (value as { then?: unknown }).then === 'function'
    )
}

/**
 * A message of the user is on its way out and waits for the scripts. The app calls this with the number it gave
 * the message. Every way out of here answers the app, or leaves the message to a question that a patch asked.
 */
export function outgoing(
    id: number,
    isEdit: boolean,
    channel: string,
    messageId: string | null,
    fields: OutgoingFields,
) {
    const request: Waiting = {
        id,
        edit: isEdit,
        channel,
        message: messageId,
        content: fields.content,
        flags: fields.flags,
        nonce: fields.nonce ?? `duskcord-${id}`,
        done: false,
        alerts: new Set(),
    }
    waiting.set(id, request)

    let result: unknown
    running = request
    try {
        if (isEdit)
            result = MessageActions.editMessage(channel, messageId ?? '', {
                content: fields.content,
            })
        else {
            const options = {
                nonce: request.nonce,
                ...(fields.replyTo && {
                    messageReference: {
                        channel_id: channel,
                        message_id: fields.replyTo,
                    },
                }),
            }
            byOptions.set(options, request)

            result = MessageActions.sendMessage(
                channel,
                {
                    // As the user typed it, the way a patch sees it in the other client
                    content:
                        fields.flags & Silent
                            ? `@silent ${fields.content}`
                            : fields.content,
                    tts: fields.tts,
                    invalidEmojis: [],
                    validNonShortcutEmojis: [],
                },
                undefined,
                options,
            )
        }
    } catch (error) {
        // The user wanted to send it, and a plugin that fails must not stand in the way
        hostLog(
            LogLevel.Error,
            `A patch failed on a message, which leaves as it came: ${describe(error)}`,
        )
        answer(request, 'send')
        return
    } finally {
        running = undefined
    }

    // A failed promise of Discord's function is told to its caller. Nothing else has to hear of it.
    if (isPromise(result)) result.then(undefined, () => {})
    if (request.done) return

    // A patch that asks the user, or that works on the message for a while
    if (request.alerts.size || isPromise(result)) {
        answer(request, 'wait')
        if (isPromise(result)) {
            // The patch is through. Without an open question, nothing will send the message anymore.
            const settled = () => {
                if (!request.alerts.size) answer(request, 'keep')
            }
            result.then(settled, settled)
        }
        return
    }

    // A patch that returns without a call of Discord's function keeps the message back
    answer(request, 'keep')
}

/** The only message that waits for an answer of the user, if there is exactly one. */
function onlyAsking(): Waiting | undefined {
    let found: Waiting | undefined
    for (const request of waiting.values()) {
        if (found) return undefined
        found = request
    }
    return found
}

watchAlerts({
    opened(key) {
        // An alert that opens a moment after the patch returned belongs to the message that waits
        const request = running ?? onlyAsking()
        if (!request || request.done) return

        request.alerts.add(key)
        byAlert.set(key, request)
    },
    closed(key) {
        const request = byAlert.get(key)
        if (!request) return

        byAlert.delete(key)
        request.alerts.delete(key)
        if (request.done || request.alerts.size) return

        // A button that sends the message does it in its press, before the alert closes
        setTimeout(() => {
            if (!request.alerts.size) answer(request, 'keep')
        }, GraceMs)
    },
})
