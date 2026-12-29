import { ThemeRoot } from '../native/theme'
import { createRoot } from '../render/reconciler'
import { OverlayOutlet } from './overlays'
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

    return (
        <view direction="column" width="fill" align="stretch">
            <view direction="column" width="fill" gap={24} align="stretch">
                <Screen />
            </view>
            <OverlayOutlet />
        </view>
    )
}

let root: Root | undefined

/** Draws the section. The app shows it whenever Phoenix's settings are open. */
export function showEntry() {
    root ??= createRoot('entry')
    root.render(
        <ThemeRoot>
            <Entry />
        </ThemeRoot>,
    )
}
