/**
 * The console of Duskcord: the newest logs of the app and of its plugins, in memory.
 * With the switch on, they also go to a file on the phone (Android only).
 *
 * Every text passes the filter of `./text` before it is kept, so no view, file or copy holds a token.
 * Loads at the preinit stage, so it must not import React.
 */

import { existsSync, readFileSync } from '@duskcord/modules/native/fs'
import { getErrorStack } from '@duskcord/utils/error'
import { BuildEnvironment, FullVersion } from '~/constants'
import { getPreferencesPath } from '~/preferences/path'
import { createLogBuffer } from './buffer'
import { levelOfHook } from './capture'
import { createFileSink, formatLine, formatStamp } from './file'
import { appendLog } from './native'
import { cleanText, formatArgs } from './text'
import type { LogLevel, LogSource } from './buffer'

export const MaxEntries = 3000

/** Listeners hear of new entries at most this often, so a burst of logs draws the page once. */
const NotifyDelayMs = 150

export const consoleLog = createLogBuffer({
    maxEntries: MaxEntries,
    maxChars: 1_500_000,
    // Only runs with a listener, which the start stage adds, when timers are there
    notify: run => setTimeout(run, NotifyDelayMs),
})

export const logFile = createFileSink({ append: appendLog })

export function record(
    level: LogLevel,
    source: LogSource,
    text: string,
    tag?: string,
    isPrivate?: boolean,
) {
    const entry = consoleLog.add({
        time: Date.now(),
        level,
        source,
        tag,
        text: cleanText(text),
        ...(isPrivate && { isPrivate }),
    })
    logFile.push(entry)
}

/** Records a call of React Native's `nativeLoggingHook`. */
export function recordHookLog(message: string, level: number) {
    record(levelOfHook(level), 'app', message)
}

/** Records a call of a plugin's logger. */
export function recordPluginLog(
    id: string,
    level: LogLevel,
    args: unknown[],
    isPrivate = false,
) {
    record(level, 'plugin', formatArgs(args), id, isPrivate)
}

/** Whether the start stage read the switch of the log file. Before that, a crash reads it on its own. */
let isSwitchRead = false

export function setLogSwitchRead() {
    isSwitchRead = true
}

/** Records an error that closes the app, and writes what waits for the file before the app is gone. */
export function recordFatalError(error: unknown) {
    try {
        record('error', 'crash', describeFatalError(error))
    } finally {
        startForEarlyCrash()
        logFile.flush()
    }
}

function describeFatalError(error: unknown) {
    try {
        return getErrorStack(error)
    } catch {
        try {
            return String(error)
        } catch {
            return 'Unknown error'
        }
    }
}

/**
 * Starts the file for a crash that comes before the start stage read the switch, such as one of a plugin
 * at preinit. Reads the switch from the file of the preferences, which have not loaded yet.
 */
function startForEarlyCrash() {
    if (isSwitchRead || logFile.state.kind !== 'off') return

    try {
        const path = getPreferencesPath()
        if (!existsSync(path)) return

        const saved = JSON.parse(readFileSync(path)) as { saveLogs?: unknown }
        if (saved?.saveLogs !== true) return

        logFile.start(
            `--- Duskcord ${FullVersion} (${BuildEnvironment}). Log started ${formatStamp(Date.now())}, at an error while the app started ---\n`,
            consoleLog
                .list()
                .filter(entry => !entry.isPrivate)
                .map(formatLine),
        )
    } catch {}
}
