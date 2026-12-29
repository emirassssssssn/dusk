import type { LogLevel } from '~/console/buffer'

/*
 * Messages of the computer link, after the Android loader checked the code with the computer and opened each frame.
 * `bundle/scripts/link/protocol.ts` has the computer's side, and both must stay in step. A message too long for a
 * frame goes in pieces, see `./pieces`.
 */

/**
 * What this version of the app does besides running code, in its first message:
 * - `parts`: puts messages in pieces together, see `./pieces`.
 * - `devtools`: runs React DevTools, see `~/devtools`.
 * - `plugins`: runs plugins from the computer, see `./plugins`.
 *
 * The computer sends none of these to a phone that doesn't name it.
 */
export const PhoneFeatures = ['parts', 'devtools', 'plugins'] as const

export type PhoneFeature = (typeof PhoneFeatures)[number]

/** A message of React DevTools, as its backend and its window send them to each other. */
export interface DevToolsEnvelope {
    event: string
    payload?: unknown
}

/** Most messages of React DevTools in one message of the link. */
export const MaxDevToolsMessages = 10_000

/** Code to run, from the computer. */
export interface RunMessage {
    type: 'run'
    id: number
    code: string
}

/** Messages from the computer that the app has a use for. */
export type ComputerMessage =
    | RunMessage
    /** Starts React DevTools with the code of its backend, from the DevTools that run on the computer. */
    | { type: 'devtools-start'; backend: string; filters?: unknown[] }
    | { type: 'devtools'; messages: DevToolsEnvelope[] }
    | { type: 'devtools-stop' }
    /** Starts a plugin, or starts it again with new code. */
    | { type: 'plugin'; manifest: Record<string, unknown>; script: string }
    | { type: 'plugin-stop'; id: string }

export interface LogLine {
    time: number
    level: LogLevel
    /** ID of the plugin that wrote it. */
    tag?: string
    text: string
}

/** Messages to the computer. Every text in them went through the filter that hides secrets. */
export type PhoneMessage =
    | {
          type: 'info'
          app: string
          version: string
          discord: string
          system: string
          features: PhoneFeature[]
      }
    | { type: 'logs'; lines: LogLine[] }
    | { type: 'result'; id: number; ok: boolean; text: string; ms: number }
    | { type: 'devtools'; messages: DevToolsEnvelope[] }
    /** React DevTools started, or stopped. `text` says why it stopped, unless the computer stopped it. */
    | { type: 'devtools-state'; state: 'started' | 'stopped'; text?: string }
    | {
          type: 'plugin-state'
          id: string
          state: 'started' | 'failed' | 'stopped'
          text: string
      }

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

function readEnvelopes(value: unknown): DevToolsEnvelope[] | undefined {
    if (!Array.isArray(value) || value.length > MaxDevToolsMessages) return

    const envelopes: DevToolsEnvelope[] = []
    for (const item of value) {
        if (!isObject(item) || typeof item.event !== 'string') return
        envelopes.push({ event: item.event, payload: item.payload })
    }
    return envelopes
}

/** Reads a message from the computer, already out of JSON. `undefined` for one that the app has no use for. */
export function readComputerMessage(
    message: unknown,
): ComputerMessage | undefined {
    if (!isObject(message)) return

    switch (message.type) {
        case 'run': {
            const { id, code } = message
            if (
                typeof id === 'number' &&
                Number.isSafeInteger(id) &&
                typeof code === 'string'
            )
                return { type: 'run', id, code }
            return
        }
        case 'devtools-start': {
            const { backend, filters } = message
            if (typeof backend !== 'string' || !backend) return
            if (filters !== undefined && !Array.isArray(filters)) return
            return filters
                ? { type: 'devtools-start', backend, filters }
                : { type: 'devtools-start', backend }
        }
        case 'devtools': {
            const messages = readEnvelopes(message.messages)
            return messages && { type: 'devtools', messages }
        }
        case 'devtools-stop':
            return { type: 'devtools-stop' }
        case 'plugin': {
            const { manifest, script } = message
            if (isObject(manifest) && typeof script === 'string')
                return { type: 'plugin', manifest, script }
            return
        }
        case 'plugin-stop': {
            const { id } = message
            if (typeof id === 'string') return { type: 'plugin-stop', id }
            return
        }
    }
}

/** Reads a message from the computer. `undefined` for one that the app has no use for. */
export function parseComputerMessage(
    text: string,
): ComputerMessage | undefined {
    let message: unknown
    try {
        message = JSON.parse(text)
    } catch {
        return
    }
    return readComputerMessage(message)
}
