import { defineMessages } from '@duskcord/utils/intl'
import tr from './messages.tr'

/** The ending of an English word after a count. */
const s = (count: number) => (count === 1 ? '' : 's')

export const en = {
    // Shared
    cancel: 'Cancel',
    continue: 'Continue',
    gotIt: 'Got it',
    install: 'Install',
    uninstall: 'Uninstall',
    uninstallUpdates: 'Uninstall updates',
    disable: 'Disable',
    restart: 'Restart',
    remove: 'Remove',
    refresh: 'Refresh',
    reload: 'Reload',
    advanced: 'Advanced',
    updates: 'Updates',
    repository: 'Repository',
    channels: 'Channels',
    versions: 'Versions',
    copied: 'Copied to clipboard',
    checkingForUpdates: 'Checking for updates...',
    filterAndSort: 'Filter & Sort',
    sortBy: 'Sort by',
    reverseResults: 'Reverse results',
    installTitle: (name: string) => `Install ${name}?`,
    downloading: (name: string, version: string) =>
        `Downloading ${name} ${version}`,
    downloadProgress: (
        received: string,
        total: string,
        index: number,
        count: number,
    ) => `${received} / ${total} (${index} of ${count})`,
    upToVersion: (version: string) => `Up to v${version}`,
    upToVersionInline: (version: string) => `up to v${version}`,

    // Rows of the settings
    plugins: 'Plugins',
    enabledCount: (count: number, recovery: boolean) =>
        `${count} enabled${recovery ? ' (recovery)' : ''}`,
    browsePlugins: 'Browse Plugins',
    pluginUpdates: 'Plugin Updates',

    // Toasts after an install or an update
    updateCheckFailed: 'Failed to check for plugin updates',
    updatedReloadToApply: (name: string, version: string) =>
        `Updated ${name} ${version}, reload to apply`,
    updatedPlugin: (name: string) => `Updated ${name}`,
    installedPlugin: (name: string) => `Installed ${name}`,

    // Plugins page
    filterEnabled: 'Enabled',
    filterDisabled: 'Disabled',
    filterHasErrors: 'Has Errors',
    filterPendingReload: 'Pending Reload',
    filterPendingUpdate: 'Pending Update',
    filterConfigurable: 'Configurable',
    filterConfigurableDescription:
        'Can be toggled or have settings that can be configured.',
    filterInternal: 'Internal',
    filterInternalDescription: 'Included with Duskcord.',
    sortName: 'Name',
    sortEnabledFirst: 'Enabled first',
    browsePluginsLabel: 'Browse plugins',
    recoveryMode: 'Recovery Mode',
    recoveryModeDescription:
        "You are now running with default plugins. Additional plugins can't be started in Recovery Mode.\n\nDisable or uninstall plugins that might be causing issues, then reload the app to exit Recovery Mode.",
    exitRecoveryMode: 'Exit Recovery Mode',
    reloadToApply: 'Reload to apply changes',
    pendingChanges: (updates: number, reloads: number) => {
        const parts: string[] = []
        if (updates) parts.push(`${updates} plugin update${s(updates)}`)
        if (reloads) parts.push(`${reloads} plugin change${s(reloads)}`)
        return `${parts.join(' and ')} will apply after a reload.`
    },
    reloadNow: 'Reload now',
    noPluginsFound: 'No plugins found. Try changing your query or filters.',

    // Browse page
    noPluginsAvailable:
        'No plugins available.\nYou probably reached the end of the list, somehow!',
    sortNameAZ: 'Name (A-Z)',
    sortSizeSmallest: 'Size (smallest first)',
    sortNewest: 'Newest first',
    filterByRepositories: 'Filter by Repositories',
    source: 'Source',
    allTags: 'All',
    screenshots: 'Screenshots',
    screenshotOf: (name: string, number: number) =>
        `Screenshot ${number} of ${name}`,

    // Filter and sort sheet
    filterBy: 'Filter by',
    matchAll: 'Match all',
    matchAllDescription: 'Plugins must match all selected filters to show up.',

    // Advanced page
    moveUp: 'Move up',
    moveDown: 'Move down',
    copyUrl: 'Copy URL',
    refreshSomeFailed: 'Failed to refresh some repositories...',
    checkFailed: 'Failed to check for updates...',
    allUpToDate: 'All plugins up to date!',
    lastChecked: (date: string) => `Last checked: ${date}`,
    repositoryUrl: 'Repository URL',
    addRepository: 'Add repository',
    repositories: 'Repositories',
    updatesPausedFor: (count: number) =>
        `Updates are paused for ${count} plugin${s(count)}.`,
    autoUpdate: 'Update plugins automatically',
    autoUpdateDescription:
        'Check repositories and apply plugin updates after startup.',
    skipMetered: 'Skip on metered networks',
    skipMeteredDescription: 'Skip automatic updates on metered connections.',
    checkForUpdates: 'Check for updates',
    viewUpdates: 'View updates',
    updatesAvailable: (count: number) => `${count} update${s(count)} available`,
    installFromFile: 'Install from file',
    restoreDefaultRepository: 'Restore default repository',
    nothingToRestore: 'Nothing to restore',

    // Updates page
    updatePlugin: (name: string) => `Update ${name}`,
    updatedPlugins: (count: number) =>
        `Updated ${count} plugin${s(count)}. Reload to apply.`,
    reloadToUpdate: 'Reload to update',
    pendingUpdatesApply: (count: number) =>
        `${count} plugin update${s(count)} will apply after reload.`,
    noUpdates: 'No updates',
    noUpdatesDescription:
        'Check back later as our developers push more exciting updates!',
    goBack: 'Go back',
    updatesSelected: (selected: number, total: number) =>
        `${selected} of ${total} update${s(total)} selected`,
    togglesUpdating: 'Toggles updating this plugin',
    updatePlugins: (count: number) => `Update ${count} plugin${s(count)}`,

    // Notes of an update, and why a plugin can't be installed or updated
    issueBreaks: (
        dependent: string,
        name: string,
        range: string,
        fixable: boolean,
    ) =>
        `Breaks ${dependent}, which needs ${name} ${range}.${fixable ? ' Select its update to fix this.' : ''}`,
    issueConflict: (
        dependent: string,
        dependentVersion: string,
        name: string,
        range: string,
        version: string,
    ) =>
        `${dependent} v${dependentVersion} needs ${name} ${range}, but gets v${version}.`,
    issuePaused: (name: string, installed: string | null, range: string) =>
        `${name} is paused at v${installed}, but ${range} is needed. Resume its updates first.`,
    issueNoVersion: (name: string, range: string) =>
        `No version of ${name} matching ${range} is available`,
    issueSkipsOptional: (name: string, problem: string) =>
        `Skips optional ${name}. ${problem}`,
    issueVersionUnavailable: (version: string) =>
        `Version ${version} is not available`,
    issueUnavailable: 'Not available from its repository',
    issueHeld: (version: string) =>
        `Updates are paused at v${version}. Turn on "Allow updates" to update.`,
    issueDowngrade: (from: string, to: string) =>
        `Downgrades from v${from} to v${to}`,
    issueUpToDate: 'Already up to date',
    noteChannelFallback: (
        channelVersion: string,
        channel: string,
        available: string,
    ) =>
        `v${channelVersion} on ${channel} can't be used with your setup, so this updates to v${available}.`,
    noteAlsoUpdates: (name: string, version: string) =>
        `Also updates ${name} to v${version}.`,
    noteAlsoInstalls: (name: string, version: string) =>
        `Also installs ${name} v${version}.`,

    // Installing from a repository
    pausedToStayNote: (version: string) =>
        `Updates will be paused to stay on v${version}. Pick a channel or turn on "Allow updates" to receive updates again.`,
    nothingToInstall: 'Plugins already installed, or no versions compatible.',
    installCountTitle: (count: number) => `Install ${count} plugins?`,
    requiresExtra: (name: string) => `${name} requires extra plugins.`,
    requiresExtraOptional: (name: string) =>
        `${name} requires extra plugins. Uncheck any optional ones you don't need.`,
    channelVersionFallback: (
        name: string,
        channelVersion: string,
        version: string,
    ) =>
        `${name} v${channelVersion} doesn't work with your setup, so v${version} will be installed instead.`,
    versionFor: (range: string, name: string) => `${range} for ${name}`,
    needsVersions: (versions: string) => `Needs ${versions}`,
    backToPlugins: 'Back to plugins',
    sourceFor: (name: string) => `Source for ${name}`,
    noCompatibleVersion: 'No compatible version',
    togglesInstalling: 'Toggles installing this plugin',

    // Installing from a file
    replacesInstalled: (version: string) =>
        `This replaces the installed version ${version}. The update applies after a reload.`,
    installFailedTitle: 'Plugin install failed',
    copyDetails: 'Copy details',

    // Plugin card
    statusPendingReload: 'This plugin requires a reload to apply changes.',
    statusPendingUpdate: 'This plugin requires a reload to apply an update.',
    statusUpdatesPaused: 'Updates are paused for this plugin.',
    statusError: 'This plugin has an error.',
    statusStopped: 'This plugin is stopped.',
    statusFromComputer: 'This plugin runs from a computer.',
    fromComputer:
        'This plugin runs from code on a computer, over the computer link. It ends when the link ends, and turning it off ends it now. Its settings stay on the phone.',
    fromComputerReplaced:
        'This plugin runs from code on a computer, over the computer link, in the place of the installed plugin. That one comes back as it was when the link ends. Turning this off turns off the installed plugin too.',
    byAuthor: 'by {author}',
    showsContacts: 'Shows contacts of the author and contributors',
    contributors: (count: number) => `${count} contributor${s(count)}`,
    changeVersionOf: (name: string) => `Change version of ${name}`,
    changeRepositoryOf: (name: string) => `Change repository of ${name}`,
    opensOptions: 'Opens plugin options',
    opensInstallOptions: 'Opens install options',
    longPressInstallOptions: 'Long press for install options',

    // Tooltips of a plugin card
    tooltipStart: 'Plugin must be started first',
    tooltipEssential: 'Plugin needed for Duskcord to function properly',
    tooltipPendingUpdate: 'Plugin has a pending update, reload to apply it',
    tooltipControlBlocked:
        'Plugin is pending a reload, or is currently being started/stopped',

    // Contributors sheet
    contributorsOf: (name: string) => `Contributors of ${name}`,
    noContactInformation: 'No contact information.',
    contactsFor: (name: string) => `Contacts for ${name}`,
    profileFailed: 'Could not open user profile',

    // Plugin options sheet
    errors: 'Errors',
    errorsCount: (count: number) => `${count} errors. Tap to copy.`,
    status: 'Status',
    flags: 'Flags',
    internalFlags: 'Internal Flags',
    dependencies: 'Dependencies',
    dependsOnCount: (name: string, count: number) =>
        `${name} depends on ${count} other plugins`,
    dependenciesOf: (name: string) => `Dependencies of ${name}`,
    unsatisfiedDependenciesOf: (name: string) =>
        `Unsatisfied dependencies of ${name}`,
    dependents: 'Dependents',
    dependentsCount: (count: number, name: string) =>
        `${count} other plugins depend on ${name}`,
    dependentsOf: (name: string) => `Dependents of ${name}`,
    allowUpdates: 'Allow updates',
    allowUpdatesWarning: (name: string) =>
        `Other plugins won't be able to update if they need a newer version of ${name}`,
    settings: 'Settings',
    stop: 'Stop',
    start: 'Start',
    clearData: 'Clear Data',
    builtIn: 'Built-in',
    sideloaded: 'Sideloaded',
    versionAfterReload: (running: string, installed: string) =>
        `v${running} → v${installed} after reload`,
    versionUpdatePending: (running: string) =>
        `v${running} (update pending reload)`,

    // Dependencies and dependents sheet
    dependencyRequirement: (version: string, optional: boolean) =>
        `(${version} ${optional ? 'optional' : 'required'})`,
    notInstalledRequirement: (id: string, requirement: string) =>
        `${id} (not installed) ${requirement}`,

    // Repository, channel and version pickers
    channel: 'Channel',
    version: 'Version',
    channelExact: (channel: string) => `${channel} (exact)`,
    selectRepository: 'Select repository',
    repositoriesServing: (name: string) => `Repositories serving ${name}`,
    noRepositoriesServe: 'No repositories serve this plugin',
    noRepositoriesServeDescription:
        'Add a repository that serves it, or refresh to check again.',
    selectChannelOrVersion: 'Select a channel or version',
    noChannels: 'No channels in this repository.',
    noVersions: 'No versions in this repository.',
    noLongerServed: 'This repository no longer serves this plugin.',
    breaksPlugins: (names: string) => `Breaks ${names}`,
    newestCompatible: 'Newest compatible',
    newestCompatibleDescription:
        'Installs the newest version of the channel that works with your setup. Updates install automatically as the channel moves.',
    followChannel: 'Follow a channel',
    followChannelDescription:
        'Installs exactly what the channel points to. Updates install automatically as the channel moves.',
    stayOnVersion: 'Stay on a version',
    stayOnVersionDescription: 'Pauses updates for this plugin.',

    // Alerts
    clearDataTitle: 'Clear plugin data?',
    clearDataDescription:
        'All data, including files and settings for {name} will be deleted',
    clear: 'Clear',
    uninstallTitle: (name: string) => `Uninstall ${name}?`,
    uninstallDescription:
        '{name} and all of its data will be removed. This cannot be undone.',
    uninstallUpdatesTitle: (name: string) => `Uninstall updates for ${name}?`,
    uninstallUpdatesDescription:
        'The built-in version of {name} will be restored. All of its data will be removed. This cannot be undone.',
    uninstallPendingReload:
        'This plugin is pending a reload. Uninstalling now may leave unintended side effects.',
    uninstallDisables: (name: string) =>
        `These plugins need ${name}, so they will be disabled:`,
    removeRepositoryTitle: 'Remove repository?',
    removeRepositoryDescription: '{name} will be removed.',
    needsOthersTitle: 'Plugin needs other plugins',
    needsOthersDescription: (count: number) =>
        `Plugin {name} depends on ${count} other plugins to function. Continuing will also enable these plugins:`,
    enableAll: 'Enable all',
    missingDependenciesTitle: 'Plugin has missing dependencies',
    missingDependenciesDescription:
        'Plugin {name} requires plugins that are not installed. Install them from your repositories to enable it.',
    requiresVersion: (range: string) => `Requires version ${range}`,
    searchForPlugins: 'Search for plugins',
    inUseTitle: 'Plugin currently in use',
    inUseDescription: 'Other plugins are currently using {name}.',
    inUseRequired: 'Plugins that need it will be disabled.',
    inUseOptional:
        'Select which plugins to keep running. They will restart without this plugin.',
    keepRunning: 'Keep running',
    togglesOption: (label: string) => `Toggles "${label}"`,
    disableUnusedTitle: 'Disable unused plugins?',
    disableUnusedDescription:
        'These plugins were enabled for {name}, and no other plugin uses them now. Select which plugins to disable.',
    keepAll: 'Keep all',
    restartForFeaturesTitle: 'Restart plugins for features?',
    restartForFeaturesDescription:
        'These plugins started while {name} was unavailable. You may receive new features if you restart them now.',
    noThanks: 'No thanks',
    reloadRequired: 'Reload Required',
    reloadRequiredDescription:
        'The following plugins require a reload to apply changes:',
    notNow: 'Not now',
    failedToStartTitle: 'Plugins failed to start',
    failedToStartDescription:
        'The following plugins encountered errors while starting:',
    viewFailedPlugins: 'View failed plugins',
}

export const t = defineMessages(en, { tr })
