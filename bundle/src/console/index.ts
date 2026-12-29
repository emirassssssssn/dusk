/**
 * Starts and stops the log file with its switch in the settings of Duskcord.
 *
 * Android only, as only the Android loader has the file methods. Off until the user turns it on.
 */

import { ClientInfoModule } from '@duskcord/discord/native'
import { AppState, Platform } from 'react-native'
import { BuildEnvironment, FullVersion } from '~/constants'
import { preferences } from '~/preferences'
import { formatLine, formatStamp } from './file'
import { consoleLog, logFile, setLogSwitchRead } from './state'

/** ID of the last entry that went to the file before it stopped, so a new start doesn't write it again. */
let writtenThrough = 0

function readDiscordVersion() {
    try {
        const { Version, Build } = ClientInfoModule.getConstants()
        return `Discord ${Version} (${Build})`
    } catch {
        return 'Discord'
    }
}

function header() {
    const device = Platform.constants as { Release?: string; Version?: number }
    return `--- Duskcord ${FullVersion} (${BuildEnvironment}), ${readDiscordVersion()}, Android ${device.Release} (SDK ${device.Version}). Log started ${formatStamp(Date.now())} ---\n`
}

function startFile() {
    const lines = consoleLog
        .list()
        .filter(entry => entry.id > writtenThrough && !entry.isPrivate)
        .map(formatLine)
    logFile.start(header(), lines)
}

function stopFile() {
    const entries = consoleLog.list()
    writtenThrough = entries[entries.length - 1]?.id ?? writtenThrough
    logFile.stop()
}

if (Platform.OS === 'android') {
    preferences.whenLoaded().then(() => {
        setLogSwitchRead()
        if (preferences.get('saveLogs')) startFile()
        preferences.onChange('saveLogs', enabled =>
            enabled ? startFile() : stopFile(),
        )
    })

    // Android may end the app at any time after it leaves the screen
    AppState.addEventListener('change', state => {
        if (state !== 'active') logFile.flush()
    })
}
