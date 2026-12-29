import { defineMessages } from '@duskcord/utils/intl'
import tr from './messages.tr'

export const en = {
    // What the commands do, as the list of commands shows it
    infoCommand: 'Shows the versions of Duskcord and Discord on this phone',
    pluginsCommand: 'Lists the plugins that are running',
    reloadCommand: 'Starts Discord again',
    settingsCommand: 'Opens the settings of Duskcord',
    crashLogCommand: 'Opens the crash log, which tells why Discord closed',
    consoleCommand: 'Opens the console, with what the app and its plugins log',

    // Options
    sendOption: 'Send it to this chat, for everyone to see',
    pageOption: 'Page to open',

    // Pages
    pluginsPage: 'Plugins',
    themesPage: 'Themes',
    networkPage: 'Network',
    languagePage: 'Language',
    crashLogPage: 'Crash log',
    consolePage: 'Console',

    // Info
    loader: 'Loader',
    system: 'System',
    device: 'Device',
    language: 'Language',
    plugins: 'Plugins',
    pluginCount: (running: number, added: number) =>
        `${running} running, ${added} of them added by you`,

    // Plugin list
    addedPlugins: (count: number) => `Plugins you added (${count})`,
    noAddedPlugins: 'No plugin that you added is running.',
    builtInPlugins: (count: number) =>
        count === 1
            ? '1 more comes with Duskcord.'
            : `${count} more come with Duskcord.`,
    andMore: (count: number) => `and ${count} more`,

    pageDidNotOpen: 'The page did not open. Try it from the settings.',
}

export const t = defineMessages(en, { tr })
