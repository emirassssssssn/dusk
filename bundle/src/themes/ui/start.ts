/**
 * The card that keeps a theme, the themes of repositories, and what the user hears of both.
 *
 * Starts on its own, so a part that breaks here leaves the themes as they are. Without the card the countdown still
 * runs, and the theme from before comes back.
 */

import { isDefaultsOnlyBoot } from '@duskcord/plugins/_'
import { addRootLayer, removeRootLayer } from '@duskcord/ui/_'
import { onceConnected } from '~/connection'
import { loadThemeCatalog, watchThemeCatalog } from '../catalog'
import { revertTheme, themesStore } from '../store'
import { KeepCard } from './KeepCard'
import { watchReverts } from './keep'
import { notifyOfThemeUpdates } from './updates'

const CardLayerId = 'duskcord-themes'

/** After the plugins checked their repositories, so the themes come from the newest lists. */
const UpdatesDelayMs = 20_000

let isCardShown = false

/** Shows the card while a theme waits for its answer. A card that breaks takes the theme back. */
function updateCard() {
    const show = themesStore.getState().revertAt !== null
    if (show === isCardShown) return

    isCardShown = show
    if (!show) {
        removeRootLayer(CardLayerId)
        return
    }
    addRootLayer(CardLayerId, KeepCard, () => {
        isCardShown = false
        revertTheme().catch(e =>
            console.error('Failed to go back to the theme', e),
        )
    })
}

watchReverts()
updateCard()
themesStore.subscribe(updateCard)

watchThemeCatalog()

// Recovery mode shows no theme, and updates of the one that is on wait for a normal start
if (!isDefaultsOnlyBoot)
    onceConnected(() => {
        setTimeout(async () => {
            try {
                await loadThemeCatalog()
                await notifyOfThemeUpdates()
            } catch (e) {
                console.error('Failed to look for updates of themes', e)
            }
        }, UpdatesDelayMs)
    })
