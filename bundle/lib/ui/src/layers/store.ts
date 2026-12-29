import type { ComponentType } from 'react'

export interface RootLayer {
    id: string
    Component: ComponentType
    onError?(error: unknown): void
}

let layers: readonly RootLayer[] = []
const listeners = new Set<() => void>()
let isInstalled = false

function changed() {
    for (const listener of listeners)
        try {
            listener()
        } catch {}
}

export const subscribeRootLayers = (listener: () => void) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
}

/** The layers, in the order they draw. A new list after each change. */
export const getRootLayers = () => layers

/** Says that the root of the app got the part that draws layers. */
export function setRootLayersInstalled() {
    isInstalled = true
}

/** Returns whether a layer can show, which needs Duskcord's part next to the root of the app. */
export const canShowRootLayers = () => isInstalled

/** IDs of the layers, in the order they draw. */
export const getRootLayerIds = () => layers.map(layer => layer.id)

/**
 * Draws a part above every screen of the app, until {@link removeRootLayer}. A layer with the same ID is
 * replaced, and draws on top.
 *
 * The part sits outside of everything Discord sets up for its own screens, so it draws with plain React
 * Native parts. A layer that throws while it draws is taken away, and `onError` hears why.
 */
export function addRootLayer(
    id: string,
    Component: ComponentType,
    onError?: (error: unknown) => void,
) {
    layers = [
        ...layers.filter(layer => layer.id !== id),
        { id, Component, onError },
    ]
    changed()
}

export function removeRootLayer(id: string) {
    if (!layers.some(layer => layer.id === id)) return

    layers = layers.filter(layer => layer.id !== id)
    changed()
}
