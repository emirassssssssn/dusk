import { removeRootLayer } from '@duskcord/ui/_'

/**
 * What the element inspector does now:
 * - `off`: nothing shows.
 * - `picking`: a touch on the screen picks a part, and the app below gets no touches.
 * - `panel`: the panel shows the picked part, and the app works as always.
 * - `small`: only a few buttons show, at the side of the screen.
 */
export type InspectorMode = 'off' | 'picking' | 'panel' | 'small'

export const InspectorLayerId = 'duskcord.inspector'

let mode: InspectorMode = 'off'
const listeners = new Set<() => void>()

export const getInspectorMode = () => mode

export function subscribeInspector(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
}

export function setInspectorMode(next: InspectorMode) {
    if (mode === next) return

    mode = next
    for (const listener of listeners)
        try {
            listener()
        } catch {}
}

export function stopInspector() {
    setInspectorMode('off')
    removeRootLayer(InspectorLayerId)
}
