import * as PluginsApiConstants from '@duskcord/plugins/constants'
import * as PluginsApiUtils from '@duskcord/plugins/utils'

export interface PluginApiPlugins {
    utils: typeof import('@duskcord/plugins/utils')
    constants: typeof import('@duskcord/plugins/constants')
}

export const plugins: PluginApiPlugins = {
    constants: PluginsApiConstants,
    utils: PluginsApiUtils,
}
