import { defineMessages } from '@duskcord/utils/intl'
import tr from './messages.tr'

export const en = {
    updates: 'Updates',
    updatesDescription: 'What changed, and newer versions of Duskcord',
    updatesCommand: 'Opens the Updates page of Duskcord',

    // Groups of changes
    groupNew: 'New',
    groupImproved: 'Improved',
    groupFixed: 'Fixed',

    // The window after an update
    whatsNewIn: (version: string) => `What's new in Duskcord ${version}`,
    whatsNew: "What's new in Duskcord",
    gotIt: 'Got it',
    allVersions: 'All versions',

    // The notice
    updateOut: (version: string) => `Duskcord ${version} is out`,
    updateOutBody: 'The launcher installs it. Your settings and plugins stay.',
    seeWhatsNew: "See what's new",
    later: 'Later',

    // Status
    installed: (version: string) => `Duskcord ${version} is installed`,
    upToDate: 'You have the newest version.',
    testBuild: (latest: string) =>
        `This is a test build, newer than the latest stable release ${latest}.`,
    testBuildBody:
        'The launcher brings new test builds while Test builds is on in its settings.',
    notCheckedYet: 'Not checked yet.',
    checking: 'Looking for updates...',
    lastChecked: (when: string) => `Last checked: ${when}`,
    releasedOn: (day: string) => `Released on ${day}`,
    checkNow: 'Check now',
    openLauncher: 'Open the launcher',
    howToUpdate:
        'The launcher downloads the new version, checks it and installs it over this one. Your account, settings and plugins stay.',
    noNotes: 'This release came without a list of changes.',

    // Why a check failed
    checkFailed: (reason: string) => `Couldn't look for updates. ${reason}`,
    failureNetwork: 'There is no connection to GitHub.',
    failureTimeout: 'GitHub did not answer in time.',
    failureHttp: (status: number) => `GitHub answered with error ${status}.`,
    failureInvalid: 'The answer was no update file that this version can read.',
    failureUnavailable: 'This build names no place to ask.',

    // The launcher is missing
    launcherMissingTitle: 'The launcher is not on this phone',
    launcherMissingBody:
        'The launcher installs updates. You can get it from the releases page of Duskcord.',
    openReleasesPage: 'Open the page',
    launcherFailed: (reason: string) => `Couldn't open the launcher. ${reason}`,
    close: 'Close',

    // Plugins
    plugins: 'Plugins',
    pluginUpdates: 'Plugin updates',
    pluginUpdatesCount: (count: number) =>
        count === 1 ? '1 update is waiting' : `${count} updates are waiting`,
    pluginsUpToDate: 'Every plugin is up to date',
    pluginsUnknown: 'Open to look for them',

    // History
    thisVersion: 'This version',
    earlierVersions: 'Earlier versions',
    changesCount: (count: number) =>
        count === 1 ? '1 change' : `${count} changes`,
    noChangelog: 'This version has no list of changes.',

    settings: 'Settings',
}

export const t = defineMessages(en, { tr })
