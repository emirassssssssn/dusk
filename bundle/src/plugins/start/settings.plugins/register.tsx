import {
    addSettingsItemToSection,
    registerSettingsItems,
} from '@duskcord/discord/modules/settings'
import { Setting } from './constants'
import DuskcordPluginsAdvancedSetting from './definitions/DuskcordPluginsAdvancedSetting'
import DuskcordPluginsBrowseSetting from './definitions/DuskcordPluginsBrowseSetting'
import DuskcordPluginsSetting from './definitions/DuskcordPluginsSetting'
import DuskcordPluginsUpdatesSetting from './definitions/DuskcordPluginsUpdatesSetting'

registerSettingsItems({
    [Setting.DuskcordPlugins]: DuskcordPluginsSetting,
    [Setting.DuskcordPluginsAdvanced]: DuskcordPluginsAdvancedSetting,
    [Setting.DuskcordPluginsBrowse]: DuskcordPluginsBrowseSetting,
    [Setting.DuskcordPluginsUpdates]: DuskcordPluginsUpdatesSetting,
})

// The settings plugin registers this section, and it always starts before us (we depend on it).
addSettingsItemToSection('DUSKCORD', Setting.DuskcordPlugins, 1)
