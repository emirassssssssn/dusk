import ErrorBoundary from '@duskcord/components/ErrorBoundary'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { StyleSheet, View } from 'react-native'
import { breakNoticeHost } from '../notices'
import { NoticeHost } from '../notices/Host'
import { getRootLayers, removeRootLayer, subscribeRootLayers } from './store'

export {
    addRootLayer,
    canShowRootLayers,
    getRootLayerIds,
    removeRootLayer,
    setRootLayersInstalled,
} from './store'

/**
 * Duskcord's parts after the app in its root: notices, then layers.
 *
 * The element inspector looks for this part to tell the app from what Duskcord draws over it.
 */
export function AppLayers() {
    return (
        <View
            pointerEvents="box-none"
            style={[StyleSheet.absoluteFill, styles.above]}
        >
            <ErrorBoundary fallback={null} onError={breakNoticeHost}>
                <NoticeHost />
            </ErrorBoundary>
            <LayerList />
        </View>
    )
}

const styles = StyleSheet.create({
    // React Native draws parts of the app by these even deep inside it. Style rules stay far below them.
    above: {
        zIndex: 1_000_000,
        elevation: 100_000,
    },
})

/** Root that already draws layers. A second root of the app, such as a share window, stays empty. */
let activeRoot: object | undefined

function LayerList() {
    const [self] = useState(() => ({}))
    const [isActive, setActive] = useState(false)
    const list = useSyncExternalStore(subscribeRootLayers, getRootLayers)

    useEffect(() => {
        if (activeRoot) return

        activeRoot = self
        setActive(true)

        return () => {
            activeRoot = undefined
        }
    }, [self])

    if (!isActive) return null

    return list.map(({ id, Component, onError }) => (
        <ErrorBoundary
            key={id}
            fallback={null}
            onError={error => {
                removeRootLayer(id)
                nativeLoggingHook(`Duskcord layer ${id} broke: ${error}`, 3)
                onError?.(error)
            }}
        >
            <Component />
        </ErrorBoundary>
    ))
}
