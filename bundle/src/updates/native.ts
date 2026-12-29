import {
    callNativeMethod,
    callNativeMethodSync,
} from '@duskcord/modules/native'

/**
 * Why a fetch of the update file failed:
 * - `refused`: the loader takes no address but an update file on GitHub.
 * - `too-large`: the answer is longer than an update file can be.
 * - `timeout`: no answer in time.
 * - `network`: no connection.
 * - `http`: the server answered with an error, see `status`.
 */
export type FetchFailure =
    | 'refused'
    | 'too-large'
    | 'timeout'
    | 'network'
    | 'http'

/** `missing` means that the repository has no release with an update file. */
export type FetchResult =
    | { state: 'found'; text: string }
    | { state: 'missing' }
    | { state: 'failed'; reason: FetchFailure; status?: number | null }

/** Fetches the update file with the loader, which goes around Discord's own connections. */
export function fetchUpdateFile(url: string) {
    return callNativeMethod('duskcord.updates.fetch', [url])
}

/** Opens the launcher. Returns `false` if it is not on this phone. */
export function openLauncher() {
    return callNativeMethodSync('duskcord.launcher.open', [])
}

declare module '@duskcord/modules/native' {
    interface NativeMethods {
        'duskcord.updates.fetch': [[url: string], FetchResult]
        'duskcord.launcher.open': [[], boolean]
    }
}
