/**
 * Style sheets: the user's own, the one of the theme that shows, and those that plugins add.
 *
 * A change shows at once but goes to the file only when the user keeps it. Keeping starts a countdown, and the
 * styles go back unless the user says yes in time. So a sheet that hides the app goes away by itself, and the
 * file always holds styles the user saw and kept.
 */

import {
    existsSync,
    getConstants,
    readFileSync,
    writeFile,
} from '@duskcord/modules/native/fs'
import { createStore } from 'zustand/vanilla'
import { compileSheet } from './sheet/compile'
import { MaxRules } from './sheet/parse'
import type { CompiledRule, CompiledSheet } from './sheet/compile'

interface SavedStyles {
    format: 1
    enabled: boolean
    sheet: string
}

export interface StyleSettings {
    enabled: boolean
    sheet: string
}

/** A sheet that a plugin adds, or the one of a theme. */
export interface ExtraSheet {
    id: string
    /** Name to show, such as the plugin's */
    name: string
    compiled: CompiledSheet
}

export interface StylesState extends StyleSettings {
    /** What the file holds */
    kept: StyleSettings
    /** The user's sheet, compiled */
    compiled: CompiledSheet
    extra: ExtraSheet[]
    /** The styles of the theme that shows. The theme asks itself before they stay, see `themes/store.ts`. */
    theme: ExtraSheet | null
    /** When the shown styles go back to the kept ones, `null` without a countdown */
    revertAt: number | null
}

/** Seconds that the user has to keep new styles, before they go back. */
export const KeepSeconds = 15

export const stylesStore = createStore<StylesState>(() => ({
    enabled: true,
    sheet: '',
    kept: { enabled: true, sheet: '' },
    compiled: compileSheet(''),
    extra: [],
    theme: null,
    revertAt: null,
}))

const getPath = () => `${getConstants().files}/duskcord/styles.json`

/** Reads the kept styles. Synchronous, so they apply before the first screen. */
export function loadStyles() {
    try {
        const path = getPath()
        if (!existsSync(path)) return

        const saved: Partial<SavedStyles> = JSON.parse(readFileSync(path))
        const settings: StyleSettings = {
            enabled: saved.enabled !== false,
            sheet: typeof saved.sheet === 'string' ? saved.sheet : '',
        }
        stylesStore.setState({
            ...settings,
            kept: settings,
            compiled: compileSheet(settings.sheet),
        })
    } catch (e) {
        console.error('Failed to load the styles', e)
    }
}

let saving: Promise<unknown> = Promise.resolve()

/** One after the other, so the last change is what stays. */
function save(settings: StyleSettings) {
    const write = () => {
        const saved: SavedStyles = { format: 1, ...settings }
        return writeFile(getPath(), JSON.stringify(saved))
    }

    const result = saving.then(write)
    saving = result.catch(() => {})
    return result
}

let revertTimer: ReturnType<typeof setTimeout> | undefined

function stopCountdown() {
    if (revertTimer !== undefined) clearTimeout(revertTimer)
    revertTimer = undefined
}

/** Shows styles now, without keeping them. Stops a countdown, as the styles it asked about are gone. */
export function setStyles(next: Partial<StyleSettings>) {
    stopCountdown()
    const state = stylesStore.getState()
    const sheet = next.sheet ?? state.sheet
    stylesStore.setState({
        enabled: next.enabled ?? state.enabled,
        sheet,
        compiled: sheet === state.sheet ? state.compiled : compileSheet(sheet),
        revertAt: null,
    })
}

/** Whether the shown styles differ from those in the file. */
export function hasUnkeptStyles(state: StylesState = stylesStore.getState()) {
    return (
        state.enabled !== state.kept.enabled || state.sheet !== state.kept.sheet
    )
}

/**
 * Starts the countdown, after which the shown styles go back unless {@link keepStyles} runs first.
 *
 * @param onRevert Runs after the styles went back by themselves.
 */
export function startKeepCountdown(onRevert?: () => void) {
    if (!hasUnkeptStyles()) return
    stopCountdown()
    revertTimer = setTimeout(() => {
        revertStyles()
        onRevert?.()
    }, KeepSeconds * 1000)
    stylesStore.setState({ revertAt: Date.now() + KeepSeconds * 1000 })
}

/** Keeps the shown styles, in the file. */
export function keepStyles() {
    stopCountdown()
    const { enabled, sheet } = stylesStore.getState()
    const kept = { enabled, sheet }
    stylesStore.setState({ kept, revertAt: null })
    return save(kept)
}

/** Shows the kept styles again. */
export function revertStyles() {
    setStyles(stylesStore.getState().kept)
}

/**
 * Turns styles on or off. Off is kept at once, as it can't hide anything. On only shows them, and they are kept like
 * any other change, so styles that the user didn't see never come on by themselves.
 */
export function setStylesEnabled(enabled: boolean): Promise<unknown> {
    if (enabled) {
        if (!stylesStore.getState().enabled) setStyles({ enabled })
        return Promise.resolve()
    }

    setStyles({ enabled })
    const kept = { ...stylesStore.getState().kept, enabled }
    stylesStore.setState({ kept })
    return save(kept)
}

/** Keeps the shown rules with styles off, for when they can't show, such as in recovery mode. */
export function keepStylesOff() {
    stopCountdown()
    const kept = { enabled: false, sheet: stylesStore.getState().sheet }
    stylesStore.setState({ ...kept, kept, revertAt: null })
    return save(kept)
}

/**
 * Adds a sheet of a plugin, or replaces the one with the same ID.
 *
 * @returns The sheet, and a function that removes it, but not a sheet that replaced it later.
 */
export function addStyleSheet(id: string, name: string, text: string) {
    const sheet: ExtraSheet = { id, name, compiled: compileSheet(text) }
    stylesStore.setState(state => ({
        extra: [...state.extra.filter(other => other.id !== id), sheet],
    }))
    return {
        sheet,
        remove: () => removeSheets(other => other === sheet),
    }
}

export function removeStyleSheet(id: string) {
    removeSheets(sheet => sheet.id === id)
}

/** Removes the sheets with these IDs, such as all of one plugin's. */
export function removeStyleSheets(ids: ReadonlySet<string>) {
    removeSheets(sheet => ids.has(sheet.id))
}

function removeSheets(isRemoved: (sheet: ExtraSheet) => boolean) {
    stylesStore.setState(state => {
        const extra = state.extra.filter(sheet => !isRemoved(sheet))
        return extra.length === state.extra.length ? state : { extra }
    })
}

/** Shows the styles of a theme in the place of those of the last one, or none with `null`. */
export function setThemeSheet(sheet: ExtraSheet | null) {
    stylesStore.setState(state =>
        state.theme === sheet ? state : { theme: sheet },
    )
}

/**
 * Returns the rules that apply: the plugins' sheets first, then the theme's, then the user's. So the theme wins a
 * tie with a plugin, and the user's win a tie with both, as on BetterDiscord. Each rule's place counts across all
 * of them.
 *
 * Up to {@link MaxRules} apply. The user's come first in that count, then the theme's, so plugins can't push
 * either out.
 */
export function getActiveRules(
    state: StylesState = stylesStore.getState(),
): CompiledRule[] {
    if (!state.enabled) return []

    const own = state.compiled.rules.slice(0, MaxRules)
    let room = MaxRules - own.length
    const theme = (state.theme?.compiled.rules ?? []).slice(0, room)
    room -= theme.length

    const rules: CompiledRule[] = []
    for (const sheet of state.extra) {
        const taken = sheet.compiled.rules.slice(0, room)
        room -= taken.length
        for (const rule of taken) rules.push({ ...rule, order: rules.length })
    }
    for (const rule of theme) rules.push({ ...rule, order: rules.length })
    for (const rule of own) rules.push({ ...rule, order: rules.length })
    return rules
}

/** Rules of the theme and of plugins that {@link getActiveRules} leaves out. */
export function countLeftOutRules(
    state: StylesState = stylesStore.getState(),
): number {
    if (!state.enabled) return 0

    const room = Math.max(0, MaxRules - state.compiled.rules.length)
    const total = state.extra.reduce(
        (sum, sheet) => sum + sheet.compiled.rules.length,
        state.theme?.compiled.rules.length ?? 0,
    )
    return Math.max(0, total - room)
}
