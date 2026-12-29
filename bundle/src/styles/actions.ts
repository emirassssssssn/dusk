import { showToast } from '@duskcord/ui'
import { openSettingsPage } from '~/navigation'
import { RouteNames, Setting } from '~/plugins/start/settings/constants'
import { t } from './messages'
import { setStyles, stylesStore } from './store'
import { appendRule, suggestSelector } from './suggest'
import type { Fiber } from '~/inspector/fiber'

/** Rules that show what message rules do, with colors that every theme has. */
export const getExampleSheet = () => `/* ${t.exampleOwn} */
message:self {
    background: theme(BACKGROUND_MOD_SUBTLE);
}

/* ${t.exampleMentioned} */
message:mentioned {
    border-left-color: #f0b232;
}

/* ${t.exampleBots} */
message:bot {
    name-color: theme(TEXT_BRAND);
}
`

/** Shows rules at the end of the user's sheet, without keeping them. */
export function addToSheet(text: string) {
    const rest = stylesStore.getState().sheet.trimEnd()
    setStyles({ sheet: `${rest ? `${rest}\n\n` : ''}${text.trim()}\n` })
}

export function openStylesPage() {
    return openSettingsPage(RouteNames[Setting.DuskcordStyles])
}

/**
 * Adds an empty rule for a part that the inspector picked, and opens the page to fill it in.
 * Returns whether the part had a name for a rule.
 */
export function styleInspectedPart(
    path: readonly Fiber[],
    index: number,
): boolean {
    const selector = suggestSelector(path, index)
    if (!selector) {
        showToast({ text: t.noName, kind: 'danger' })
        return false
    }

    setStyles({ sheet: appendRule(stylesStore.getState().sheet, selector) })
    openStylesPage()
    return true
}
