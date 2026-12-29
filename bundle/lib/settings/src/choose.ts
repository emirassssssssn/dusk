// The phone's file chooser for file settings, through the document picker that Discord's app has. Only the page
// loads it, as it needs React Native.
import { NativeModules, TurboModuleRegistry } from 'react-native'
import {
    cleanFileName,
    coerceFile,
    DefaultMaxFileSize,
    formatFileSize,
    matchesFileType,
    safeFileName,
} from './file'
import { moveChosenFile } from './files'
import { t } from './messages'
import type { ChosenFile } from './file'
import type { FileField } from './schema'

/** The part of Discord's app that opens the phone's file chooser and copies what the user chose. */
interface Picker {
    pick(options: {
        mode: 'import'
        type: string[]
        allowMultiSelection: boolean
        allowVirtualFiles: boolean
    }): Promise<unknown>
    keepLocalCopy(options: {
        files: { uri: string; fileName: string }[]
        destination: 'documentDirectory'
    }): Promise<unknown>
}

function getPicker(): Picker | undefined {
    for (const read of [
        () => TurboModuleRegistry.get('RNDocumentPicker'),
        () => NativeModules.RNDocumentPicker,
    ])
        try {
            const picker = read() as Partial<Picker> | null | undefined
            if (
                typeof picker?.pick === 'function' &&
                typeof picker.keepLocalCopy === 'function'
            )
                return picker as Picker
        } catch {}
}

/** Whether this Discord can open the phone's file chooser for a setting. */
export const canChooseFiles = () => !!getPicker()

export type ChooseResult =
    | { kind: 'file'; file: ChosenFile }
    /** The user closed the chooser without a file. */
    | { kind: 'none' }
    | { kind: 'problem'; text: string }

const problem = (text: string): ChooseResult => ({ kind: 'problem', text })

/** The phone has one chooser, so a second press waits for the first. */
let isChoosing = false

/**
 * Opens the phone's file chooser for a file setting, and keeps a copy of the chosen file in the app's own files.
 *
 * @param directory Folder of the setting's owner that the copy moves to, see `SettingsStore.fileDirectory`.
 */
export async function chooseFile(
    field: FileField,
    directory?: string,
): Promise<ChooseResult> {
    const picker = getPicker()
    if (!picker) return problem(t.fileNoChooser)
    if (isChoosing) return problem(t.fileChooserOpen)

    isChoosing = true
    try {
        return await choose(picker, field, directory)
    } finally {
        isChoosing = false
    }
}

async function choose(
    picker: Picker,
    field: FileField,
    directory: string | undefined,
): Promise<ChooseResult> {
    let answer: unknown
    try {
        answer = await picker.pick({
            mode: 'import',
            type: field.types?.length ? [...field.types] : ['*/*'],
            allowMultiSelection: false,
            allowVirtualFiles: false,
        })
    } catch (error) {
        const { code, message } = (error ?? {}) as Record<string, unknown>
        if (/cancel/i.test(`${String(code)} ${String(message)}`))
            return { kind: 'none' }
        if (code === 'ASYNC_OP_IN_PROGRESS') return problem(t.fileChooserOpen)
        return problem(t.fileChooserFailed)
    }

    const first: unknown = Array.isArray(answer) ? answer[0] : undefined
    if (typeof first !== 'object' || first === null) return { kind: 'none' }
    const { uri, name, size, type, error, isVirtual } = first as Record<
        string,
        unknown
    >
    if (typeof uri !== 'string' || !uri || error || isVirtual === true)
        return problem(t.fileUnreadable)

    const shown =
        cleanFileName(typeof name === 'string' ? name : '') || t.fileUnnamed
    const kind = typeof type === 'string' ? type.toLowerCase() : ''
    if (!matchesFileType(field.types, kind))
        return problem(t.fileWrongKind(shown))

    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0)
        return problem(t.fileNoSize)
    const max = field.maxSize ?? DefaultMaxFileSize
    if (size > max)
        return problem(
            t.fileTooBig(
                shown,
                formatFileSize(size, t.decimalMark),
                formatFileSize(max, t.decimalMark),
            ),
        )

    let copies: unknown
    try {
        copies = await picker.keepLocalCopy({
            files: [{ uri, fileName: safeFileName(shown) }],
            destination: 'documentDirectory',
        })
    } catch {
        return problem(t.fileNotCopied)
    }

    const copy: unknown = Array.isArray(copies) ? copies[0] : undefined
    const { status, localUri } = (copy ?? {}) as Record<string, unknown>
    const file =
        status === 'success'
            ? coerceFile({ uri: localUri, name: shown, type: kind, size })
            : undefined
    if (!file) return problem(t.fileNotCopied)

    return {
        kind: 'file',
        file: directory ? await moveChosenFile(file, directory) : file,
    }
}
