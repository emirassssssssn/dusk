import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { Share } from 'react-native'
import { createBackup } from '../backup'
import { getLibrary } from '../library'
import { addNamedTheme, getName, removeTheme, save, toast } from './model'
import { confirm } from './ui'
import type { CompiledTheme } from '../language/theme'
import type { SavedTheme } from '../library'

/** What somebody can do with a whole theme, from wherever it is shown. */

export function copyTheme({ code }: SavedTheme) {
    Clipboard.setString(code)
    toast('Copied the code of the theme')
}

/** Gives the code to another app. Phones without a way for that get it copied. */
export function shareTheme(saved: SavedTheme) {
    try {
        Promise.resolve(Share.share({ message: saved.code })).catch(() =>
            copyTheme(saved),
        )
    } catch {
        copyTheme(saved)
    }
}

/** Copies all themes as one text, which "Add a copied theme" reads again. */
export function copyBackup() {
    const { themes } = getLibrary()
    Clipboard.setString(createBackup(themes))
    toast(
        themes.length === 1
            ? 'Copied 1 theme'
            : `Copied ${themes.length} themes`,
    )
}

/** Gives all themes to another app, as one text. */
export function shareBackup() {
    try {
        Promise.resolve(
            Share.share({ message: createBackup(getLibrary().themes) }),
        ).catch(copyBackup)
    } catch {
        copyBackup()
    }
}

/** @returns The id of the new theme once it is saved. */
export const doubleTheme = (saved: SavedTheme, theme: CompiledTheme) =>
    addNamedTheme(saved.code, getName(theme), [...saved.hosts])

export function askToDelete(
    { id }: SavedTheme,
    theme: CompiledTheme,
    onDelete?: () => void,
) {
    confirm({
        title: `Delete ${getName(theme)}?`,
        content: "You can't undo this.",
        action: 'Delete',
        isDangerous: true,
        onConfirm() {
            onDelete?.()
            save(removeTheme(id))
        },
    })
}
