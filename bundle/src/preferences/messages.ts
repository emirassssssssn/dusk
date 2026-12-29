import { defineMessages } from '@duskcord/utils/intl'
import tr from './messages.tr'

export const en = {
    checkForUpdates: 'Look for updates by itself',
    checkForUpdatesDescription:
        'Once a day, when the app starts. Asks GitHub for one small file.',

    pluginCards: 'Plugin cards in chat',
    pluginCardsDescription:
        'A link to a plugin from one of your repositories shows as a card with a button.',

    themeCards: 'Theme cards in chat',
    themeCardsDescription:
        'A theme in a code block, or a link to a theme from one of your repositories, shows as a card with a preview.',

    leaveVoiceOnClose: 'Leave voice when the app closes',
    leaveVoiceOnCloseDescription:
        'Leaves the voice channel when you swipe Discord away from the recent apps.',

    turnOffBrokenPlugins: 'Turn off plugins that break a page',
    turnOffBrokenPluginsDescription:
        'When a plugin makes a page fail, Duskcord turns it off and shows the page again.',

    saveLogs: 'Save logs to a file',
    saveLogsDescription:
        'Writes the console to a file on the phone, also the lines right before a crash. Tokens and passwords are left out.',
}

export const t = defineMessages(en, { tr })
