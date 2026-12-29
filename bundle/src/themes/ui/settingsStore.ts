/**
 * The values of a theme's settings as a store of `@duskcord/settings`, so that its page draws them like the settings
 * of a plugin. Changes go through the themes store, which shows them at once and asks to keep them.
 */

import { useSyncExternalStore } from 'react'
import { valuesOf } from '../settings'
import { resetThemeValues, setThemeValues, themesStore } from '../store'
import type { SettingsListener, SettingsStore } from '@duskcord/settings'
import type { Theme, ThemeSettingValue } from '../types'

export type ThemeValues = Record<string, ThemeSettingValue>

/**
 * @param onError Hears why a change didn't happen, such as when the theme isn't on anymore.
 */
export function createThemeSettingsStore(
    theme: Theme,
    onError: (error: unknown) => void,
): SettingsStore<ThemeValues> {
    let saved: unknown = Symbol('none')
    let values: ThemeValues = {}

    /** The same object until a value changes, as React asks of a snapshot. */
    const getAll = () => {
        const current = themesStore.getState().values[theme.id]
        if (current !== saved) {
            saved = current
            values = valuesOf(theme, current)
        }
        return values
    }

    const change = (changes: Record<string, ThemeSettingValue | undefined>) => {
        setThemeValues(theme, changes).catch(onError)
    }

    const subscribe = (listener: SettingsListener<ThemeValues>) => {
        let before = getAll()
        return themesStore.subscribe(() => {
            const after = getAll()
            if (after === before) return

            const changed = Object.keys(after).filter(
                key => after[key] !== before[key],
            )
            before = after
            if (changed.length) listener(after, changed)
        })
    }

    return {
        isLoaded: true,
        fileDirectory: undefined,
        whenLoaded: () => Promise.resolve(),
        get: key => getAll()[key]!,
        getAll,
        set: (key, value) => change({ [key]: value }),
        setAll: changes => change(changes),
        reset(key) {
            if (key === undefined) resetThemeValues(theme).catch(onError)
            else change({ [key]: undefined })
        },
        subscribe,
        onChange: (key, listener) =>
            subscribe((all, changed) => {
                if (changed.includes(key)) listener(all[key]!, all)
            }),
        use: key => useSyncExternalStore(subscribe, () => getAll()[key]!),
        useAll: () => useSyncExternalStore(subscribe, getAll),
        flush() {},
    }
}
