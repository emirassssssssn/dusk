import { getJsonStorage, pluginStoragePathFor } from '@duskcord/json-storage'
import { createSettingsStore, releaseChosenFile } from '@duskcord/settings'
import { defineLazyProperty } from '@duskcord/utils/object'
import { PluginSettingsPage, schemas } from './settings-page'
import type { AnyPlugin } from '@duskcord/plugins/_'
import type { InitPluginApi } from '@duskcord/plugins/types'
import type { SettingsStore } from '@duskcord/settings'

/** File in the plugin's storage directory that holds the values of its settings. */
export const SettingsFile = 'settings.json'

/** Folder in the plugin's storage directory with the files that the user chose for its file settings. */
export const SettingsFilesFolder = 'files'

export function init({ decorate }: InitPluginApi) {
    decorate((plugin, { settings: schema }) => {
        const api = plugin.api as InitPluginApi<any>

        if (schema)
            // A schema that is not valid leaves the plugin without settings, and the plugin hears of it
            try {
                const storage = getJsonStorage(
                    pluginStoragePathFor(plugin.manifest.id, SettingsFile),
                )
                // Chosen files go with the plugin's data when it is cleared or the plugin is uninstalled
                const files = pluginStoragePathFor(
                    plugin.manifest.id,
                    SettingsFilesFolder,
                )
                const store = createSettingsStore(schema, {
                    load: () => storage.get(),
                    save: values => storage.set(values, true),
                    files,
                    release: file => releaseChosenFile(file, files),
                })

                api.settings = store
                api.cleanup(store.flush)

                schemas.set(plugin, schema)
                plugin.SettingsComponent ??= PluginSettingsPage
                return
            } catch (error) {
                plugin.reportError(error)
            }

        defineLazyProperty(api, 'settings', () => createSettingsStore({}))
    })
}

/** Puts the settings of a running plugin back to their defaults, after its saved data was deleted. */
export function resetSettingsForPlugin(plugin: AnyPlugin) {
    const api = plugin.api as InitPluginApi<any> | undefined
    // A plugin that never initialized has no values in memory
    if (!api || !schemas.has(plugin)) return

    const store = Object.getOwnPropertyDescriptor(api, 'settings')?.value as
        | SettingsStore<any>
        | undefined

    store?.reset()
}
