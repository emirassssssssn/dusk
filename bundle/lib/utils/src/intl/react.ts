import {
    getChosenLanguage,
    getLanguage,
    onChosenLanguageChange,
    onLanguageChange,
} from '@duskcord/utils/intl'
import { createElement, Fragment, useSyncExternalStore } from 'react'
import type { Language } from '@duskcord/utils/intl'
import type { ReactNode } from 'react'

/** Returns the language, and renders the component again when it changes. */
export function useLanguage(): Language {
    return useSyncExternalStore(onLanguageChange, getLanguage)
}

/** Returns the language the user chose, and renders the component again when the choice changes. */
export function useChosenLanguage(): Language | null {
    return useSyncExternalStore(onChosenLanguageChange, getChosenLanguage)
}

/**
 * Puts elements into a text at its `{name}` marks.
 * For a sentence with a part that looks different, as the order of words differs between languages.
 *
 * A mark without a value stays as it is.
 *
 * @example
 * ```tsx
 * // 'Used by {name}.' in English, '{name} kullanıyor.' in Turkish
 * <Text>{fill(m.usedBy, { name: <Text variant="text-md/bold">{name}</Text> })}</Text>
 * ```
 */
export function fill(
    text: string,
    values: Record<string, ReactNode>,
): ReactNode[] {
    return text
        .split(/(\{\w+\})/)
        .filter(Boolean)
        .map((part, index) => {
            const name = /^\{(\w+)\}$/.exec(part)?.[1]

            return createElement(
                Fragment,
                // The parts of a text never move, so their place is their key
                { key: index },
                name !== undefined && Object.hasOwn(values, name)
                    ? values[name]
                    : part,
            )
        })
}
