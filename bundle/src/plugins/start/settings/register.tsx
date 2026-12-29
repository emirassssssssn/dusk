import {
    refreshSettings,
    registerSettingsItems,
    registerSettingsSection,
} from '@duskcord/discord/modules/settings'
import { onLanguageChange } from '@duskcord/utils/intl'
import { Platform } from 'react-native'
import { Setting } from './constants'
import DuskcordConsoleSetting from './definitions/DuskcordConsoleSetting'
import DuskcordCrashLogSetting from './definitions/DuskcordCrashLogSetting'
import DuskcordDeveloperModeSetting from './definitions/DuskcordDeveloperModeSetting'
import DuskcordDiscordSetting from './definitions/DuskcordDiscordSetting'
import DuskcordInspectorSetting from './definitions/DuskcordInspectorSetting'
import DuskcordLanguageSetting from './definitions/DuskcordLanguageSetting'
import DuskcordLicenseSetting from './definitions/DuskcordLicenseSetting'
import DuskcordLinkSetting from './definitions/DuskcordLinkSetting'
import DuskcordLogFilesSetting from './definitions/DuskcordLogFilesSetting'
import DuskcordModuleSetting from './definitions/DuskcordModuleSetting'
import DuskcordModulesSetting from './definitions/DuskcordModulesSetting'
import DuskcordNetworkSetting from './definitions/DuskcordNetworkSetting'
import {
    DuskcordLeaveVoiceOnCloseSetting,
    DuskcordPluginCardsSetting,
    DuskcordSaveLogsSetting,
    DuskcordThemeCardsSetting,
    DuskcordTurnOffBrokenPluginsSetting,
} from './definitions/DuskcordPreferenceSettings'
import DuskcordSetting from './definitions/DuskcordSetting'
import DuskcordSetupGuideSetting from './definitions/DuskcordSetupGuideSetting'
import DuskcordSourceRepositorySetting from './definitions/DuskcordSourceRepositorySetting'
import DuskcordStylesSetting from './definitions/DuskcordStylesSetting'
import DuskcordThemeSettingsSetting from './definitions/DuskcordThemeSettingsSetting'
import DuskcordThemeStoreSetting from './definitions/DuskcordThemeStoreSetting'
import DuskcordThemesSetting from './definitions/DuskcordThemesSetting'
import DuskcordUpdatesSetting from './definitions/DuskcordUpdatesSetting'
import DuskcordVersionSetting from './definitions/DuskcordVersionSetting'
import HermesVersionSetting from './definitions/HermesVersionSetting'
import LoaderVersionSetting from './definitions/LoaderVersionSetting'
import ReactNativeVersionSetting from './definitions/ReactNativeVersionSetting'
import ReactVersionSetting from './definitions/ReactVersionSetting'
import ReloadSetting from './definitions/ReloadSetting'

registerSettingsItems({
    [Setting.Duskcord]: DuskcordSetting,
    [Setting.DuskcordThemes]: DuskcordThemesSetting,
    [Setting.DuskcordThemeStore]: DuskcordThemeStoreSetting,
    [Setting.DuskcordThemeSettings]: DuskcordThemeSettingsSetting,
    [Setting.DuskcordStyles]: DuskcordStylesSetting,
    [Setting.DuskcordNetwork]: DuskcordNetworkSetting,
    [Setting.DuskcordCrashLog]: DuskcordCrashLogSetting,
    [Setting.DuskcordLanguage]: DuskcordLanguageSetting,
    [Setting.DuskcordUpdates]: DuskcordUpdatesSetting,
    [Setting.DuskcordConsole]: DuskcordConsoleSetting,
    [Setting.DuskcordLogFiles]: DuskcordLogFilesSetting,
    [Setting.DuskcordSaveLogs]: DuskcordSaveLogsSetting,
    [Setting.DuskcordInspector]: DuskcordInspectorSetting,
    [Setting.DuskcordModules]: DuskcordModulesSetting,
    [Setting.DuskcordModule]: DuskcordModuleSetting,
    [Setting.DuskcordLink]: DuskcordLinkSetting,
    [Setting.DuskcordPluginCards]: DuskcordPluginCardsSetting,
    [Setting.DuskcordThemeCards]: DuskcordThemeCardsSetting,
    [Setting.DuskcordLeaveVoiceOnClose]: DuskcordLeaveVoiceOnCloseSetting,
    [Setting.DuskcordTurnOffBrokenPlugins]: DuskcordTurnOffBrokenPluginsSetting,
    [Setting.DuskcordSourceRepository]: DuskcordSourceRepositorySetting,
    [Setting.DuskcordLicense]: DuskcordLicenseSetting,
    [Setting.DuskcordDiscord]: DuskcordDiscordSetting,
    [Setting.Reload]: ReloadSetting,
    [Setting.DuskcordSetupGuide]: DuskcordSetupGuideSetting,
    [Setting.DuskcordDeveloperMode]: DuskcordDeveloperModeSetting,
    [Setting.DuskcordVersion]: DuskcordVersionSetting,
    [Setting.ReactVersion]: ReactVersionSetting,
    [Setting.ReactNativeVersion]: ReactNativeVersionSetting,
    [Setting.HermesVersion]: HermesVersionSetting,
    [Setting.LoaderVersion]: LoaderVersionSetting,
})

registerSettingsSection('DUSKCORD', {
    label: 'Duskcord',
    // Only the Android loader has the network engine
    settings:
        Platform.OS === 'android'
            ? [
                  Setting.Duskcord,
                  Setting.DuskcordThemes,
                  Setting.DuskcordStyles,
                  Setting.DuskcordNetwork,
                  Setting.DuskcordLanguage,
              ]
            : [
                  Setting.Duskcord,
                  Setting.DuskcordThemes,
                  Setting.DuskcordStyles,
                  Setting.DuskcordLanguage,
              ],
})

// Discord's list keeps the texts of its rows until it renders again
onLanguageChange(refreshSettings)
