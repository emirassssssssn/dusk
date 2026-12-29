/**
 * Tells about new versions of added themes, once for each version. Themes only update when the user says so, on the
 * Themes page, as a new version shows at once and asks to be kept.
 */

import {
    existsSync,
    getConstants,
    readFile,
    writeFile,
} from '@duskcord/modules/native/fs'
import { showNotice } from '@duskcord/ui'
import { openSettingsPage } from '../../navigation'
import { RouteNames, Setting } from '../../plugins/start/settings/constants'
import { compareThemeVersions, getThemeUpdates } from '../catalog'
import { themesStore } from '../store'
import { t } from './messages'
import type { ThemeUpdate } from '../catalog'
import type { Theme } from '../types'

/** A notice with buttons needs time to be read. */
const NoticeDurationMs = 15_000

const NoticeId = 'duskcord-theme-updates'

const getPath = () => `${getConstants().files}/duskcord/theme-updates.json`

/** Each update as one text, such as `ember@1.2.0`. */
export const keyOf = ({ installed, offer }: ThemeUpdate) =>
    `${installed.id}@${offer.theme.version}`

/** Whether the version of a key is newer than the added theme with its ID. */
function isNewerThanAdded(key: string, installed: readonly Theme[]) {
    const at = key.lastIndexOf('@')
    if (at <= 0) return false

    const added = installed.find(theme => theme.id === key.slice(0, at))
    return !!added && compareThemeVersions(key.slice(at + 1), added.version) > 0
}

async function readTold(): Promise<Set<string>> {
    try {
        const path = getPath()
        if (!existsSync(path)) return new Set()

        const { told } = JSON.parse(await readFile(path)) as { told?: unknown }
        return new Set(
            Array.isArray(told)
                ? told.filter(key => typeof key === 'string')
                : [],
        )
    } catch {
        return new Set()
    }
}

/**
 * Shows a notice for updates that the user didn't hear of yet.
 *
 * @returns The updates that the notice told of
 */
export async function notifyOfThemeUpdates(): Promise<ThemeUpdate[]> {
    const themes = themesStore.getState()
    const updates = getThemeUpdates(themes)
    const told = await readTold()
    const fresh = updates.filter(update => !told.has(keyOf(update)))

    // A version stays in the file while the added theme is older, also while its repository is missing from the
    // list, so that it isn't told again once the repository is back. Without the file, a notice comes once more.
    const stillNewer = [...told].filter(key =>
        isNewerThanAdded(key, themes.installed),
    )
    await writeFile(
        getPath(),
        JSON.stringify({
            format: 1,
            told: [...new Set([...stillNewer, ...updates.map(keyOf)])],
        }),
    ).catch(() => {})

    if (!fresh.length) return fresh

    showNotice({
        id: NoticeId,
        title:
            fresh.length === 1
                ? t.updateOut(fresh[0]!.installed.name)
                : t.updatesOut(fresh.length),
        body: t.updatesOutBody,
        duration: NoticeDurationMs,
        buttons: [
            {
                text: t.open,
                onPress: () => {
                    openSettingsPage(RouteNames[Setting.DuskcordThemes])
                },
            },
            { text: t.later },
        ],
    })

    return fresh
}
