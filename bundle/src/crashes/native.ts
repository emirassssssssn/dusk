import {
    callNativeMethod,
    callNativeMethodSync,
} from '@duskcord/modules/native'

/** `java` for exceptions, `js` for fatal JavaScript errors, `exit` for code that closed the app. */
export type CrashKind = 'java' | 'js' | 'exit'

export interface CrashRecord {
    kind: CrashKind
    time: number
    pid: number
    thread: string | null
    /** Class of the exception, name of the error, or how the app was closed. */
    type: string
    message: string
    stack: string
    duskcord: string
    discord: string | null
    android: string
    /** External plugins that ran, as `id version`. */
    plugins: string[]
}

/** `ApplicationExitInfo.REASON_*`, by name. */
export type ExitReason =
    | 'unknown'
    | 'exit-self'
    | 'signaled'
    | 'low-memory'
    | 'crash'
    | 'crash-native'
    | 'anr'
    | 'initialization-failure'
    | 'permission-change'
    | 'excessive-resource-usage'
    | 'user-requested'
    | 'user-stopped'
    | 'dependency-died'
    | 'other'
    | 'freezer'
    | 'package-state-change'
    | 'package-updated'

/** Why Android says that the app closed. */
export interface ExitRecord {
    reason: ExitReason
    time: number
    pid: number
    /** `RunningAppProcessInfo.IMPORTANCE_*` when the app closed. */
    importance: number
    /** Exit code, or signal for `signaled`. */
    status: number
    description: string | null
    pssKb: number
    rssKb: number
    /** Start of the main thread's trace, for `anr`. */
    trace: string | null
}

export interface CrashList {
    /** Newest first. */
    records: CrashRecord[]
    /** Newest first. */
    exits: ExitRecord[]
    /** Android tells why the app closed from Android 11. */
    exitsSupported: boolean
    clearedAt: number | null
}

export function getCrashes() {
    return callNativeMethod('duskcord.crashes.list', [])
}

export function clearCrashes() {
    return callNativeMethod('duskcord.crashes.clear', [])
}

/** Sync, as the app closes right after a fatal error. */
export function recordCrash(
    type: string,
    message: string,
    stack: string,
    plugins: string[],
) {
    return callNativeMethodSync('duskcord.crashes.record', [
        type,
        message,
        stack,
        plugins,
    ])
}

declare module '@duskcord/modules/native' {
    interface NativeMethods {
        'duskcord.crashes.record': [
            [type: string, message: string, stack: string, plugins: string[]],
            boolean,
        ]
        'duskcord.crashes.list': [[], CrashList]
        'duskcord.crashes.clear': [[], boolean]
    }
}
