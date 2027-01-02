import { hostBridge, hostBridgeAsync } from '../host'

/**
 * Calls to Duskcord's Kotlin side that only exist in Phoenix, such as showing a toast or opening a link.
 * In the other client React Native has modules for these.
 */

type Answer = { result?: unknown; error?: unknown }

const pending = new Map<number, (answer: Answer) => void>()
/** Above the numbers of the bundle's own calls, which count up from 1. */
let nextCall = 2 ** 30

function payload(method: string, args: unknown[]) {
    return JSON.stringify({
        duskcord: { method: `duskcord.phoenix.${method}`, args },
    })
}

/** Calls the app and waits. Returns nothing when the app has no answer. */
export function callApp<T = unknown>(
    method: string,
    ...args: unknown[]
): T | undefined {
    try {
        const answer: Answer = JSON.parse(hostBridge(payload(method, args)))
        return (answer.result ?? undefined) as T | undefined
    } catch {
        return undefined
    }
}

/** Calls the app without waiting, for things that take time, such as a dialog that the user answers. */
export function callAppLater<T = unknown>(
    method: string,
    ...args: unknown[]
): Promise<T | undefined> {
    return new Promise(resolve => {
        const id = nextCall++
        pending.set(id, answer =>
            resolve((answer.result ?? undefined) as T | undefined),
        )
        hostBridgeAsync(id, payload(method, args))
    })
}

/** Takes the answer to a call of {@link callAppLater}. Returns whether the number was one of these calls. */
export function receiveAppAnswer(id: number, answer: string): boolean {
    const resolve = pending.get(id)
    if (!resolve) return false

    pending.delete(id)
    try {
        resolve(JSON.parse(answer))
    } catch {
        resolve({})
    }
    return true
}

export interface Window {
    width: number
    height: number
    scale: number
    fontScale: number
    /** Android's API level. */
    sdk: number
    /** The app version of Discord. */
    discord: string
    /** The build number of Discord. */
    build: string
    /** The language of the phone, such as `tr-TR`. */
    locale: string
}

let window: Window | undefined

/** A text that Duskcord itself shows, in the language of the phone. Duskcord has its texts in these two. */
export const appText = (english: string, turkish: string) =>
    appWindow().locale.toLowerCase().startsWith('tr') ? turkish : english

/** The size of the screen and other facts about the phone. Asked once. */
export function appWindow(): Window {
    return (window ??= {
        width: 360,
        height: 760,
        scale: 3,
        fontScale: 1,
        sdk: 0,
        discord: '',
        build: '',
        locale: 'en-US',
        ...callApp<Partial<Window>>('window'),
    })
}
