import { defineMessages } from '@duskcord/utils/intl'
import tr from './messages.tr'

export const en = {
    // Keeping a theme
    keepTheme: (name: string) => `Keep ${name}?`,
    keepVersion: (name: string) => `Keep the new version of ${name}?`,
    keepSettings: (name: string) => `Keep these settings of ${name}?`,
    keepThemeBody: (seconds: number) =>
        `If everything looks right, tap Keep. Otherwise the theme from before comes back in ${seconds} s.`,
    keepVersionBody: (seconds: number) =>
        `If everything looks right, tap Keep. Otherwise the version from before comes back in ${seconds} s.`,
    keepSettingsBody: (seconds: number) =>
        `If everything looks right, tap Keep. Otherwise the settings from before come back in ${seconds} s.`,
    keep: 'Keep',
    undo: 'Undo',
    kept: 'Theme kept',
    reverted: 'The theme from before is back',
    saveFailed: "Couldn't save the theme",

    // Themes page
    themesInRecovery:
        'Discord keeps its own colors in Recovery Mode. A theme of Duskcord that you choose here shows after a restart. Themes that you added can be chosen after a normal start.',
    discordColors: "Discord's own colors",
    discordColorsDescription:
        "The theme from Discord's appearance settings, without changes",
    discord: 'Discord',
    preview: (name: string) => `Preview of ${name}`,
    themeBy: (author: string) => `By ${author}`,
    version: (version: string) => `Version ${version}`,
    settings: 'Settings',
    copy: 'Copy',
    remove: 'Remove',
    removeTitle: (name: string) => `Remove ${name}?`,
    removeBody:
        'The theme and its settings go away. You can add it again later.',
    cancel: 'Cancel',
    copied: 'Copied the theme as text',
    hasStyles: 'This theme also changes parts of the app with styles.',
    stylesOff:
        "Styles are off, so the styles of this theme don't show. Turn them on in Styles.",
    fromRepository: (name: string) => `From ${name}`,
    fromClipboard: 'Added from the clipboard',
    fromFile: 'Added from a file',
    fromChat: 'Added from a message',
    builtIn: 'Themes of Duskcord',
    addedByYou: 'Added by you',
    noAdded:
        'Themes that you add show here. Browse the themes of your repositories, or add one as text.',
    updateBadge: (version: string) => `Update: ${version}`,
    store: 'Theme store',
    browse: 'Browse themes',
    browseDescription: 'Themes of your repositories, with a preview',
    updatesCount: (count: number) =>
        count === 1 ? '1 update' : `${count} updates`,
    updates: 'Updates',
    updateFrom: (installed: string, offered: string) =>
        `${installed} → ${offered}`,
    updateAll: 'Update all',
    updated: (name: string) => `${name} is up to date`,
    updatedCount: (count: number) => `Updated ${count} themes`,
    updateOut: (name: string) => `New version of ${name}`,
    updatesOut: (count: number) => `New versions of ${count} themes`,
    updatesOutBody: 'Open Themes to see them and update.',
    open: 'Open',
    later: 'Later',
    add: 'Add a theme',
    addFromClipboard: 'Add from clipboard',
    addFromClipboardDescription:
        "Copy the text of a theme first. Themes are only data: colors, settings, and styles. They can't run code.",
    addFromFile: 'Add from a file',
    addFromFileDescription: 'A theme saved as a JSON file on this phone',
    noTheme: 'There is no theme in the text.',
    added: (name: string) => `Added ${name}`,
    reloadApp: 'Reload app',
    reloadAppDescription:
        'Some places only change their colors when Discord starts',
    otherActions: 'More',

    // Theme store
    search: 'Search themes',
    sortBy: 'Sort by',
    sortName: 'Name',
    sortNewest: 'Newest',
    tags: 'Tags',
    allTags: 'All',
    install: 'Install',
    use: 'Use',
    update: 'Update',
    inUse: 'In use',
    replace: 'Replace',
    otherWithSameId:
        'You already added another theme with this ID, or a version of it from somewhere else. This one takes its place.',
    loading: 'Reading the themes of your repositories...',
    noThemes:
        "Your repositories have no themes yet. Repositories are under Plugins, and Duskcord's own is there from the start.",
    noMatches: 'No theme matches.',
    unsupported:
        "This Duskcord can't list the themes of repositories yet. Update Duskcord with the launcher.",
    problems: (count: number) =>
        count === 1
            ? "1 theme of your repositories can't be read"
            : `${count} themes of your repositories can't be read`,
    refreshFailed: (count: number) =>
        count === 1
            ? "1 repository couldn't be reached"
            : `${count} repositories couldn't be reached`,
    updatedOn: (date: string) => `Updated ${date}`,
    details: 'Details',
    installed: (name: string) => `Added ${name}`,
    settingsCount: (count: number) =>
        count === 1 ? '1 setting' : `${count} settings`,

    // Settings of a theme
    themeSettings: 'Theme settings',
    notOn: (name: string) => `Turn on ${name} to change its settings.`,
    turnOn: 'Turn on',
    settingsInRecovery:
        'Recovery Mode shows no theme, so its settings can only change after a normal start.',
    noSettings: 'This theme has no settings.',
    gone: 'This theme is not there anymore.',
    settingsIntro:
        'A change shows at once, and the card at the bottom keeps it. Without an answer, the settings from before come back.',

    // Theme cards in chat, in capitals like the headers of Discord's own cards
    cardHeader: 'DUSKCORD THEME',
    cardSubtitle: (version: string, author: string) =>
        author ? `Version ${version} by ${author}` : `Version ${version}`,
    cardView: 'View',
    cardFailed: (reason: string) => `Couldn't open the theme. ${reason}`,
    noLongerOffered:
        'None of your repositories that are turned on offers this theme anymore.',
}

export const t = defineMessages(en, { tr })
