/**
 * The style engine: rules like CSS that change how parts of the app and messages look.
 *
 * Part of the app and not a plugin. Starts before the first screen, so kept styles show from the start. Off in
 * recovery mode, where the page still opens to fix the rules.
 */

import { isDefaultsOnlyBoot } from '@duskcord/plugins/_'
import {
    AppLayers,
    AppWithNotices,
    addRootLayer,
    canShowRootLayers,
    removeRootLayer,
} from '@duskcord/ui/_'
import { setStyleScope } from './fibers'
import { KeepBar } from './KeepBar'
import { startStyleEngine } from './runtime'
import { hasUnkeptStyles, loadStyles, revertStyles, stylesStore } from './store'

const BarLayerId = 'duskcord-styles'

loadStyles()

// Duskcord's own parts above the app keep their look, so the bar that undoes styles always shows
setStyleScope(AppLayers, 'exclude')
// Parts of React Native around the root of the app stay as they are
if (canShowRootLayers()) setStyleScope(AppWithNotices, 'app')

if (!isDefaultsOnlyBoot) startStyleEngine()

let isBarShown = false

/** Shows the bar while styles show that the file lacks. A bar that breaks takes the styles back. */
function updateBar() {
    const show = hasUnkeptStyles()
    if (show === isBarShown) return

    isBarShown = show
    if (!show) {
        removeRootLayer(BarLayerId)
        return
    }
    addRootLayer(BarLayerId, KeepBar, () => {
        isBarShown = false
        revertStyles()
    })
}

stylesStore.subscribe(updateBar)
