/**
 * Updates of Duskcord itself. After an update a window shows what changed, and once a day the app asks
 * whether a newer release is out.
 *
 * Part of the app and not a plugin. The launcher installs updates, so this part only tells and shows.
 */

import { isDefaultsOnlyBoot } from '@duskcord/plugins/_'
import { showNotice } from '@duskcord/ui'
import { noop } from '@duskcord/utils/callback'
import { onceConnected } from '~/connection'
import { openSettingsPage } from '~/navigation'
import { wasOnboardingShown } from '~/onboarding/storage'
import { RouteNames, Setting } from '~/plugins/start/settings/constants'
import { preferences } from '~/preferences'
import defer * as ChangelogModule from './changelog'
import {
    checkForUpdates,
    InstalledVersion,
    loadUpdatesState,
    saveUpdatesState,
    updateCheckStore,
} from './check'
import { t } from './messages'
import { isCheckDue, updateToNotify, whatsNewEntries } from './state'
import defer * as WhatsNewModule from './whats-new'

/** Lets Discord show its first screen, and the setup guide open first on a new phone. */
export const StartDelayMs = 6000

/** A notice with buttons needs time to be read. */
const NoticeDurationMs = 15_000

const NoticeId = 'duskcord-update'

/** Shows what changed since the version that the user last saw, once. */
async function showWhatsNew(isFirstStart: boolean) {
    const { saved } = updateCheckStore.getState()
    if (saved.seen === InstalledVersion) return

    const entries = whatsNewEntries(
        ChangelogModule.Changelog,
        saved,
        InstalledVersion,
        isFirstStart,
    )

    // Remembered first, so a window that fails to open does not come back at every start.
    // Without the file, the window only comes once more after the next start.
    await saveUpdatesState({ seen: InstalledVersion }).catch(noop)
    if (entries.length) WhatsNewModule.openWhatsNew(entries)
}

/** Shows the notice of a newer release, once for each release. */
export async function notifyOfUpdate() {
    const { saved } = updateCheckStore.getState()
    const update = updateToNotify(saved, InstalledVersion)
    if (!update) return false

    // Without the file, the notice only comes once more after the next start
    await saveUpdatesState({ notified: update.versionName }).catch(noop)

    showNotice({
        id: NoticeId,
        title: t.updateOut(update.versionName),
        body: t.updateOutBody,
        duration: NoticeDurationMs,
        buttons: [
            {
                text: t.seeWhatsNew,
                onPress: () => {
                    openSettingsPage(RouteNames[Setting.DuskcordUpdates])
                },
            },
            { text: t.later },
        ],
    })

    return true
}

async function runAfterStart(isFirstStart: boolean) {
    await loadUpdatesState()

    // The window and the check have nothing to do with each other, so neither stops the other
    await showWhatsNew(isFirstStart).catch(e =>
        console.error('Failed to show what changed', e),
    )

    await preferences.whenLoaded()
    if (!preferences.get('checkForUpdates')) return

    const { saved } = updateCheckStore.getState()
    // A check that fails stays quiet here. The page tells why.
    if (isCheckDue(saved, Date.now())) await checkForUpdates().catch(noop)

    await notifyOfUpdate()
}

if (!isDefaultsOnlyBoot) {
    // Read now, as the setup guide saves that it opened a moment later
    const isFirstStart = !wasOnboardingShown()

    onceConnected(() => {
        setTimeout(() => {
            runAfterStart(isFirstStart).catch(e =>
                console.error('Failed to look for updates', e),
            )
        }, StartDelayMs)
    })
}
