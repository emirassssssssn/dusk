import { defineMessages } from '@duskcord/utils/intl'
import tr from './messages.tr'

export const en = {
    // Why Android says the app closed
    exitSelf: 'Closed itself',
    signaled: 'Ended by the system',
    lowMemory: 'Closed by Android, low memory',
    crash: 'Crashed',
    crashNative: 'Crashed in native code',
    anr: 'Stopped responding',
    initializationFailure: 'Failed to start',
    permissionChange: 'Closed after a permission change',
    excessiveResourceUsage: 'Closed by Android, too much battery or CPU use',
    userRequested: 'Stopped by you',
    userStopped: 'Stopped from the task manager',
    dependencyDied: 'Closed with an app it depends on',
    other: 'Closed by Android',
    freezer: 'Closed by Android while frozen',
    packageStateChange: 'Closed as the app changed',
    packageUpdated: 'Closed for an update',
    unknown: 'Closed, reason unknown',

    crashedJs: 'Crashed, JavaScript error',
    restartedBy: (who: string) => `Restarted by ${who}`,
    swipedAway: 'Swiped away from recent apps',
    signal: (status: number) => `Signal ${status}`,
    whileOpen: 'while open',
    inBackground: 'in the background',
    likelyPlugin: (id: string) => `Likely cause: plugin ${id}`,
    involvedPlugin: (id: string) =>
        `Plugin ${id} ran what failed. It may not be the cause.`,
}

export const t = defineMessages(en, { tr })
