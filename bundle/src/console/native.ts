import {
    callNativeMethod,
    callNativeMethodSync,
} from '@duskcord/modules/native'

export interface LogFileInfo {
    name: string
    size: number
    modified: number
    /** Whether this run of the app writes to it. */
    current: boolean
}

/** Sync, so lines keep their order and none is on its way when the app closes after an error. */
export function appendLog(text: string) {
    return callNativeMethodSync('duskcord.logs.append', [text])
}

/** Newest first. */
export async function listLogFiles() {
    return (await callNativeMethod('duskcord.logs.list', [])).files
}

/** The text of a log file, or its end for a big one. Null for a file that is gone. */
export function readLogFile(name: string) {
    return callNativeMethod('duskcord.logs.read', [name])
}

export function deleteLogFile(name: string) {
    return callNativeMethod('duskcord.logs.delete', [name])
}

export function clearLogFiles() {
    return callNativeMethod('duskcord.logs.clear', [])
}

/** Saves a copy in Downloads. Returns where it went, such as `Download/Duskcord/duskcord-....txt`. */
export function exportLogFile(name: string) {
    return callNativeMethod('duskcord.logs.export', [name])
}

declare module '@duskcord/modules/native' {
    interface NativeMethods {
        'duskcord.logs.append': [[text: string], boolean]
        'duskcord.logs.list': [[], { files: LogFileInfo[] }]
        'duskcord.logs.read': [[name: string], string | null]
        'duskcord.logs.delete': [[name: string], boolean]
        'duskcord.logs.clear': [[], boolean]
        'duskcord.logs.export': [[name: string], string]
    }
}
