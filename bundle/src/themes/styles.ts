/**
 * Shows the styles of the theme that shows, with the values of its settings, through the style engine.
 *
 * Starts at the start stage, before the engine does, so the styles of a kept theme show on the first screen. They
 * apply like the user's own rules, and only while styles are on, so **Turn styles off** also turns them off.
 */

import { compileSheet } from '../styles/sheet/compile'
import { setThemeSheet } from '../styles/store'
import { sheetContextOf } from './settings'
import { areThemesShown, themesStore } from './store'
import type { CompiledSheet } from '../styles/sheet/compile'
import type { Theme } from './types'

/** The styles of a theme, compiled with the values of its settings. */
export function compileThemeStyles(
    theme: Theme,
    values?: Readonly<Record<string, unknown>>,
): CompiledSheet {
    return compileSheet(theme.styles ?? '', sheetContextOf(theme, values))
}

/** Values change many times a second while a finger moves a slider. The styles follow once it rests. */
export const ValuesDelayMs = 150

/** Keeps the style engine in step with the theme. Returns a function that stops it. */
export function startThemeStyles() {
    // Nothing was shown yet, which differs from `null`
    let shown: Theme | null | undefined
    let shownValues: unknown
    let timer: ReturnType<typeof setTimeout> | undefined

    const show = (
        theme: Theme | null,
        themeValues: Readonly<Record<string, unknown>> | undefined,
    ) =>
        setThemeSheet(
            theme?.styles
                ? {
                      id: theme.id,
                      name: theme.name,
                      compiled: compileThemeStyles(theme, themeValues),
                  }
                : null,
        )

    const update = () => {
        const { active, values } = themesStore.getState()
        const theme = areThemesShown() ? active : null
        const themeValues = theme ? values[theme.id] : undefined
        if (theme === shown && themeValues === shownValues) return

        const isOnlyValues = theme === shown
        shown = theme
        shownValues = themeValues
        clearTimeout(timer)
        timer = undefined

        if (isOnlyValues && theme?.styles) {
            timer = setTimeout(() => {
                timer = undefined
                show(theme, themeValues)
            }, ValuesDelayMs)
            return
        }
        show(theme, themeValues)
    }

    update()
    const unsubscribe = themesStore.subscribe(update)
    return () => {
        unsubscribe()
        clearTimeout(timer)
    }
}
