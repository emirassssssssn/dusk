// Moves and deletes copies of chosen files. Only the file methods of the loader, no React Native, so the settings of
// plugins can use it while plugins load.
import { getConstants, move, rm } from '@duskcord/modules/native/fs'
import { coerceFile, copyFolderOf, pathOfUri, uriOfPath } from './file'
import type { ChosenFile } from './file'

/** The app's own files, where the file chooser makes its copies. */
function getAppFiles(): string | undefined {
    try {
        const { files } = getConstants()
        return typeof files === 'string' && files.startsWith('/')
            ? files.replace(/\/+$/, '')
            : undefined
    } catch {}
}

const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/'))

/**
 * Moves the copy of a chosen file into a folder of the setting's owner, such as a plugin's storage, so that it
 * goes away with the owner's data. The copy keeps a folder of its own there.
 *
 * @returns The file at its new place, or the file as it was if it couldn't move.
 */
export async function moveChosenFile(
    file: ChosenFile,
    directory: string,
): Promise<ChosenFile> {
    const from = pathOfUri(file.uri)
    const folder = copyFolderOf(file.uri)
    const files = getAppFiles()
    const target = directory.replace(/\/+$/, '')
    // Only a fresh copy of the chooser, and only to a place inside the app's own files
    if (!from || !folder || !files || parentOf(folder) !== files) return file
    if (!target.startsWith(`${files}/`)) return file

    const to = `${target}${from.slice(parentOf(folder).length)}`
    try {
        if (!(await move(from, to))) return file
    } catch {
        return file
    }

    // The chooser's folder is empty now
    rm(folder).catch(() => {})
    return coerceFile({ ...file, uri: uriOfPath(to) }) ?? file
}

/**
 * Deletes the copy of a file that a setting doesn't hold anymore, with the folder that holds it alone.
 *
 * Only copies where the file chooser puts them or in {@link directory} are deleted, never another file of the app.
 *
 * @param directory Folder of the setting's owner that its copies moved to.
 */
export async function releaseChosenFile(
    file: ChosenFile,
    directory?: string,
): Promise<boolean> {
    const folder = copyFolderOf(file.uri)
    const files = getAppFiles()
    if (!folder || !files) return false

    const parent = parentOf(folder)
    const owner = directory?.replace(/\/+$/, '')
    const isOwn =
        parent === files ||
        (!!owner && owner.startsWith(`${files}/`) && parent === owner)
    if (!isOwn) return false

    try {
        return await rm(folder)
    } catch {
        return false
    }
}
