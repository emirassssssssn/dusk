import * as assets from '@duskcord/assets'
import defer * as Commands from '@duskcord/commands'
import defer * as Components from '@duskcord/components'
import defer * as Menus from '@duskcord/menus'
import { isModuleInitialized } from '@duskcord/modules/metro/utils'
import * as patcher from '@duskcord/patcher'
import defer * as Settings from '@duskcord/settings'
import defer * as SettingsPage from '@duskcord/settings/Page'
import defer * as Ui from '@duskcord/ui'
import { defineLazyProperties } from '@duskcord/utils/object'
import defer * as Discord from './discord'
import { externals } from './externals'
import { modules } from './modules'
import { plugins } from './plugins'
import { react } from './react'
import { utils } from './utils'
import type {
    UnscopedInitPluginApi,
    UnscopedPluginApi,
    UnscopedPreInitPluginApi,
} from '../types'

export const pUnscopedApi:
    | UnscopedPreInitPluginApi
    | UnscopedInitPluginApi
    | UnscopedPluginApi = defineLazyProperties(
    {
        modules,
        patcher,
        plugins,
        react,
        assets,
        externals,
        utils,
    } as typeof pUnscopedApi,
    {
        commands: () => Commands,
        components: () => {
            guardIndexInitialized('Components')
            return Components
        },
        discord: () => {
            return Discord.discord
        },
        menus: () => Menus,
        settings: () =>
            defineLazyProperties(
                { ...Settings } as UnscopedPreInitPluginApi['settings'],
                {
                    // The page draws with React, which binds after the preinit stage
                    Page: () => {
                        guardIndexInitialized('settings.Page')
                        return SettingsPage.default
                    },
                },
            ),
        ui: () => {
            guardIndexInitialized('UI')
            return Ui
        },
    },
)

export function guardIndexInitialized(name: string) {
    if (!isModuleInitialized(0))
        throw new Error(
            `Cannot access ${name} API before the init phase: Index module (ID 0) must be initialized first.\n` +
                'Place your accessing code in the `init() { ... }` block or use `onModuleInitialized(0, () => { ... })` to ensure that the index module is initialized before accessing the API.',
        )
}

export function spreadDescriptors<T extends object, U extends object>(
    from: T,
    to: U,
): T & U {
    return Object.defineProperties(
        to,
        Object.getOwnPropertyDescriptors(from),
    ) as T & U
}
