import defer * as SettingsPage from '@duskcord/settings/Page'
import { createElement } from 'react'
import type { AnyPlugin } from '@duskcord/plugins/_'
import type { PluginSettingsComponent } from '@duskcord/plugins/types'
import type { SettingsSchema, SettingsStore } from '@duskcord/settings'

/** Settings that plugins gave in their options. */
export const schemas = new WeakMap<AnyPlugin, SettingsSchema>()

/**
 * Page that Duskcord draws from the settings of a plugin without a settings page of its own.
 * The part that draws loads when the page first opens.
 */
export const PluginSettingsPage: PluginSettingsComponent<any> = ({ api }) => {
    const schema = schemas.get(api.plugin)
    if (!schema) return null

    return createElement(SettingsPage.default, {
        schema,
        settings: api.settings as SettingsStore<any>,
    })
}
