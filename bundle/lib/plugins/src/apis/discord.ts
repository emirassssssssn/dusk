import defer * as DiscordActions from '@duskcord/discord/actions'
import defer * as DiscordCommonConstants from '@duskcord/discord/common/constants'
import defer * as DiscordCommonFlux from '@duskcord/discord/common/flux'
import defer * as DiscordCommonLogger from '@duskcord/discord/common/logger'
import defer * as DiscordCommonTokens from '@duskcord/discord/common/tokens'
import defer * as DiscordDesign from '@duskcord/discord/design'
import defer * as DiscordFlux from '@duskcord/discord/flux'
import defer * as DiscordModulesMainTabsV2 from '@duskcord/discord/modules/main_tabs_v2'
import defer * as DiscordNative from '@duskcord/discord/native'
import defer * as DiscordUtilsFinders from '@duskcord/discord/utils/modules/finders'
import defer * as DiscordUtilsMetroSubscriptions from '@duskcord/discord/utils/modules/metro/subscriptions'
import { defineLazyProperties } from '@duskcord/utils/object'
import { withResolvedReads } from '@duskcord/utils/proxy'
import { guardIndexInitialized } from '.'

export interface PreInitPluginApiDiscord {
    actions: PluginApiDiscord.Actions
    common: PreInitPluginApiDiscordCommon
    design: PluginApiDiscord.Design
    flux: PluginApiDiscord.Flux
    modules: PluginApiDiscord.Modules
    native: PluginApiDiscord.Native
    utils: PluginApiDiscord.Utils
}

export interface InitPluginApiDiscord extends PreInitPluginApiDiscord {
    common: InitPluginApiDiscordCommon
}

interface PreInitPluginApiDiscordCommon {
    appStartPerformance: typeof import('@duskcord/discord/common/app-start-performance')
    importTracker: typeof import('@duskcord/discord/common/import-tracker')
    utils: typeof import('@duskcord/discord/common/utils')
    /** This API is available in and after the `init` phase. */
    constants: unknown
    /** This API is available in and after the `init` phase. */
    flux: unknown
    /** This API is available in and after the `init` phase. */
    logger: unknown
    /** This API is available in and after the `init` phase. */
    tokens: unknown
}

interface InitPluginApiDiscordCommon extends PreInitPluginApiDiscordCommon {
    constants: typeof import('@duskcord/discord/common/constants')
    flux: typeof import('@duskcord/discord/common/flux')
    logger: typeof import('@duskcord/discord/common/logger')
    tokens: typeof import('@duskcord/discord/common/tokens')
}

export type PluginApiDiscord = PreInitPluginApiDiscord | InitPluginApiDiscord

export namespace PluginApiDiscord {
    export type Actions = typeof import('@duskcord/discord/actions')
    export type Common =
        | PreInitPluginApiDiscordCommon
        | InitPluginApiDiscordCommon
    export type Design = typeof import('@duskcord/discord/design')
    export type Flux = typeof import('@duskcord/discord/flux')
    export type Native = typeof import('@duskcord/discord/native')

    export interface Utils {
        modules: {
            finders: typeof import('@duskcord/discord/utils/modules/finders')
            metro: {
                subscriptions: typeof import('@duskcord/discord/utils/modules/metro/subscriptions')
            }
        }
    }

    export interface Modules {
        mainTabsV2: typeof import('@duskcord/discord/modules/main_tabs_v2')
        settings: typeof import('@duskcord/discord/modules/settings') & {
            renderer: typeof import('@duskcord/discord/modules/settings/renderer')
        }
    }
}

export const discord = defineLazyProperties(
    {
        common: defineLazyProperties(
            {
                appStartPerformance: require('@duskcord/discord/common/app-start-performance'),
                importTracker: require('@duskcord/discord/common/import-tracker'),
                utils: require('@duskcord/discord/common/utils'),
            } as InitPluginApiDiscordCommon,
            {
                constants: () => {
                    guardIndexInitialized('Discord.common.constants')
                    return DiscordCommonConstants
                },
                flux: () => {
                    guardIndexInitialized('Discord.common.flux')
                    return DiscordCommonFlux
                },
                logger: () => {
                    guardIndexInitialized('Discord.common.logger')
                    return DiscordCommonLogger
                },
                tokens: () => {
                    guardIndexInitialized('Discord.common.tokens')
                    return DiscordCommonTokens
                },
            },
        ),
        modules: defineLazyProperties({} as PluginApiDiscord.Modules, {
            mainTabsV2: () => {
                return DiscordModulesMainTabsV2
            },
            settings: () => ({
                ...require('@duskcord/discord/modules/settings'),
                renderer: require('@duskcord/discord/modules/settings/renderer'),
            }),
        }),
        utils: {
            modules: {
                finders: DiscordUtilsFinders,
                metro: {
                    subscriptions: DiscordUtilsMetroSubscriptions,
                },
            },
        },
    } as PluginApiDiscord,
    {
        actions: () => {
            guardIndexInitialized('Discord.actions')
            return withResolvedReads(DiscordActions, {
                ActionSheetActionCreatorsModuleId: 'ActionSheetActionCreators',
                AlertActionCreatorsModuleId: 'AlertActionCreators',
                ToastActionCreatorsModuleId: 'ToastActionCreators',
            })
        },
        flux: () => {
            return DiscordFlux
        },
        design: () => {
            guardIndexInitialized('Discord.design')
            return DiscordDesign
        },
        native: () => {
            return DiscordNative
        },
    },
)
