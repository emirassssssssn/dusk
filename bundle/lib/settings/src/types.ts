import type { SettingsSchema, SettingsValues } from './schema'
import type { SettingsStore } from './store'

declare module '@duskcord/plugins/types' {
    export interface UnscopedPreInitPluginApi {
        settings: typeof import('@duskcord/settings') & {
            /** The page that draws a schema. Available in and after the `init` lifecycle stage. */
            Page: typeof import('@duskcord/settings/Page').default
        }
    }

    export interface PluginApiExtensionsOptions {
        settings?: SettingsSchema
    }

    export interface PluginOptions<O extends PluginApiExtensionsOptions> {
        /**
         * The plugin's settings, made with `defineSettings`.
         *
         * The plugin gets a settings page drawn from them, unless it has a `SettingsComponent` of its own.
         * Their values are in `api.settings`, saved in the plugin's `settings.json`.
         */
        settings?: O['settings']
    }

    export interface InitPluginApi<O extends PluginApiExtensionsOptions> {
        /**
         * Values of the settings that the plugin gave in its options.
         * Every value is its default until the saved ones are read, see `whenLoaded`.
         */
        settings: SettingsStore<SettingsValues<NonNullable<O['settings']>>>
    }
}
