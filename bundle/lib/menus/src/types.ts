import type { Menus } from '.'

declare module '@duskcord/plugins/types' {
    export interface UnscopedPreInitPluginApi {
        menus: typeof import('@duskcord/menus')
    }

    export interface InitPluginApi<O extends PluginApiExtensionsOptions> {
        /**
         * Discord's menus that take more items: `message`, `channel`, `guild` and `user`.
         * The items go away when the plugin stops.
         */
        menus: Menus
    }
}
