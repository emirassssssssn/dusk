/**
 * Keeping styles, from the bar at the top or from the page.
 *
 * Where rules show, keeping asks first with a countdown. In recovery mode they can't show, so the rules are kept with
 * styles off, and nothing that the user didn't see comes on by itself later.
 */

import { showToast } from '@duskcord/ui'
import { t } from './messages'
import { getStylesStatus } from './runtime'
import {
    keepStyles,
    keepStylesOff,
    revertStyles,
    startKeepCountdown,
} from './store'

/** Keeps the shown styles, as the countdown asked. */
export async function keep() {
    try {
        await keepStyles()
        showToast({ text: t.kept, kind: 'success' })
    } catch {
        showToast({ text: t.saveFailed, kind: 'danger' })
    }
}

export function undo() {
    revertStyles()
    showToast({ text: t.reverted })
}

/** Starts the countdown, or keeps the rules with styles off where they can't show. */
export async function askToKeep() {
    if (getStylesStatus().running) {
        startKeepCountdown(() => showToast({ text: t.reverted }))
        return
    }

    try {
        await keepStylesOff()
        showToast({ text: t.keptOff })
    } catch {
        showToast({ text: t.saveFailed, kind: 'danger' })
    }
}
