import { defineMessages } from '@duskcord/utils/intl'
import tr from './messages.tr'

export const en = {
    // Where things are in Discord's settings
    settings: 'Settings',
    pluginsPage: 'Plugins',
    networkPage: 'Network',

    title: 'Set up Duskcord',
    openAgain: (path: string) => `Open the setup guide again in ${path}`,
    skip: 'Skip',
    getStarted: 'Get started',
    skipSetup: 'Skip setup',
    back: 'Back',
    done: 'Done',
    continue: 'Continue',
    step: (index: number, total: number) => `Step ${index} of ${total}`,

    // Welcome
    themes: 'Themes',
    themesDescription: 'New colors for the whole app',
    plugins: 'Plugins',
    pluginsDescription: 'Extra features you turn on and off',
    networkHelp: 'Network help',
    networkHelpDescription: 'For networks that block Discord',
    welcome: 'Welcome to Duskcord',
    welcomeDescription: (path: string) =>
        `Set up a few things in under a minute. You can change all of it later in ${path}.`,
    whatYouCanSetUp: 'What you can set up',

    // Theme
    pickTheme: 'Pick a theme',
    pickThemeDescription: 'Themes only change colors. Tap one to try it.',
    themeNote:
        'Some places, like the chat, show new colors after a restart. You can restart at the end.',

    // Plugins
    turnOnExtras: 'Turn on extras',
    turnOnExtrasDescription:
        'Small plugins that come with Duskcord. They stay off until you turn them on.',
    findPlugins: (path: string) =>
        `Find plugins from the community in ${path}.`,

    // Network
    connectWhereBlocked: 'Connect where Discord is blocked',
    connectWhereBlockedDescription:
        'Some networks, like at school or at work, block Discord. Duskcord can try to get through by sending the start of each connection in smaller pieces, or with a decoy that only the filter gets to see.',
    goodToKnow: 'Good to know',
    onlyInsideDiscord: 'Only inside Discord',
    onlyInsideDiscordDescription:
        "It changes only Discord's own connections, inside this app. It isn't a VPN, and other apps aren't affected.",
    staysEncrypted: 'Stays encrypted',
    staysEncryptedDescription:
        "Everything stays encrypted, and Duskcord doesn't read your traffic.",
    serverNames: 'Server names',
    serverNamesDescription:
        "They're looked up at Cloudflare, Google, or AdGuard, unless the network gives the right addresses.",
    connectOnBlocked: 'Connect on networks that block Discord',
    connectOnBlockedDescription:
        'Steps in only where the direct way is blocked.',
    networkNote: (path: string) =>
        `Only turn this on where you're allowed to. You can change it at any time in ${path}.`,

    // Done
    allSet: "You're all set",
    allSetDescription: (path: string) => `Change any of this later in ${path}.`,
    yourSetup: 'Your setup',
    theme: 'Theme',
    turnedOn: (count: number) => `${count} turned on`,
    none: 'None',
    on: 'On',
    off: 'Off',
    restartNow: 'Restart now',
    restartNowDescription: 'Shows the new colors in the chat, too',
    server: 'Duskcord server',
    serverDescription: 'Help, news about updates, and new plugins.',
    joinServer: 'Join the server',
}

export const t = defineMessages(en, { tr })
