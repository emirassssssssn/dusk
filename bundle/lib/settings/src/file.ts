// Values of file settings: copies of files that the user chose, kept in the app's own files. Nothing here reads or
// writes a file, so the store and its tests can check values without the phone.

/** A file that the user chose for a setting, copied into the app's own files. */
export interface ChosenFile {
    /** Where the copy is, as `file:///...`. React Native's `Image` and `fetch` read it. */
    uri: string
    /** Name of the file on the phone. */
    name: string
    /** Kind of the file, such as `image/png`, or empty if the phone didn't say. */
    type: string
    /** Size in bytes. */
    size: number
}

/** Largest file that a file setting takes unless it says otherwise: 25 MiB. */
export const DefaultMaxFileSize = 25 * 1024 * 1024

/** Most letters of the name that shows for a file. */
export const MaxShownNameLength = 120

/** Most letters of the name of a copy, so that it stays below what Android takes even with letters of 4 bytes. */
export const MaxCopyNameLength = 60

const MaxUriLength = 2048
const MaxTypeLength = 100

const Uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** A copy that the file chooser made, alone in a folder named by a UUID: `file:///.../<UUID>/<name>`. */
const CopyUri =
    /^file:\/\/(?:\/[^/?#]+)+\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[^/?#]+$/

const MimeType = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/

/** Path of a `file://` address with its escapes undone, or `undefined` for any other address. */
export function pathOfUri(uri: string): string | undefined {
    if (!uri.startsWith('file:///')) return
    try {
        return decodeURIComponent(uri.slice('file://'.length))
    } catch {
        return
    }
}

/** `file://` address of a path, each part escaped as Android escapes it. */
export const uriOfPath = (path: string) =>
    `file://${path.split('/').map(encodeURIComponent).join('/')}`

/**
 * Returns the folder of a copy that the file chooser made, which holds that copy alone, or `undefined` if the
 * address is no such copy.
 */
export function copyFolderOf(uri: string): string | undefined {
    if (uri.length > MaxUriLength || !CopyUri.test(uri)) return

    const path = pathOfUri(uri)
    if (!path) return

    const parts = path.split('/')
    // A part that leads up, or a name with an escaped slash that would make the copy deeper
    if (parts.some(part => part === '.' || part === '..')) return
    const folder = parts.slice(0, -1)
    if (!Uuid.test(folder[folder.length - 1] ?? '')) return

    return folder.join('/')
}

/** A text without letters that control the terminal or the line, such as tabs and line ends. */
function withoutControls(text: string) {
    let clean = ''
    for (const letter of text) {
        const code = letter.codePointAt(0)!
        if (code >= 0x20 && code !== 0x7f) clean += letter
    }
    return clean
}

/** The name of a file as it shows, without control letters, and not longer than {@link MaxShownNameLength}. */
export const cleanFileName = (name: string) =>
    [...withoutControls(name).trim()].slice(0, MaxShownNameLength).join('')

/** The last part of an address, as the name of a file that has no name of its own. */
function nameOfUri(uri: string) {
    const path = pathOfUri(uri) ?? uri
    return cleanFileName(path.slice(path.lastIndexOf('/') + 1))
}

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Returns {@link value} as a file that a setting can hold, `null` for no file, or `undefined` if it is neither.
 *
 * Only copies that the file chooser made count, so a value can never point a setting at another file of the app.
 * The size and kind that the setting takes are checked when the user chooses, not here, so that a file stays
 * after a plugin takes smaller files than before.
 */
export function coerceFile(value: unknown): ChosenFile | null | undefined {
    if (value === null) return null
    if (!isObject(value)) return

    const { uri, name, type, size } = value
    if (typeof uri !== 'string' || !copyFolderOf(uri)) return
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0)
        return

    const kind = typeof type === 'string' ? type.toLowerCase() : ''
    return {
        uri,
        name:
            (typeof name === 'string' && cleanFileName(name)) || nameOfUri(uri),
        type: kind.length <= MaxTypeLength && MimeType.test(kind) ? kind : '',
        size,
    }
}

/** Says whether a value is a file that a setting holds. */
export const isChosenFile = (value: unknown): value is ChosenFile =>
    isObject(value) &&
    typeof value.uri === 'string' &&
    typeof value.name === 'string' &&
    typeof value.type === 'string' &&
    typeof value.size === 'number'

/** Says whether two values of a file setting are the same file with the same facts. */
export const isSameFile = (a: unknown, b: unknown) =>
    isChosenFile(a) &&
    isChosenFile(b) &&
    a.uri === b.uri &&
    a.name === b.name &&
    a.type === b.type &&
    a.size === b.size

/**
 * Says whether a kind of file is one that a setting takes. `image/*` takes every image, `*\/*` every file, and no
 * kinds at all take every file too. A file whose kind the phone didn't say counts only for every file.
 */
export function matchesFileType(
    types: readonly string[] | undefined,
    type: string,
): boolean {
    if (!types?.length) return true

    const kind = type.trim().toLowerCase()
    return types.some(wanted => {
        const pattern = wanted.trim().toLowerCase()
        if (pattern === '*/*' || pattern === '*') return true
        if (!kind) return false
        if (pattern.endsWith('/*'))
            return (
                kind.startsWith(pattern.slice(0, -1)) &&
                kind.length > pattern.length - 1
            )
        return kind === pattern
    })
}

/** Letters that names of files can't have on Android, or that would lead into another folder. */
const UnsafeLetters = new Set(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])

/**
 * A name for a copy: the file's name without letters that paths can't take, with its ending kept and not longer
 * than {@link MaxCopyNameLength}.
 */
export function safeFileName(name: string): string {
    let clean = ''
    for (const letter of withoutControls(name))
        clean += UnsafeLetters.has(letter) ? '_' : letter
    clean = clean.trim()

    const letters = [...clean]
    if (letters.length > MaxCopyNameLength) {
        const dot = clean.lastIndexOf('.')
        const ending = dot > 0 ? [...clean.slice(dot)] : []
        const keep =
            ending.length > 1 && ending.length <= 10
                ? MaxCopyNameLength - ending.length
                : MaxCopyNameLength
        clean = [
            ...letters.slice(0, keep),
            ...(keep < MaxCopyNameLength ? ending : []),
        ]
            .join('')
            .trim()
    }

    // A name that is only dots would be this folder or the one above
    return /^\.*$/.test(clean) ? 'file' : clean
}

const Units = ['B', 'KB', 'MB', 'GB'] as const

/**
 * Size of a file for people, such as `340 KB` or `1.2 MB`, with 1,024 bytes to a kilobyte.
 *
 * @param decimalMark What goes between the whole number and its fraction in the language that shows it.
 */
export function formatFileSize(bytes: number, decimalMark = '.'): string {
    let value = Math.max(0, bytes)
    let unit = 0
    while (value >= 1024 && unit < Units.length - 1) {
        value /= 1024
        unit++
    }

    // A tenth only where it says something, and one place at most
    let shown =
        unit === 0 || value >= 100
            ? Math.round(value)
            : Math.round(value * 10) / 10
    if (shown >= 1024 && unit < Units.length - 1) {
        shown = 1
        unit++
    }

    return `${String(shown).replace('.', decimalMark)} ${Units[unit]}`
}
