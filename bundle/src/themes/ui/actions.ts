/**
 * What the user does with themes on the pages: adding, using, updating, copying, and removing them.
 *
 * Each action says how it went with a toast. A theme that somebody else made shows at once, and the card at the
 * bottom asks to keep it, see `../store.ts`.
 */

import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { readFile } from '@duskcord/modules/native/fs'
import { pathOfUri, releaseChosenFile } from '@duskcord/settings'
import { chooseFile } from '@duskcord/settings/choose'
import { confirm, showToast } from '@duskcord/ui'
import { MaxThemeLength, parseThemeText, ThemeError } from '../parse'
import { chooseTheme, installTheme, removeTheme, themesStore } from '../store'
import { t } from './messages'
import type { ThemeOffer, ThemeUpdate } from '../catalog'
import type { ThemeSource } from '../store'
import type { Theme } from '../types'

/** Runs an action, and shows what went wrong. Never rejects. */
export async function run(action: () => Promise<unknown>) {
    try {
        await action()
    } catch (e) {
        showToast({
            text: e instanceof Error ? e.message : String(e),
            kind: 'danger',
        })
    }
}

/** Adds a theme and turns it on, so that the user sees it and can keep it. */
async function addAndUse(theme: Theme, source: ThemeSource) {
    await installTheme(theme, source)
    await chooseTheme(theme)
    showToast({ text: t.added(theme.name), kind: 'success' })
}

export async function addFromClipboard() {
    const text = await Clipboard.getString()
    if (!text.trim()) throw new ThemeError(t.noTheme)
    await addAndUse(parseThemeText(text), { kind: 'clipboard' })
}

/** A theme file has the text of one theme, and some room for the way it is written. */
const MaxFileSize = MaxThemeLength * 4

/** Adds a theme from a JSON file that the user chooses on the phone. Nothing happens if the user chooses none. */
export async function addFromFile() {
    const result = await chooseFile({
        kind: 'file',
        label: t.addFromFile,
        default: null,
        maxSize: MaxFileSize,
    })
    if (result.kind === 'none') return
    if (result.kind === 'problem') throw new Error(result.text)

    const { file } = result
    let text: string
    try {
        const path = pathOfUri(file.uri)
        if (!path) throw new ThemeError(t.noTheme)
        text = await readFile(path)
    } finally {
        // Only the theme in it stays, in the themes' own file
        releaseChosenFile(file).catch(() => {})
    }

    await addAndUse(parseThemeText(text), { kind: 'file' })
}

const sourceOf = (offer: ThemeOffer): ThemeSource => ({
    kind: 'repository',
    url: offer.repoUrl,
})

const findAdded = (id: string) =>
    themesStore.getState().installed.find(theme => theme.id === id)

/** Adds the theme of a repository without turning it on. */
export async function installOffer(offer: ThemeOffer) {
    await installTheme(offer.theme, sourceOf(offer))
    showToast({ text: t.installed(offer.theme.name), kind: 'success' })
}

/**
 * Turns on the theme of a repository. One that is not added yet is added first, and an added one stays as it is,
 * as updating is a choice of its own.
 */
export async function useOffer(offer: ThemeOffer) {
    const added = findAdded(offer.theme.id)
    if (added) await chooseTheme(added)
    else await addAndUse(offer.theme, sourceOf(offer))
}

/** Installs the new version of an added theme. The one that is on shows it at once, and asks to keep it. */
export async function updateTheme({ offer }: ThemeUpdate) {
    await installTheme(offer.theme, sourceOf(offer))
    showToast({ text: t.updated(offer.theme.name), kind: 'success' })
}

/** Installs every update, one after the other. The first one that fails stops the rest. */
export async function updateAllThemes(updates: readonly ThemeUpdate[]) {
    for (const { offer } of updates)
        await installTheme(offer.theme, sourceOf(offer))
    showToast({ text: t.updatedCount(updates.length), kind: 'success' })
}

export function copyTheme(theme: Theme) {
    Clipboard.setString(JSON.stringify(theme, null, 2))
    showToast({ text: t.copied })
}

/** Asks first, as the settings of the theme go too. */
export async function removeAddedTheme(theme: Theme) {
    const isSure = await confirm({
        title: t.removeTitle(theme.name),
        content: t.removeBody,
        confirmText: t.remove,
        cancelText: t.cancel,
        isDangerous: true,
    })
    if (isSure) await removeTheme(theme.id)
}
