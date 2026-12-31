export const Setting = {
    // MAIN SETTINGS

    Duskcord: 'Duskcord',
    DuskcordThemes: 'DuskcordThemes',
    DuskcordThemeStore: 'DuskcordThemeStore',
    DuskcordThemeSettings: 'DuskcordThemeSettings',
    DuskcordStyles: 'DuskcordStyles',
    DuskcordNetwork: 'DuskcordNetwork',
    DuskcordCrashLog: 'DuskcordCrashLog',
    DuskcordLanguage: 'DuskcordLanguage',
    DuskcordUpdates: 'DuskcordUpdates',
    DuskcordConsole: 'DuskcordConsole',
    DuskcordLogFiles: 'DuskcordLogFiles',
    DuskcordModules: 'DuskcordModules',
    DuskcordModule: 'DuskcordModule',
    DuskcordLink: 'DuskcordLink',

    // SUBSETTINGS

    DuskcordDiscord: 'DuskcordDiscord',
    DuskcordSourceRepository: 'DuskcordSourceRepository',
    DuskcordLicense: 'DuskcordLicense',
    Reload: 'Reload',
    DuskcordSetupGuide: 'DuskcordSetupGuide',
    DuskcordDeveloperMode: 'DuskcordDeveloperMode',
    DuskcordEnterRecoveryMode: 'DuskcordEnterRecoveryMode',
    DuskcordPluginCards: 'DuskcordPluginCards',
    DuskcordThemeCards: 'DuskcordThemeCards',
    DuskcordLeaveVoiceOnClose: 'DuskcordLeaveVoiceOnClose',
    DuskcordTurnOffBrokenPlugins: 'DuskcordTurnOffBrokenPlugins',
    DuskcordSaveLogs: 'DuskcordSaveLogs',
    DuskcordInspector: 'DuskcordInspector',

    DuskcordVersion: 'DuskcordVersion',
    ReactVersion: 'ReactVersion',
    ReactNativeVersion: 'ReactNativeVersion',
    HermesVersion: 'HermesVersion',
    LoaderVersion: 'LoaderVersion',
} as const

/**
 * The names that Discord's settings know the pages by. Discord has pages of its own in the same list, such as
 * `Language`, and a name that two pages share opens Discord's page. So every name starts with Duskcord.
 */
export const RouteNames = {
    [Setting.Duskcord]: 'Duskcord',
    [Setting.DuskcordThemes]: 'Duskcord Themes',
    [Setting.DuskcordThemeStore]: 'Duskcord Theme store',
    [Setting.DuskcordThemeSettings]: 'Duskcord Theme settings',
    [Setting.DuskcordStyles]: 'Duskcord Styles',
    [Setting.DuskcordNetwork]: 'Duskcord Network',
    [Setting.DuskcordCrashLog]: 'Duskcord Crash log',
    [Setting.DuskcordLanguage]: 'Duskcord Language',
    [Setting.DuskcordUpdates]: 'Duskcord Updates',
    [Setting.DuskcordConsole]: 'Duskcord Console',
    [Setting.DuskcordLogFiles]: 'Duskcord Log files',
    [Setting.DuskcordModules]: 'Duskcord Modules',
    [Setting.DuskcordModule]: 'Duskcord Module',
    [Setting.DuskcordLink]: 'Duskcord Computer link',
} as const
