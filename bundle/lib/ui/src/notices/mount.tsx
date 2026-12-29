import { AppRegistry } from 'react-native'
import { AppLayers, setRootLayersInstalled } from '../layers'
import { expectNoticeHost } from '.'
import type { ReactNode } from 'react'

let isInstalled = false

/**
 * Puts Duskcord's parts that draw above every screen, notices and layers, next to the root of the app.
 *
 * Runs before `AppRegistry.runApplication` draws the first screen, as React Native reads the wrapper then.
 * Discord sets no wrapper of its own.
 */
export function installNoticeHost() {
    if (isInstalled) return
    isInstalled = true

    if (typeof AppRegistry?.setWrapperComponentProvider !== 'function') return

    AppRegistry.setWrapperComponentProvider(() => AppWithNotices)
    expectNoticeHost()
    setRootLayersInstalled()
}

/** Root of the app with Duskcord's parts next to it. The style engine keeps its rules inside it. */
export function AppWithNotices({ children }: { children?: ReactNode }) {
    return (
        <>
            {children}
            <AppLayers />
        </>
    )
}
