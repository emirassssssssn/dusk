export const Setting = {
    DuskcordPlugins: 'DuskcordPlugins',
    DuskcordPluginsAdvanced: 'DuskcordPluginsAdvanced',
    DuskcordPluginsBrowse: 'DuskcordPluginsBrowse',
    DuskcordPluginsUpdates: 'DuskcordPluginsUpdates',
} as const

export const RouteNames = {
    [Setting.DuskcordPlugins]: 'Duskcord Plugins',
    [Setting.DuskcordPluginsAdvanced]: 'Duskcord Plugins Advanced',
    [Setting.DuskcordPluginsBrowse]: 'Browse Plugins',
    [Setting.DuskcordPluginsUpdates]: 'Plugin Updates',
} as const
