import type { PluginUi } from './scoped'

export type { PluginUi } from './scoped'

declare module '@duskcord/plugins/types' {
    export interface UnscopedPreInitPluginApi {
        /** Available in and after the `init` lifecycle stage. */
        ui: unknown
    }

    export interface UnscopedInitPluginApi {
        ui: typeof import('@duskcord/ui')
    }

    export interface InitPluginApi<O extends PluginApiExtensionsOptions> {
        /**
         * Toasts, alerts, sheets and notices of the plugin.
         * What is still open when the plugin stops closes with it.
         */
        ui: PluginUi
    }
}
