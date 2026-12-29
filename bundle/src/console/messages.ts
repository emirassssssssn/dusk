import { defineMessages } from '@duskcord/utils/intl'
import tr from './messages.tr'

export const en = {
    // Rows of the Duskcord page
    console: 'Console',
    consoleDescription: 'What the app and its plugins log',
    logFiles: 'Log files',
    logFilesDescription: 'Saved logs, to read or to save to Downloads',

    // Console page
    all: 'All',
    errors: 'Errors',
    warnings: 'Warnings',
    info: 'Info',
    debug: 'Debug',
    withCount: (label: string, count: number) => `${label} (${count})`,
    privacy:
        'Tokens, passwords, keys and e-mail addresses are hidden. Read a log before you share it, as it can still hold names and messages.',
    nothingLogged: 'Nothing logged yet.',
    noMatch: 'No line matches.',
    paused: (count: number) =>
        count === 1
            ? 'Paused. 1 new line waits.'
            : `Paused. ${count} new lines wait.`,
    pause: 'Pause',
    resume: 'Resume',
    more: 'More',
    copyShown: 'Copy the lines shown',
    copyShownDescription: 'With times and levels, for a bug report',
    clearConsole: 'Clear the console',
    clearConsoleDescription: 'The log file keeps its lines',
    crash: 'Crash',
    levelError: 'Error',
    levelWarning: 'Warning',
    levelInfo: 'Info',
    levelDebug: 'Debug',
    entryTitle: (level: string, time: string) => `${level} at ${time}`,
    copied: 'Copied to clipboard',
    copiedNewest: (count: number) =>
        `Copied the newest ${count} lines, as the clipboard takes only so much`,
    copy: 'Copy',
    close: 'Close',
    fileFailed: (reason: string) =>
        `Writing the log file stopped (${reason}). To try again, turn Save logs to a file off and on.`,

    // Log files page
    logFilesIntro:
        'Duskcord writes them while "Save logs to a file" is on. Each start of the app makes a new file. The newest 10 files stay, up to 10 MB in all.',
    switchIsOff:
        'The switch is off, so nothing new is written. Turn on "Save logs to a file" in the settings of Duskcord.',
    loading: 'Loading...',
    noLogFiles: 'No log files yet.',
    files: 'Files',
    beingWritten: 'Being written now',
    fileDetails: (size: string, time: string) => `${size}, last line ${time}`,
    view: 'Read',
    saveToDownloads: 'Save to Downloads',
    saveToDownloadsDescription:
        'As a text file that you can send or open on a computer',
    copyFile: 'Copy',
    deleteFile: 'Delete',
    deleteAll: 'Delete all log files',
    deleteAllTitle: 'Delete all log files?',
    deleteAllDescription:
        'The files are gone for good. The console in the app keeps its lines.',
    delete: 'Delete',
    cancel: 'Cancel',
    refresh: 'Refresh',
    savedTo: (path: string) => `Saved to ${path}`,
    saveFailed: (reason: string) => `Couldn't save the file. ${reason}`,
    actionFailed: (reason: string) => `That didn't work. ${reason}`,
    storagePermission:
        'Saving needs the storage permission. Allow it in the settings of Android: Apps, this app, Permissions.',
    fileGone: 'The file is gone.',
    shownEnd:
        'This is the end of a big file. Save it to Downloads to get all of it.',
    copiedEnd:
        'Copied the end of the file, as the clipboard takes only so much',
}

export const t = defineMessages(en, { tr })
