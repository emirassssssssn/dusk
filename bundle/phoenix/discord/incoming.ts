import { callApp } from '../native/app'
import { FluxDispatcher } from './flux'
import { rawOf } from './history'
import { holdEvents } from './messages'
import type { Payload } from './flux'

/**
 * What plugins make of Discord's actions about messages counts for Phoenix as well.
 *
 * In the other client the chat draws what the stores hold, and the stores follow the actions. A plugin that keeps an
 * action back, such as the one that deletes a message, changes the chat. So does a plugin that changes an action, or
 * dispatches one of its own. Phoenix's core gets the same from Discord's gateway, before any script. So while a
 * plugin has a patch on such an action, the app waits with it until the patches ran here, see `IncomingMessages.kt`.
 * What reaches the dispatcher behind the patches is what Phoenix gets.
 */

/** The actions about messages that Phoenix's core also gets from the gateway, under the same names. */
const Kinds = [
    'MESSAGE_CREATE',
    'MESSAGE_UPDATE',
    'MESSAGE_DELETE',
    'MESSAGE_DELETE_BULK',
] as const

const isKind = (type: string) => (Kinds as readonly string[]).includes(type)

interface Expected {
    kind: string
    /** The message that the action is about, or the channel for an action about many. */
    about: unknown
    /** What reached the dispatcher, if anything did. */
    arrived?: Payload
}

/** The action of the gateway that is on its way through the patches. */
let expected: Expected | undefined

const aboutOf = (payload: Payload): unknown =>
    payload.type === 'MESSAGE_DELETE_BULK'
        ? payload.channelId
        : (payload.id ?? payload.message?.id)

/** What the gateway would tell for an action, in its own names. Undefined for an action that lacks something. */
function toData(payload: Payload): Record<string, unknown> | undefined {
    const { type, message } = payload
    const guild = payload.guildId ? { guild_id: payload.guildId } : {}

    switch (type) {
        case 'MESSAGE_CREATE':
        case 'MESSAGE_UPDATE': {
            if (!message || typeof message.id !== 'string') return undefined
            const channel = message.channel_id ?? payload.channelId
            return typeof channel === 'string'
                ? { ...guild, ...message, channel_id: channel }
                : undefined
        }
        case 'MESSAGE_DELETE':
            return typeof payload.id === 'string' &&
                typeof payload.channelId === 'string'
                ? { ...guild, id: payload.id, channel_id: payload.channelId }
                : undefined
        case 'MESSAGE_DELETE_BULK':
            return Array.isArray(payload.ids) &&
                typeof payload.channelId === 'string'
                ? { ...guild, ids: payload.ids, channel_id: payload.channelId }
                : undefined
    }
    return undefined
}

/**
 * An action of the gateway comes next. Returns what to call once it went through the dispatcher: it tells the app
 * what became of it, if Phoenix waits for it under the number `waits`.
 */
export function expect(
    kind: string,
    data: Record<string, unknown> | undefined,
    waits: number | undefined,
): () => void {
    if (!isKind(kind)) return () => {}

    // A patch can change the message itself, so what it told is written down before
    const before = waits && data ? JSON.stringify(data) : undefined
    const mine: Expected = {
        kind,
        about: kind === 'MESSAGE_DELETE_BULK' ? data?.channel_id : data?.id,
    }
    expected = mine

    return () => {
        if (expected === mine) expected = undefined
        if (!waits) return

        // Phoenix can read what Duskcord can't
        if (!data) return answer(waits, { action: 'pass' })
        if (!mine.arrived) return answer(waits, { action: 'drop' })

        const now = toData(mine.arrived)
        const after = now && JSON.stringify({ ...data, ...now })
        answer(
            waits,
            after === undefined || after === before
                ? { action: 'pass' }
                : { action: 'change', data: after },
        )
    }
}

const answer = (
    id: number,
    verdict: { action: 'pass' | 'drop' | 'change'; data?: string },
) => void callApp('discord.settle', id, verdict)

/** What every message of Discord has. Phoenix reads them all, and a message of a plugin can lack some. */
function complete(message: Record<string, any>): Record<string, unknown> {
    const { author } = message
    return {
        type: 0,
        content: '',
        timestamp: new Date().toISOString(),
        edited_timestamp: null,
        tts: false,
        pinned: false,
        mention_everyone: false,
        mentions: [],
        mention_roles: [],
        attachments: [],
        embeds: [],
        components: [],
        flags: 0,
        ...message,
        author: {
            username: '',
            global_name: null,
            discriminator: '0',
            avatar: null,
            ...author,
        },
    }
}

/** Tells Phoenix of an action that a plugin dispatched, as the gateway would. */
function tell(payload: Payload) {
    let data: Record<string, any> | undefined = toData(payload)
    if (!data) return

    if (payload.type === 'MESSAGE_UPDATE') {
        // Phoenix gets whole messages, and a plugin often names only what changed
        const known = rawOf(data.channel_id, data.id)
        if (known) data = { ...known, ...data }
    }
    if (
        payload.type === 'MESSAGE_CREATE' ||
        payload.type === 'MESSAGE_UPDATE'
    ) {
        // Nobody knows who wrote it, so there is no message to show
        if (typeof data.author?.id !== 'string') return
        data = complete(data)
    }
    callApp('discord.add', payload.type, JSON.stringify(data))
}

FluxDispatcher.onArrival = payload => {
    if (typeof payload.type !== 'string' || !isKind(payload.type)) return

    if (
        expected &&
        !expected.arrived &&
        expected.kind === payload.type &&
        expected.about === aboutOf(payload)
    ) {
        expected.arrived = payload
        return
    }
    tell(payload)
}

FluxDispatcher.onPatches = types =>
    holdEvents(types ? Kinds.filter(kind => types.includes(kind)) : [...Kinds])
