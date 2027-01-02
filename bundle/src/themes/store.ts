import { callNativeMethod } from '@duskcord/modules/native'
import {
    existsSync,
    getConstants,
    readFileSync,
    writeFile,
} from '@duskcord/modules/native/fs'
import { createStore } from 'zustand/vanilla'
import { BuiltInThemes } from './builtin'
import { t } from './messages'
import { isSameTheme, parseTheme, ThemeError } from './parse'
import { changedValuesOf, isSameValues, resolveTheme } from './settings'
import { DiscordThemes } from './types'
import type { ThemeEngine } from './engine'
import type {
    DiscordTheme,
    Theme,
    ThemeSettingValue,
    ThemeSettingValues,
} from './types'

/**
 * The chosen theme, the added ones, the values of their settings, and saving.
 *
 * A theme that somebody else made shows at once, but goes to the file only once the user keeps it. Keeping is a
 * question with a countdown, and the theme from before comes back unless the user says yes in time. So a theme
 * that hides the text can't stay by mistake, and the file always holds a look that the user saw and kept.
 * Discord's own colors and the themes that come with Duskcord can't hide anything, so they are kept at once.
 */

/** Where a theme that the user added came from. Its updates come from its repository. */
export type ThemeSource =
    | { kind: 'repository'; url: string }
    | { kind: 'clipboard' | 'file' | 'chat' }

/** Values of each theme's settings that differ from its defaults, by the ID of the theme. */
export type SavedValues = Readonly<Record<string, ThemeSettingValues>>

export interface KeptThemes {
    /** The theme that the file holds, `null` for Discord's own */
    theme: Theme | null
    values: SavedValues
}

export interface ThemesState {
    /** The theme the user chose, or `null` for Discord's own. Not shown in recovery mode. */
    active: Theme | null
    /** Themes the user added. */
    installed: Theme[]
    /** Where each added theme came from, by its ID. */
    sources: Readonly<Record<string, ThemeSource>>
    /** Values of the settings as they show. */
    values: SavedValues
    /** What the file holds. The shown theme differs from it until the user keeps it. */
    kept: KeptThemes
    /** When the shown theme goes back to the kept one, `null` without a countdown. */
    revertAt: number | null
    /** Grows whenever the colors change. 0 until a theme was shown. */
    revision: number
}

interface SavedThemes {
    format: 1
    active: string | null
    installed: Theme[]
    sources?: Record<string, ThemeSource>
    settings?: Record<string, ThemeSettingValues>
}

/** Seconds that the user has to keep a new look, before the one from before comes back. */
export const KeepSeconds = 15

export const themesStore = createStore<ThemesState>(() => ({
    active: null,
    installed: [],
    sources: {},
    values: {},
    kept: { theme: null, values: {} },
    revertAt: null,
    revision: 0,
}))

let engine: ThemeEngine | undefined

/**
 * A theme of Discord that the app shows whatever Duskcord's theme starts from, as in Discord's Phoenix client. There
 * the look of a theme is given to the colors of the theme of Discord that shows, and follows it when it changes.
 */
export interface FixedTheme {
    get(): DiscordTheme
    subscribe(listener: () => void): () => void
    /** The theme of Discord that Discord's code shows. A plugin with themes of its own can make it another one. */
    getShown(): DiscordTheme
    /**
     * Hears when anything sends colors to the parts of the app that aren't JavaScript. A plugin with themes of its
     * own does that after it changed Discord's colors, and the app then needs them for its own screens.
     */
    onColorsSent(listener: () => void): () => void
}

let fixed: FixedTheme | undefined
/** Off in recovery mode, where Discord keeps its own colors. */
let showing = false

/** Has to be synchronous, as Discord reads its colors right after this. */
export function loadThemes() {
    try {
        const path = getPath()
        if (!existsSync(path)) return

        const saved: Partial<SavedThemes> = JSON.parse(readFileSync(path))

        const installed: Theme[] = []
        for (const theme of Array.isArray(saved.installed)
            ? saved.installed
            : [])
            try {
                const parsed = parseTheme(theme)
                if (
                    !isBuiltInId(parsed.id) &&
                    !installed.some(({ id }) => id === parsed.id)
                )
                    installed.push(parsed)
            } catch (e) {
                console.error('Ignored a broken theme', e)
            }

        const active = findTheme(saved.active, installed) ?? null
        const values = readValues(saved.settings, installed)

        themesStore.setState({
            installed,
            sources: readSources(saved.sources, installed),
            active,
            values,
            kept: { theme: active, values },
        })
    } catch (e) {
        console.error('Failed to load the themes', e)
    }
}

/**
 * @param show Whether to show the chosen theme from now on.
 * @param fixedTheme Given by an app that doesn't let Duskcord choose the theme of Discord.
 */
export function startThemes(
    newEngine: ThemeEngine,
    show: boolean,
    fixedTheme?: FixedTheme,
) {
    engine = newEngine
    showing = show
    fixed = fixedTheme
    if (themesStore.getState().active) showActive()
    if (!fixed) return

    fixed.subscribe(() => {
        try {
            showActive()
        } catch (e) {
            console.error(
                'Failed to show the theme for a new theme of Discord',
                e,
            )
        }
    })
    fixed.onColorsSent(() => void sendPhoenixColors(true))
    // The app paints its own screens with these, so they can't wait for the start of Duskcord to end. A plugin with
    // themes of its own changes Discord's colors right after this, so they wait for that. Until then the app shows
    // the ones it kept.
    Promise.resolve()
        .then(sendNativeColors)
        .catch(e => console.error('Failed to send the colors to the app', e))
}

/** The colors that the app has for the screens of Phoenix, and whether it keeps them. */
let phoenixColors: string | undefined

/**
 * Discord's Phoenix client draws without JavaScript, so the app replaces its colors there. Without a theme it still
 * needs Discord's own colors, which tell it the theme of Discord that shows.
 *
 * @param isByOthers Whether something else than Duskcord's themes changed the colors. What Duskcord itself draws
 * there then has to be drawn again.
 */
async function sendPhoenixColors(isByOthers = false) {
    if (!engine) return

    const state = themesStore.getState()
    const { active, values } = state
    const theme = active && resolveTheme(active, values[active.id])
    const isKept = !hasUnkeptTheme(state)

    try {
        const colors = JSON.stringify(
            engine.getPhoenixColors(
                showing ? theme : null,
                showing ? fixed?.getShown() : undefined,
            ),
        )
        const sent = `${isKept} ${colors}`
        if (sent === phoenixColors) return

        phoenixColors = sent
        if (isByOthers)
            themesStore.setState(({ revision }) => ({ revision: revision + 1 }))
        await callNativeMethod('duskcord.themes.setPhoenixColors', [
            colors,
            isKept,
        ])
    } catch (e) {
        phoenixColors = undefined
        console.error('Failed to send the colors for Phoenix', e)
    }
}

export const areThemesShown = () => showing

/** The theme that is shown, which is none in recovery mode. */
export const getShownTheme = () =>
    showing ? themesStore.getState().active : null

/** The theme of Discord that the shown theme starts from. None where the app keeps its own, see {@link FixedTheme}. */
export function getShownBase(): DiscordTheme | undefined {
    const theme = getShownTheme()
    return theme && !fixed ? DiscordThemes[theme.base] : undefined
}

/** Whether the theme is one that comes with Duskcord, as it is. Those can't hide anything. */
export const isBuiltInTheme = (theme: Theme | null) =>
    theme !== null &&
    BuiltInThemes.some(
        builtIn => builtIn.id === theme.id && isSameTheme(builtIn, theme),
    )

const isBuiltInId = (id: string) => BuiltInThemes.some(theme => theme.id === id)

/**
 * Colors a theme would have, or none if Discord changed too much.
 *
 * @param values Values of its settings. Without them, those that show for a theme with the same ID.
 */
export function previewTheme(
    theme: Theme,
    names: readonly string[],
    values?: Readonly<Record<string, unknown>>,
) {
    if (!engine) return []

    const given = values ?? themesStore.getState().values[theme.id]
    return engine.preview(resolveTheme(theme, given), names)
}

/** Whether the shown theme or its settings differ from the file. */
export function hasUnkeptTheme(state: ThemesState = themesStore.getState()) {
    const { active, kept } = state
    if (!isSameTheme(active, kept.theme)) return true
    if (!active?.settings?.length) return false

    return !isSameValues(
        active,
        state.values[active.id],
        kept.values[active.id],
    )
}

/** What waits for an answer: another theme, another version of the kept one, or other values of its settings. */
export type UnkeptChange = 'theme' | 'version' | 'settings'

export function getUnkeptChange(
    state: ThemesState = themesStore.getState(),
): UnkeptChange | null {
    const { active, kept } = state
    if (active?.id !== kept.theme?.id) return 'theme'
    if (!isSameTheme(active, kept.theme)) return 'version'
    return hasUnkeptTheme(state) ? 'settings' : null
}

/** Switches to a theme, or to Discord's own with `null`. A theme that can hide something has to be kept. */
export async function chooseTheme(theme: Theme | null) {
    const before = themesStore.getState()
    if (!showing && theme !== null && !isBuiltInTheme(theme))
        throw new ThemeError(t.tryAfterNormalStart)

    // A change that still waits for its answer gives way to the new choice
    stopCountdown()
    themesStore.setState({
        active: theme,
        values: before.kept.values,
        revertAt: null,
    })

    try {
        showActive()
    } catch (e) {
        themesStore.setState({ active: before.active, values: before.values })
        if (before.revertAt !== null) startCountdown()
        throw e
    }

    if (theme === null || isBuiltInTheme(theme) || !showing)
        await Promise.all([keep(), sendNativeColors()])
    else {
        startCountdown()
        await sendNativeColors()
    }
}

/**
 * Changes values of the settings of the theme that is on. They show at once, and have to be kept.
 *
 * @throws For a theme that is not on, and in recovery mode, where the theme doesn't show
 */
export async function setThemeValues(
    theme: Theme,
    changes: Readonly<Record<string, ThemeSettingValue | undefined>>,
) {
    const before = themesStore.getState()
    if (before.active?.id !== theme.id) throw new ThemeError(t.notActive)
    if (!showing) throw new ThemeError(t.tryAfterNormalStart)

    const current = before.values[theme.id]
    const next: Record<string, unknown> = { ...current }
    for (const [id, value] of Object.entries(changes))
        if (value === undefined) delete next[id]
        else next[id] = value

    const values = withValues(
        before.values,
        theme,
        changedValuesOf(theme, next),
    )
    themesStore.setState({ values })

    // Only a change of a color asks Discord to make its styles again, which takes a moment, and only such a change
    // goes to the parts of the app that aren't JavaScript. A slider changes a value many times a second.
    const resolve = (given: Readonly<Record<string, unknown>> | undefined) =>
        JSON.stringify(resolveTheme(theme, given))
    const hasNewColors = resolve(current) !== resolve(values[theme.id])
    try {
        if (hasNewColors) showActive()
    } catch (e) {
        themesStore.setState({ values: before.values })
        throw e
    }

    // Back to the kept values, nothing waits for an answer any more
    startCountdown()

    if (hasNewColors) await sendNativeColors()
}

/** Puts every setting of the theme that is on back to its default, to be kept like any change. */
export const resetThemeValues = (theme: Theme) =>
    setThemeValues(
        theme,
        Object.fromEntries(
            (theme.settings ?? []).map(setting => [setting.id, undefined]),
        ),
    )

/** Keeps the shown theme and its settings, in the file. */
export async function keepTheme() {
    // The loader only showed colors that waited for an answer, and keeps them now
    const wasUnkept = hasUnkeptTheme()
    await Promise.all([keep(), wasUnkept && sendNativeColors()])
}

function keep() {
    stopCountdown()
    const { active, values } = themesStore.getState()
    themesStore.setState({ kept: { theme: active, values }, revertAt: null })
    return save()
}

/** Shows the kept theme again, with its kept settings. An update that wasn't kept goes too. */
export async function revertTheme() {
    stopCountdown()
    const { kept, installed } = themesStore.getState()
    themesStore.setState({
        active: kept.theme,
        values: kept.values,
        installed: withKept(installed, kept.theme),
        revertAt: null,
    })

    try {
        showActive()
    } catch (e) {
        console.error('Failed to show the theme from before', e)
    }

    await sendNativeColors()
}

/**
 * Adds a theme, or updates it if there is one with the same ID. A new version of the theme that is on shows at
 * once, and has to be kept.
 */
export async function installTheme(theme: Theme, source: ThemeSource) {
    if (isBuiltInId(theme.id)) throw new ThemeError(t.builtInId(theme.id))

    const before = themesStore.getState()
    // Recovery mode can't show it, and nobody can keep what didn't show
    if (
        !showing &&
        before.active?.id === theme.id &&
        !isSameTheme(before.active, theme)
    )
        throw new ThemeError(t.updateAfterNormalStart)
    // The kept theme comes back unless the user keeps the one that shows, which would undo the change
    if (
        before.kept.theme?.id === theme.id &&
        before.active?.id !== theme.id &&
        !isSameTheme(before.kept.theme, theme)
    )
        throw new ThemeError(t.keepFirst)
    const exists = before.installed.some(({ id }) => id === theme.id)

    themesStore.setState({
        installed: exists
            ? before.installed.map(other =>
                  other.id === theme.id ? theme : other,
              )
            : [...before.installed, theme],
        sources: { ...before.sources, [theme.id]: source },
        // Values that the new version can't hold go
        values: withValues(
            before.values,
            theme,
            changedValuesOf(theme, before.values[theme.id] ?? {}),
        ),
    })

    if (before.active?.id !== theme.id) {
        await save()
        return
    }

    themesStore.setState({ active: theme })
    try {
        showActive()
    } catch (e) {
        themesStore.setState({
            active: before.active,
            installed: before.installed,
            sources: before.sources,
            values: before.values,
        })
        throw e
    }

    if (hasUnkeptTheme()) startCountdown()
    await Promise.all([save(), sendNativeColors()])
}

export async function removeTheme(id: string) {
    const before = themesStore.getState()
    if (before.active?.id === id) await chooseTheme(null)
    // The look that shows is the one to keep, as the one in the file goes away
    else if (before.kept.theme?.id === id) await keepTheme()

    const state = themesStore.getState()
    themesStore.setState({
        installed: state.installed.filter(theme => theme.id !== id),
        sources: without(state.sources, id),
        values: without(state.values, id),
        kept: { ...state.kept, values: without(state.kept.values, id) },
    })

    await save()
}

/** Where a theme that the user added came from. */
export const sourceOf = (id: string) => themesStore.getState().sources[id]

const revertListeners = new Set<() => void>()

/** Runs the listener when the countdown ran out and the theme from before came back. */
export function onThemeReverted(listener: () => void) {
    revertListeners.add(listener)
    return () => {
        revertListeners.delete(listener)
    }
}

let revertTimer: ReturnType<typeof setTimeout> | undefined

function stopCountdown() {
    if (revertTimer !== undefined) clearTimeout(revertTimer)
    revertTimer = undefined
}

/** Asks again, from the start, for the look that shows now. */
function startCountdown() {
    stopCountdown()
    if (!hasUnkeptTheme()) {
        themesStore.setState({ revertAt: null })
        return
    }

    revertTimer = setTimeout(() => {
        revertTimer = undefined
        revertTheme()
            .catch(e => console.error('Failed to go back to the theme', e))
            .finally(() => {
                for (const listener of revertListeners)
                    try {
                        listener()
                    } catch {}
            })
    }, KeepSeconds * 1000)
    themesStore.setState({ revertAt: Date.now() + KeepSeconds * 1000 })
}

/**
 * Gives the colors to the parts of the app that aren't JavaScript, such as the chat.
 *
 * They keep kept colors for the next start, and only show those that wait for an answer, so the app starts with the
 * kept ones if it closes before the answer. The values can change with an update of Discord, so this also has to
 * run once per start.
 */
export async function sendNativeColors() {
    if (!engine) return

    const state = themesStore.getState()
    const { active, values } = state
    const theme = active && resolveTheme(active, values[active.id])
    const isKept = !hasUnkeptTheme(state)

    const phoenix = sendPhoenixColors()
    await callNativeMethod('duskcord.themes.setColors', [
        active && theme
            ? JSON.stringify({
                  plugin: 'duskcord',
                  group: 'themes',
                  theme: active.id,
                  values: engine.getNativeColors(theme),
              })
            : null,
        isKept,
    ])
    await phoenix
}

function showActive() {
    if (!engine || !showing) return

    const { active, values } = themesStore.getState()
    engine.apply(
        active && resolveTheme(active, values[active.id]),
        fixed?.get(),
    )
    themesStore.setState(({ revision }) => ({ revision: revision + 1 }))
}

function findTheme(id: string | null | undefined, installed: Theme[]) {
    return [...BuiltInThemes, ...installed].find(theme => theme.id === id)
}

/** The text of a theme, to compare two of them. Kept, as a theme with styles is long. */
/** The added themes with the kept version of the kept theme, such as when an update of it wasn't kept. */
function withKept(installed: Theme[], kept: Theme | null): Theme[] {
    if (!kept || isBuiltInId(kept.id)) return installed

    return installed.some(({ id }) => id === kept.id)
        ? installed.map(theme => (theme.id === kept.id ? kept : theme))
        : [...installed, kept]
}

function withValues(
    values: SavedValues,
    theme: Theme,
    changed: ThemeSettingValues,
): SavedValues {
    if (Object.keys(changed).length) return { ...values, [theme.id]: changed }
    return without(values, theme.id)
}

function without<V>(record: Readonly<Record<string, V>>, key: string) {
    if (!Object.hasOwn(record, key)) return record
    const { [key]: _, ...rest } = record
    return rest
}

function readSources(
    value: unknown,
    installed: readonly Theme[],
): Record<string, ThemeSource> {
    const sources: Record<string, ThemeSource> = {}
    if (typeof value !== 'object' || value === null) return sources

    for (const { id } of installed) {
        const source = (value as Record<string, unknown>)[id]
        if (typeof source !== 'object' || source === null) continue

        const { kind, url } = source as { kind?: unknown; url?: unknown }
        if (
            kind === 'repository' &&
            typeof url === 'string' &&
            /^https?:\/\//.test(url)
        )
            sources[id] = { kind, url }
        else if (kind === 'clipboard' || kind === 'file' || kind === 'chat')
            sources[id] = { kind }
    }

    return sources
}

function readValues(value: unknown, installed: readonly Theme[]): SavedValues {
    const values: Record<string, ThemeSettingValues> = {}
    if (typeof value !== 'object' || value === null) return values

    for (const theme of [...BuiltInThemes, ...installed]) {
        const saved = (value as Record<string, unknown>)[theme.id]
        if (!theme.settings?.length || typeof saved !== 'object' || !saved)
            continue

        const changed = changedValuesOf(theme, saved as Record<string, unknown>)
        if (Object.keys(changed).length) values[theme.id] = changed
    }

    return values
}

const getPath = () => `${getConstants().files}/duskcord/themes.json`

let saving: Promise<unknown> = Promise.resolve()

/** One after the other, so the last change is what stays. Only what was kept goes to the file. */
function save() {
    const write = async () => {
        const { installed, sources, kept } = themesStore.getState()
        const themes = withKept(installed, kept.theme)
        const ids = new Set(themes.map(theme => theme.id))
        const saved: SavedThemes = {
            format: 1,
            active: kept.theme?.id ?? null,
            installed: themes,
        }
        const keptSources = Object.fromEntries(
            Object.entries(sources).filter(([id]) => ids.has(id)),
        )
        if (Object.keys(keptSources).length) saved.sources = keptSources

        const keptValues = Object.fromEntries(
            Object.entries(kept.values).filter(
                ([id]) => ids.has(id) || isBuiltInId(id),
            ),
        )
        if (Object.keys(keptValues).length) saved.settings = keptValues

        await writeFile(getPath(), JSON.stringify(saved))
    }

    const result = saving.then(write)
    saving = result.catch(() => {})
    return result
}

declare module '@duskcord/modules/native' {
    interface NativeMethods {
        'duskcord.themes.setColors': [
            [selection: string | null, isKept: boolean],
            null,
        ]
        'duskcord.themes.setPhoenixColors': [
            [selection: string, isKept: boolean],
            null,
        ]
    }
}
