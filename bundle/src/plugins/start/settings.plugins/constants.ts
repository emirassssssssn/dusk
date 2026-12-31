export const Setting = {
    DuskcordPlugins: 'DuskcordPlugins',
    DuskcordPluginsAdvanced: 'DuskcordPluginsAdvanced',
    DuskcordPluginsBrowse: 'DuskcordPluginsBrowse',
    DuskcordPluginsUpdates: 'DuskcordPluginsUpdates',
} as const

/** Each name starts with Duskcord, as a name that a page of Discord has too opens Discord's page. */
export const RouteNames = {
    [Setting.DuskcordPlugins]: 'Duskcord Plugins',
    [Setting.DuskcordPluginsAdvanced]: 'Duskcord Plugins Advanced',
    [Setting.DuskcordPluginsBrowse]: 'Duskcord Browse Plugins',
    [Setting.DuskcordPluginsUpdates]: 'Duskcord Plugin Updates',
} as const
