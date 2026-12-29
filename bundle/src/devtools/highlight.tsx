import { addRootLayer, removeRootLayer } from '@duskcord/ui/_'
import { useSyncExternalStore } from 'react'
import { StyleSheet, View } from 'react-native'
import { findCurrentFiber, getInstanceFiber } from '~/inspector/fiber'
import { getFabricUi, measureFiber } from '~/inspector/hit'
import type { Frame } from '~/inspector/hit'

/**
 * Frames on the phone the parts that React DevTools points at on the computer, as when the mouse is over a part in
 * its tree. DevTools hands over the native parts of what it points at, which are measured like the element
 * inspector measures them.
 */

const LayerId = 'duskcord.devtools.highlight'

/** Most parts framed at once. */
export const MaxFramed = 32

/** The same in every theme, so that the frame stands out. */
const BoxColors = { border: '#3B82F6', fill: 'rgba(59, 130, 246, 0.2)' }

let frames: readonly Frame[] = []
let request = 0
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
}

function setFrames(next: readonly Frame[]) {
    const wasShown = frames.length > 0
    frames = next
    if (next.length && !wasShown)
        addRootLayer(LayerId, HighlightLayer, () => {
            frames = []
        })
    else if (!next.length && wasShown) removeRootLayer(LayerId)

    for (const listener of listeners)
        try {
            listener()
        } catch {}
}

/** Frames the parts. Only the last call shows, as measuring waits for the native side. */
export async function showHighlight(elements: readonly unknown[]) {
    const id = ++request
    const ui = getFabricUi()
    if (!ui) return

    const found: Frame[] = []
    for (const element of elements.slice(0, MaxFramed)) {
        const fiber = getInstanceFiber(element)
        if (!fiber) continue
        const frame = await measureFiber(findCurrentFiber(fiber), ui)
        if (frame && frame.width > 0 && frame.height > 0) found.push(frame)
    }

    if (id === request) setFrames(found)
}

export function hideHighlight() {
    request++
    if (frames.length) setFrames([])
}

function HighlightLayer() {
    const shown = useSyncExternalStore(subscribe, () => frames)

    return (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {shown.map((frame, index) => (
                <View
                    // biome-ignore lint/suspicious/noArrayIndexKey: Frames have nothing else that tells them apart
                    key={index}
                    style={[
                        styles.box,
                        {
                            left: frame.x,
                            top: frame.y,
                            width: frame.width,
                            height: frame.height,
                        },
                    ]}
                />
            ))}
        </View>
    )
}

const styles = StyleSheet.create({
    box: {
        position: 'absolute',
        borderWidth: 2,
        borderColor: BoxColors.border,
        backgroundColor: BoxColors.fill,
    },
})
