import { callApp } from '../native/app'

/**
 * On which kinds of device people are online. The app keeps that from what Discord's gateway tells, see
 * `Presences.kt`. It answers for one person at a time, and tells when the answer for one of them changed.
 */

export interface Presence {
    status: string
    /** The status on each kind of device, such as `{ desktop: 'online', mobile: 'idle' }`. */
    devices: Record<string, string>
}

/** A device of the user of this phone. */
interface Session {
    sessionId: string
    status: string
    clientInfo: { client: string; os: string; version: number }
    activities: never[]
    active: boolean
}

/** The app names the user of this phone so, as scripts know who that is. */
const Own = '0'

/** What the app answered so far. */
const known = new Map<string, Presence | null>()
/** More people than a script asks about in one go. */
const MaxKnown = 3000

let sessions: Record<string, Session> | undefined

/** Changes come in groups, as when a list of people opens. The listeners hear of them together. */
const TellMs = 300
let telling: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

/** How the person is online. Undefined for somebody who is offline, or who Discord told nothing about. */
export function presenceOf(user: string): Presence | undefined {
    let presence = known.get(user)
    if (presence === undefined) {
        presence = callApp<Presence>('discord.presence', user) ?? null
        if (known.size >= MaxKnown) known.clear()
        known.set(user, presence)
    }
    return presence ?? undefined
}

/** The devices on which the user of this phone is online, each with a number of its own instead of Discord's id. */
export function ownSessions(): Record<string, Session> {
    return (sessions ??= Object.fromEntries(
        (
            callApp<Array<{ device: string; status: string }>>(
                'discord.devices',
            ) ?? []
        ).map(({ device, status }, index) => [
            `${index}`,
            {
                sessionId: `${index}`,
                status,
                clientInfo: { client: device, os: 'unknown', version: 0 },
                activities: [],
                active: true,
            },
        ]),
    ))
}

/** Runs the listener after something changed that a script asked about. */
export function onPresences(listener: () => void) {
    listeners.add(listener)
}

/** The app tells that these people are online another way now. */
export function presencesChanged(users: unknown) {
    if (!Array.isArray(users)) return

    for (const user of users)
        if (user === Own) sessions = undefined
        else known.delete(user)
    if (telling !== undefined) return
    telling = setTimeout(() => {
        telling = undefined
        for (const listener of [...listeners]) listener()
    }, TellMs)
}
