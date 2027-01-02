import { showToast } from '@duskcord/ui'
import { openSettingsPage } from '~/navigation'
import { RouteNames, Setting } from '~/plugins/start/settings/constants'
import { t } from './messages'
import { isPhoenix } from './phoenix'
import { setStyles, stylesStore } from './store'
import { appendRule, suggestNameSelector, suggestSelector } from './suggest'
import type { Fiber } from '~/inspector/fiber'
import type { PhoenixViewName } from './phoenix'

/**
 * Rules that show what styles do, with colors that every theme has. In Phoenix a rule can also pick a part of the
 * screen by its name, so the example there hides a button that the chat box has.
 */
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
${
    isPhoenix()
        ? `
/* ${t.exampleGift} */
[accessibilityId="composer.gift"] {
    display: none;
}
`
        : ''
}`

/** Shows rules at the end of the user's sheet, without keeping them. */
export function addToSheet(text: string) {
    const rest = stylesStore.getState().sheet.trimEnd()
    setStyles({ sheet: `${rest ? `${rest}\n\n` : ''}${text.trim()}\n` })
}

/** The kinds of view in Phoenix that are text, which show a color better than a line around them. */
const TextKinds: readonly string[] = ['text', 'markup', 'input']

/**
 * Adds a rule for the views of Phoenix with a name. It makes them red at once, so the user finds them on the screen
 * and then writes what they want in its place.
 */
export function styleNamedViews({ name, kind }: PhoenixViewName) {
    setStyles({
        sheet: appendRule(
            stylesStore.getState().sheet,
            suggestNameSelector(name),
            TextKinds.includes(kind)
                ? 'color: #f23f43;'
                : 'border: 2 solid #f23f43;',
            t.partComment,
        ),
    })
    showToast({ text: t.partAdded })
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
