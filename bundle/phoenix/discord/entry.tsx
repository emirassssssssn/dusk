import { useReducer, useRef } from 'react'
import { ThemeRoot } from '../native/theme'
import { failureCount } from '../render/guard'
import { createRoot } from '../render/reconciler'
import { OverlayOutlet } from './overlays'
import { Boundary } from './pages'
import { OverviewScreen } from './settings'
import type { Root } from '../render/reconciler'

/**
 * Duskcord's section in Phoenix's settings: the rows that open its pages.
 *
 * The app puts these views into Phoenix's settings list, below the search field.
 */
function Entry() {
    // Read each time, as the bundle wraps this component to add the sections of Duskcord
    const Screen = OverviewScreen.default

    const [, draw] = useReducer((count: number) => count + 1, 0)
    const failed = useRef(0)
    /**
     * Phoenix tells the size each time its settings open. The section is drawn long before, when a plugin may still
     * wait for its data. So a row that failed gets another try here, as the other client draws it only now.
     */
    const onLayout = () => {
        if (failed.current === failureCount()) return
        failed.current = failureCount()
        draw()
    }

    return (
        <view
            direction="column"
            width="fill"
            align="stretch"
            onLayout={onLayout}
        >
            <view direction="column" width="fill" gap={24} align="stretch">
                <Boundary>
                    <Screen />
                </Boundary>
            </view>
            <OverlayOutlet />
        </view>
    )
}

let root: Root | undefined

/** Whether this surface is the one of the section. */
export const isEntry = (surface: number) => root?.surface.id === surface

/** Draws the section. The app shows it whenever Phoenix's settings are open. */
export function showEntry() {
    root ??= createRoot('entry')
    root.render(
        <ThemeRoot>
            <Entry />
        </ThemeRoot>,
    )
}
