/**
 * The update check. Asks GitHub for the `update.json` of the newest release and remembers the answer.
 *
 * The app only learns that a release is out. The launcher downloads it, checks it and installs it, so nothing
 * that the file says is ever opened or run.
 */

import {
    exists,
    getConstants,
    readFile,
    writeFile,
} from '@duskcord/modules/native/fs'
import { Platform } from 'react-native'
import { createStore } from 'zustand/vanilla'
import { fetchUpdateFile } from './native'
import { parseRelease, updateFileUrl } from './release'
import { readSavedState } from './state'
import type { FetchFailure, FetchResult } from './native'
import type { ReleaseInfo } from './release'
import type { SavedState } from './state'

/**
 * Why a check failed. Next to the reasons of the fetch:
 * - `invalid`: the file is no release that this version can read.
 * - `unavailable`: this build names no repository on GitHub to ask.
 */
export type CheckFailureReason = FetchFailure | 'invalid' | 'unavailable'

export interface CheckFailure {
    reason: CheckFailureReason
    /** The answer of the server, for `http`. */
    status?: number
}

export interface UpdatesState {
    /** Whether the saved file was read. */
    isLoaded: boolean
    isChecking: boolean
    /** Why the last check failed. Gone after a check that got an answer. */
    failure?: CheckFailure
    saved: SavedState
}

/** The version of Duskcord that runs. */
export const InstalledVersion = __BUILD_VERSION__

const FetchTimeoutMs = 20_000
/** Longest update file that is read, in letters. A real one has a few thousand. */
const MaxFileLength = 256 * 1024

export const updateCheckStore = createStore<UpdatesState>(() => ({
    isLoaded: false,
    isChecking: false,
    saved: { format: 1 },
}))

const getPath = () => `${getConstants().files}/duskcord/updates.json`

let loading: Promise<void> | undefined

/** Reads the saved file once. Never rejects. */
export function loadUpdatesState() {
    loading ??= (async () => {
        let text: string | undefined
        try {
            const path = getPath()
            if (await exists(path)) text = await readFile(path)
        } catch {}

        updateCheckStore.setState({
            isLoaded: true,
            saved: readSavedState(text),
        })
    })()

    return loading
}

/** Changes what is remembered, and saves it. */
export async function saveUpdatesState(changes: Partial<SavedState>) {
    await loadUpdatesState()

    const saved = { ...updateCheckStore.getState().saved, ...changes }
    updateCheckStore.setState({ saved })

    await writeFile(getPath(), JSON.stringify(saved))
}

/** Only where the loader has no fetch of its own. */
async function fetchWithApp(url: string): Promise<FetchResult> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), FetchTimeoutMs)

    try {
        const response = await fetch(url, {
            credentials: 'omit',
            cache: 'no-store',
            signal: controller.signal,
        })

        if (response.status === 404) return { state: 'missing' }
        if (!response.ok)
            return { state: 'failed', reason: 'http', status: response.status }

        const text = await response.text()
        if (text.length > MaxFileLength)
            return { state: 'failed', reason: 'too-large' }

        return { state: 'found', text }
    } catch {
        return {
            state: 'failed',
            reason: controller.signal.aborted ? 'timeout' : 'network',
        }
    } finally {
        clearTimeout(timer)
    }
}

async function fetchRelease(): Promise<ReleaseInfo | null | CheckFailure> {
    const url = updateFileUrl(__BUILD_SOURCE_REPOSITORY_URL__)
    if (!url) return { reason: 'unavailable' }

    let result: FetchResult
    try {
        result =
            Platform.OS === 'android'
                ? await fetchUpdateFile(url)
                : await fetchWithApp(url)
    } catch {
        // The loader could not take the call at all
        return { reason: 'network' }
    }

    switch (result.state) {
        case 'missing':
            return null
        case 'failed':
            return {
                reason: result.reason,
                status: result.status ?? undefined,
            }
        case 'found':
            try {
                return parseRelease(result.text)
            } catch {
                return { reason: 'invalid' }
            }
        default:
            return { reason: 'invalid' }
    }
}

const isFailure = (
    result: ReleaseInfo | null | CheckFailure,
): result is CheckFailure => result !== null && 'reason' in result

async function check() {
    await loadUpdatesState()
    updateCheckStore.setState({ isChecking: true })

    try {
        const result = await fetchRelease()

        if (isFailure(result)) {
            updateCheckStore.setState({ failure: result })
            return false
        }

        updateCheckStore.setState({ failure: undefined })
        // The store has the answer either way. Without the file, the next start asks again.
        await saveUpdatesState({ checkedAt: Date.now(), latest: result }).catch(
            () => {},
        )
        return true
    } finally {
        updateCheckStore.setState({ isChecking: false })
    }
}

let running: Promise<boolean> | undefined

/**
 * Asks for the newest release. Calls while a check runs share its answer.
 *
 * @returns Whether the check got an answer. The store has the answer or the reason.
 */
export function checkForUpdates() {
    running ??= check().finally(() => {
        running = undefined
    })

    return running
}
