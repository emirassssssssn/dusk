/**
 * Switches of Duskcord's own features, in one file on the phone.
 *
 * Part of the app and not a plugin, so recovery mode keeps them.
 */

import { exists, readFile, writeFile } from '@duskcord/modules/native/fs'
import { createSettingsStore, defineSettings, field } from '@duskcord/settings'
import { t } from './messages'
import { getPreferencesPath } from './path'

export const PreferencesSchema = defineSettings({
    checkForUpdates: field.toggle({
        label: () => t.checkForUpdates,
        description: () => t.checkForUpdatesDescription,
        default: true,
    }),
    pluginCards: field.toggle({
        label: () => t.pluginCards,
        description: () => t.pluginCardsDescription,
        default: true,
    }),
    themeCards: field.toggle({
        label: () => t.themeCards,
        description: () => t.themeCardsDescription,
        default: true,
    }),
    leaveVoiceOnClose: field.toggle({
        label: () => t.leaveVoiceOnClose,
        description: () => t.leaveVoiceOnCloseDescription,
        default: false,
    }),
    turnOffBrokenPlugins: field.toggle({
        label: () => t.turnOffBrokenPlugins,
        description: () => t.turnOffBrokenPluginsDescription,
        default: true,
    }),
    saveLogs: field.toggle({
        label: () => t.saveLogs,
        description: () => t.saveLogsDescription,
        default: false,
    }),
})

export type PreferenceKey = keyof typeof PreferencesSchema

/** Every value is its default until the file is read, see `whenLoaded`. */
export const preferences = createSettingsStore(PreferencesSchema, {
    async load() {
        const path = getPreferencesPath()
        if (!(await exists(path))) return undefined
        return JSON.parse(await readFile(path))
    },
    save: values => writeFile(getPreferencesPath(), JSON.stringify(values)),
})
