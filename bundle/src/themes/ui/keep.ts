/**
 * Keeping a theme, from the card at the bottom or from the Themes page.
 */

import { showToast } from '@duskcord/ui'
import { keepTheme, onThemeReverted, revertTheme } from '../store'
import { t } from './messages'

/** Keeps the theme that shows, as the countdown asked. */
export async function keep() {
    try {
        await keepTheme()
        showToast({ text: t.kept, kind: 'success' })
    } catch {
        showToast({ text: t.saveFailed, kind: 'danger' })
    }
}

export async function undo() {
    try {
        await revertTheme()
    } finally {
        showToast({ text: t.reverted })
    }
}

/** Says so when the countdown ran out and the theme from before came back. */
export const watchReverts = () =>
    onThemeReverted(() => showToast({ text: t.reverted }))
