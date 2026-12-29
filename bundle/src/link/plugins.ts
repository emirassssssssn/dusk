import {
    DevPluginError,
    endDevPlugin,
    endDevPlugins,
    onDevPluginEnded,
    runDevPlugin,
} from '@duskcord/plugins/_'
import { cleanText } from '~/console/text'
import { formatError } from './format'
import type { LinkFeature, SendToComputer } from './state'

/**
 * Plugins from the computer over the link: the computer builds a plugin from its folder and sends it, again at each
 * change, and the plugin system runs it from memory, see `dev-plugins.ts` there. They end with the link.
 */

/** Longest text about a plugin that goes to the computer. */
export const MaxStateText = 8000

const Texts = {
    started: 'Started.',
    replaced: (id: string) =>
        `Started in the place of the installed plugin "${id}", which comes back when this one stops.`,
    stopped: 'Stopped.',
    stoppedOnPhone: 'It was turned off on the phone.',
}

/** Names of the plugins that run from the computer now, by ID, for the bar and the page of the link. */
let running: ReadonlyMap<string, string> = new Map()
const listeners = new Set<() => void>()

export const getLinkPlugins = () => running

export function subscribeLinkPlugins(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
}

function setRunning(id: string, name: string | undefined) {
    const next = new Map(running)
    if (name === undefined) next.delete(id)
    else next.set(id, name)
    running = next
    for (const listener of listeners)
        try {
            listener()
        } catch {}
}

const describe = (error: unknown) =>
    error instanceof DevPluginError
        ? cleanText(error.message, MaxStateText)
        : cleanText(formatError(error), MaxStateText)

/** Plugins from the computer for one link. */
export function createLinkPlugins(send: SendToComputer): LinkFeature {
    // A plugin that starts while the link ends is ended after its start, which is no news for a later link
    let isStopped = false
    const unsubscribe = onDevPluginEnded((id, by) => {
        setRunning(id, undefined)
        if (by === 'phone')
            send({
                type: 'plugin-state',
                id,
                state: 'stopped',
                text: Texts.stoppedOnPhone,
            })
    })

    function start(manifest: Record<string, unknown>, script: string) {
        const id = typeof manifest.id === 'string' ? manifest.id : '?'
        const name = typeof manifest.name === 'string' ? manifest.name : id

        runDevPlugin(manifest, script).then(
            ({ replaced, error }) => {
                if (isStopped) return
                if (error !== undefined) {
                    send({
                        type: 'plugin-state',
                        id,
                        state: 'failed',
                        text: describe(error),
                    })
                    return
                }
                setRunning(id, name)
                send({
                    type: 'plugin-state',
                    id,
                    state: 'started',
                    text: replaced ? Texts.replaced(id) : Texts.started,
                })
            },
            error => {
                if (isStopped) return
                send({
                    type: 'plugin-state',
                    id,
                    state: 'failed',
                    text: describe(error),
                })
            },
        )
    }

    return {
        handle(message) {
            if (message.type === 'plugin')
                start(message.manifest, message.script)
            else if (message.type === 'plugin-stop')
                // After a start that runs now, which says so first
                void endDevPlugin(message.id, 'computer').then(() => {
                    if (isStopped) return
                    send({
                        type: 'plugin-state',
                        id: message.id,
                        state: 'stopped',
                        text: Texts.stopped,
                    })
                })
        },
        stop() {
            isStopped = true
            unsubscribe()
            running = new Map()
            for (const listener of listeners)
                try {
                    listener()
                } catch {}
            void endDevPlugins('link')
        },
    }
}
