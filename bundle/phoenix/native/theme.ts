import {
    createContext,
    createElement,
    useContext,
    useSyncExternalStore,
} from 'react'
import { hostBridge } from '../host'
import type { ReactNode } from 'react'

/**
 * Which of its themes Discord shows. The app reads it from the colors of Phoenix's screens, and tells this side when
 * it changes.
 */

type Listener = () => void

/** Discord's own names for its themes. It shows them as Light, Ash, Dark and Onyx. */
export type ThemeBaseName = 'light' | 'dark' | 'darker' | 'midnight'

const BaseNames: readonly string[] = ['light', 'dark', 'darker', 'midnight']

let light: boolean | undefined
/** Null while the app couldn't tell more than light or dark. */
let base: ThemeBaseName | null | undefined
/** Counts the changes, of the theme and of its colors. */
let version = 0
let telling = false
const listeners = new Set<Listener>()
const baseListeners = new Set<Listener>()

function tell() {
    version++
    // A listener that changes colors asks for this again. Everything hears of the change that is on its way, and
    // reads the colors when it is drawn, which is after all of this.
    if (telling) return

    telling = true
    try {
        for (const listener of [...listeners]) listener()
    } finally {
        telling = false
    }
}

/** Discord shows another theme. Duskcord's themes make their colors for it first, then everything is drawn again. */
function tellBase() {
    const before = version
    for (const listener of [...baseListeners]) listener()
    // Colors that changed for the new theme already told everything
    if (version === before) tell()
}

function askBase(): ThemeBaseName | null {
    try {
        const answer = JSON.parse(
            hostBridge(
                JSON.stringify({
                    duskcord: { method: 'duskcord.phoenix.base', args: [] },
                }),
            ),
        )
        return BaseNames.includes(answer.result) ? answer.result : null
    } catch {
        return null
    }
}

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

/** The theme of Discord that Phoenix shows. Dark until the app can tell which of the dark ones it is. */
export function themeBase(): ThemeBaseName {
    if (base === undefined) base = askBase()
    return base ?? ((light ??= ask()) ? 'light' : 'darker')
}

let told: (() => string) | undefined

/** Sets what Discord's code says about the theme that shows, which is the `ThemeStore`. */
export function setShownTheme(get: () => string) {
    told = get
}

/**
 * The theme of Discord whose colors everything takes that Duskcord draws. That is the one that Phoenix shows, unless
 * a plugin with themes of its own made Discord's code say another. Phoenix's own screens then get its look too.
 */
export function shownTheme(): ThemeBaseName {
    try {
        const name = told?.()
        if (name !== undefined && BaseNames.includes(name))
            return name as ThemeBaseName
    } catch {
        // The code of a plugin answers here
    }
    return themeBase()
}

export const isLightTheme = () => shownTheme() === 'light'

export function setLightTheme(value: boolean) {
    if (light === value) return

    light = value
    // The app tells the theme itself once it knows it
    if (base && (base === 'light') !== value) base = null
    tellBase()
}

export function setThemeBase(value: string) {
    if (!BaseNames.includes(value) || base === value) return

    base = value as ThemeBaseName
    light = value === 'light'
    tellBase()
}

/** The colors changed, as a theme of Duskcord came or left. Everything that shows colors is drawn again. */
export function repaintTheme() {
    tell()
}

export const themeVersion = () => version

/** Hears of every change, of the theme of Discord and of the colors of a theme of Duskcord. */
export function onThemeChange(listener: Listener): () => void {
    listeners.add(listener)
    return () => void listeners.delete(listener)
}

/**
 * Hears when Discord shows another theme, before anything is drawn again. Not of a change of colors, so the
 * listener can change colors itself.
 */
export function onThemeBaseChange(listener: Listener): () => void {
    baseListeners.add(listener)
    return () => void baseListeners.delete(listener)
}

const ThemeContext = createContext(0)

/**
 * Whether the light theme shows. A component that picks colors calls this, and is drawn again when the theme or
 * its colors change, also when the components around it are not.
 */
export function useLightTheme(): boolean {
    useContext(ThemeContext)
    return isLightTheme()
}

/** Goes around everything that Duskcord draws in one place. */
export function ThemeRoot(props: { children?: ReactNode }) {
    const value = useSyncExternalStore(onThemeChange, themeVersion)
    return createElement(ThemeContext.Provider, { value }, props.children)
}
