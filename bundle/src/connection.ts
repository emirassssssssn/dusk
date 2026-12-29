import { getStore, onFluxEventDispatched } from '@duskcord/discord/flux'

/** Checked in Discord 352.6 and 360.9. */
interface GatewayConnectionStore {
    isConnected?(): boolean
}

/**
 * What Discord tells when it has its connection: a new one, or one that it took up again after a break.
 * Discord's own callbacks for after the connection wait for the same two.
 */
const ConnectedEvents = ['CONNECTION_OPEN', 'CONNECTION_RESUMED']

/**
 * Runs {@link callback} once, when Discord has its connection and shows the account of the user.
 * Also runs if the connection was there first, as after a start of the app in the background.
 *
 * @returns A function that ends the wait.
 */
export function onceConnected(callback: () => void) {
    let isDone = false
    let stopStore = () => {}

    const stop = () => {
        isDone = true
        for (const stopEvent of stopEvents) stopEvent()
        stopStore()
    }

    const finish = () => {
        if (isDone) return
        stop()

        try {
            callback()
        } catch (e) {
            // Runs inside Discord's own handling of the event, which must go on
            console.error('Failed to run after the connection', e)
        }
    }

    const stopEvents = ConnectedEvents.map(type =>
        onFluxEventDispatched(type, payload => {
            finish()
            return payload
        }),
    )

    // Can answer at once, so `stopEvents` has to be there first
    const stopWait = getStore('GatewayConnectionStore', store => {
        try {
            if ((store as GatewayConnectionStore).isConnected?.()) finish()
        } catch {
            // The events tell then
        }
    })

    if (isDone) stopWait()
    else stopStore = stopWait

    return stop
}
