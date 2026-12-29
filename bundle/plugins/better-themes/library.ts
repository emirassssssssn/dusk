import { readAuto } from './auto'
import { createWriter, getBackupName, readJson } from './files'
import { MaxCodeLength } from './language/syntax'
import type { AutoThemes } from './auto'

/** The themes that the user has, and which one is on. */

export interface SavedTheme {
    id: string
    code: string
    /** Sites that the user lets this theme load pictures from. */
    hosts: string[]
}

export interface Library {
    active: string | null
    /** Themes that lie over the active one, the last one on top. They only show while a theme is active. */
    layers?: string[]
    /** Chooses the active theme by the time of day. */
    auto?: AutoThemes
    themes: SavedTheme[]
    /** The theme of Discord when it was last open, for themes without a base. */
    base?: string
    /** A theme that was turned off because Discord didn't start with it. */
    blocked?: string
}

const FileName = 'themes.json'
const MaxThemes = 200

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

/** Takes what makes sense from a file, whatever is in it. */
export function readLibrary(value: unknown): Library | undefined {
    if (!isRecord(value) || !Array.isArray(value.themes)) return

    const themes: SavedTheme[] = []
    for (const theme of value.themes.slice(0, MaxThemes)) {
        if (!isRecord(theme)) continue
        const { id, code, hosts } = theme
        if (typeof id !== 'string' || typeof code !== 'string') continue
        if (!id || themes.some(other => other.id === id)) continue
        themes.push({
            id,
            code: code.slice(0, MaxCodeLength),
            hosts: Array.isArray(hosts)
                ? hosts.filter(host => typeof host === 'string')
                : [],
        })
    }

    const isTheme = (id: unknown): id is string =>
        themes.some(theme => theme.id === id)
    const library: Library = {
        active: isTheme(value.active) ? value.active : null,
        themes,
    }
    if (typeof value.base === 'string') library.base = value.base
    if (isTheme(value.blocked)) library.blocked = value.blocked
    if (Array.isArray(value.layers)) {
        const layers = value.layers.filter(
            (id, at, all): id is string =>
                isTheme(id) && id !== library.active && all.indexOf(id) === at,
        )
        if (layers.length) library.layers = layers
    }
    const auto = readAuto(value.auto, isTheme)
    if (auto) library.auto = auto
    return library
}

let library: Library = { active: null, themes: [] }
let write: ReturnType<typeof createWriter> | undefined
const listeners = new Set<() => void>()

/** Has to be synchronous, as Discord reads its colors right after this. */
export function loadLibrary() {
    library = readLibrary(readJson(FileName)) ??
        readLibrary(readJson(getBackupName(FileName))) ?? {
            active: null,
            themes: [],
        }
}

export const getLibrary = () => library

export const getActiveTheme = () =>
    library.themes.find(({ id }) => id === library.active)

/** The themes that are on: the active one, and its layers in their order. None without an active one. */
export function getActiveThemes(): SavedTheme[] {
    const active = getActiveTheme()
    if (!active) return []
    const layers = (library.layers ?? []).flatMap(
        id => library.themes.find(theme => theme.id === id) ?? [],
    )
    return [active, ...layers.filter(theme => theme !== active)]
}

export function onLibraryChange(listener: () => void) {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

/** Changes the library at once, and saves it. */
export function updateLibrary(change: Partial<Library>): Promise<void> {
    library = { ...library, ...change }
    for (const listener of [...listeners]) listener()
    write ??= createWriter(FileName)
    return write(library)
}

const createId = () =>
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/** Adds a theme to the end of the list. */
export async function addTheme(
    code: string,
    hosts: string[] = [],
): Promise<string> {
    if (library.themes.length >= MaxThemes)
        throw new Error(`There can be up to ${MaxThemes} themes`)

    const id = createId()
    await updateLibrary({ themes: [...library.themes, { id, code, hosts }] })
    return id
}

export const changeTheme = (
    id: string,
    change: Partial<Omit<SavedTheme, 'id'>>,
) =>
    updateLibrary({
        themes: library.themes.map(theme =>
            theme.id === id ? { ...theme, ...change } : theme,
        ),
    })

const without = (ids: readonly string[] | undefined, id: string | null) =>
    (ids ?? []).filter(other => other !== id)

export function deleteTheme(id: string) {
    const { auto } = library
    return updateLibrary({
        themes: library.themes.filter(theme => theme.id !== id),
        active: library.active === id ? null : library.active,
        blocked: library.blocked === id ? undefined : library.blocked,
        layers: without(library.layers, id),
        auto: auto && {
            ...auto,
            day: auto.day === id ? null : auto.day,
            night: auto.night === id ? null : auto.night,
        },
    })
}

/** Makes a theme the active one. It can't be a layer at the same time. */
export const chooseTheme = (id: string | null) =>
    updateLibrary({
        active: id,
        blocked: undefined,
        layers: without(library.layers, id),
    })

/** Puts a theme on top of the active one and the other layers, or takes it off. */
export const setLayer = (id: string, isOn: boolean) =>
    updateLibrary({
        layers:
            isOn && id !== library.active
                ? [...without(library.layers, id), id]
                : without(library.layers, id),
    })

/** @param auto Nothing turns the automatic themes off. */
export const setAuto = (auto: AutoThemes | undefined) => updateLibrary({ auto })
