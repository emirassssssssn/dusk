import {
    createContext,
    createElement,
    useContext,
    useSyncExternalStore,
} from 'react'
import { hostBridge } from '../host'
import type { ReactNode } from 'react'

/**
 * Whether Discord shows its light theme. The app reads it from Phoenix, and tells this side when it changes.
 */

type Listener = () => void

let light: boolean | undefined
const listeners = new Set<Listener>()

function ask(): boolean {
    try {
        const answer = JSON.parse(
            hostBridge(
                JSON.stringify({
                    duskcord: { method: 'duskcord.phoenix.theme', args: [] },
                }),
            ),
        )
        return answer.result === 'light'
    } catch {
        return false
    }
}

export function isLightTheme(): boolean {
    return (light ??= ask())
}

export function setLightTheme(value: boolean) {
    if (light === value) return

    light = value
    for (const listener of [...listeners]) listener()
}

export function onThemeChange(listener: Listener): () => void {
    listeners.add(listener)
    return () => void listeners.delete(listener)
}

const ThemeContext = createContext(false)

/**
 * Whether the light theme shows. A component that picks colors calls this, and is drawn again when the theme
 * changes, also when the components around it are not.
 */
export function useLightTheme(): boolean {
    return useContext(ThemeContext)
}

/** Goes around everything that Duskcord draws in one place. */
export function ThemeRoot(props: { children?: ReactNode }) {
    const value = useSyncExternalStore(onThemeChange, isLightTheme)
    return createElement(ThemeContext.Provider, { value }, props.children)
}
