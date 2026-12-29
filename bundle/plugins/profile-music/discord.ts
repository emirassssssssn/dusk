import { DispatcherModuleId } from '@duskcord/discord/common/flux'
import { Stores } from '@duskcord/discord/flux'
import { lookupModuleWithImportedPath } from '@duskcord/discord/utils/modules/finders'
import { lookupModule, lookupModules } from '@duskcord/modules/finders'
import { withDependencies, withProps } from '@duskcord/modules/finders/filters'
import { useMemo, useSyncExternalStore } from 'react'
import { NativeModules, TurboModuleRegistry } from 'react-native'
import { isSoundManager } from './player'
import { cleanText, isSpotifyId, Limits } from './song'
import { getActivityCover } from './sources/spotify'
import type { SoundManager } from './player'

/**
 * The parts of Discord that the plugin uses.
 *
 * It reads profiles from Discord's own lists, and asks Discord itself to save
 * "About Me". Sound files on Discord are in `hosting.ts`, which hands its
 * requests to the part of Discord that sends them. So the plugin never reads
 * a token.
 */

interface ChangingStore {
    addChangeListener(listener: () => void): void
    removeChangeListener(listener: () => void): void
    addReactChangeListener?(listener: () => void): void
    removeReactChangeListener?(listener: () => void): void
}

interface Profile {
    bio?: unknown
    /** Set if Discord couldn't load the profile. Its text is empty then. */
    fetchError?: unknown
    profileFetchFailed?: unknown
}

interface ProfileStore extends ChangingStore {
    getUserProfile(userId: string): Profile | null | undefined
}

interface User {
    id?: unknown
    bot?: unknown
}

interface UserStore extends ChangingStore {
    getCurrentUser(): User | null | undefined
    getUser(userId: string): User | null | undefined
}

interface Activity {
    type?: unknown
    name?: unknown
    sync_id?: unknown
    details?: unknown
    state?: unknown
    assets?: { large_image?: unknown } | null
}

interface PresenceStore extends ChangingStore {
    getActivities(userId: string): readonly (Activity | null)[] | undefined
}

/// STORES
// Discord can load them later than the plugin, so they are read each time

const getStore = <T>(name: string) =>
    (Stores as Record<string, unknown>)[name] as T | undefined

function subscribeTo(name: string) {
    return (listener: () => void) => {
        const store = getStore<ChangingStore>(name)
        if (!store) return () => {}

        const add = store.addReactChangeListener ?? store.addChangeListener
        const remove =
            store.removeReactChangeListener ?? store.removeChangeListener
        add.call(store, listener)
        return () => remove.call(store, listener)
    }
}

export function getCurrentUserId() {
    try {
        const id = getStore<UserStore>('UserStore')?.getCurrentUser()?.id
        return typeof id === 'string' ? id : undefined
    } catch {}
}

export function isBot(userId: string) {
    try {
        return getStore<UserStore>('UserStore')?.getUser(userId)?.bot === true
    } catch {
        return false
    }
}

/**
 * What Discord keeps of a profile. Nothing until it has loaded it.
 *
 * Discord makes a new one each time it loads the profile.
 */
export function getProfile(userId: string) {
    try {
        return (
            getStore<ProfileStore>('UserProfileStore')?.getUserProfile(
                userId,
            ) ?? undefined
        )
    } catch {}
}

/** "About Me" of a user, once Discord has loaded their profile. */
export function getBio(userId: string) {
    const profile = getProfile(userId)
    if (!profile || profile.fetchError || profile.profileFetchFailed) return
    return typeof profile.bio === 'string' ? profile.bio : undefined
}

const subscribeToProfiles = subscribeTo('UserProfileStore')

export const useBio = (userId: string) =>
    useSyncExternalStore(subscribeToProfiles, () => getBio(userId))

/** Such as `tr` or `en-GB`. */
export function getLocale() {
    try {
        const locale = getStore<{ locale?: unknown }>('LocaleStore')?.locale
        return typeof locale === 'string' ? locale : undefined
    } catch {}
}

/// SPOTIFY

/** The song that Discord shows as "Listening to Spotify". */
export interface Listening {
    id: string
    title: string
    artist: string
    cover?: string
}

function readListening(activity: Activity | null): Listening | undefined {
    if (activity?.type !== 2 || activity.name !== 'Spotify') return
    if (!isSpotifyId(activity.sync_id)) return

    const title = cleanText(activity.details, Limits.title)
    if (!title) return
    return {
        id: activity.sync_id,
        title,
        // Discord puts a semicolon between the artists
        artist: cleanText(
            typeof activity.state === 'string'
                ? activity.state.replace(/;\s*/g, ', ')
                : '',
            Limits.artist,
        ),
        cover: getActivityCover(activity.assets?.large_image),
    }
}

export function getListening(): Listening | undefined {
    try {
        const userId = getCurrentUserId()
        if (!userId) return
        const activities =
            getStore<PresenceStore>('PresenceStore')?.getActivities(userId)
        if (!Array.isArray(activities)) return

        for (const activity of activities) {
            const listening = readListening(activity)
            if (listening) return listening
        }
    } catch {}
}

const subscribeToPresences = subscribeTo('PresenceStore')

/** Follows the song. Discord tells about every change of everyone's status. */
export function useListening() {
    const id = useSyncExternalStore(
        subscribeToPresences,
        () => getListening()?.id,
    )
    return useMemo(() => getListening(), [id])
}

/// SOUND

/** The part of Discord's Android app that plays its sounds. */
export function getSoundManager(): SoundManager | undefined {
    for (const read of [
        () => TurboModuleRegistry.get('DCDSoundManager'),
        () => NativeModules.DCDSoundManager,
    ])
        try {
            const sound: unknown = read()
            if (isSoundManager(sound)) return sound
        } catch {}
}

/// PROFILE ACTIONS

/** What Discord answers when it saves a profile. Failures come the same way. */
export interface SaveAnswer {
    ok?: unknown
    status?: unknown
    body?: { bio?: unknown; message?: unknown } | null
}

type SaveProfile = (changes: { bio: string }) => Promise<SaveAnswer | undefined>
type FetchProfile = (userId: string) => Promise<unknown>

const Paths = {
    save: 'modules/user_profile/UserProfileActionCreators.tsx',
    users: 'actions/UserActionCreators.tsx',
}

interface SaveModule {
    saveProfileChanges?: SaveProfile
    resetPendingProfileChanges?: unknown
}

const readSave = (exports: SaveModule | undefined) =>
    typeof exports?.saveProfileChanges === 'function'
        ? exports.saveProfileChanges
        : undefined

/** The number of the part of Discord that holds its list of users. */
function getUserStoreId() {
    const store = getStore<object>('UserStore')
    let first: number | undefined

    const filter = withProps<{
        default?: unknown
        getCurrentUser?: unknown
        getUser?: unknown
    }>('getCurrentUser', 'getUser')
    for (const [exports, id] of lookupModules(filter)) {
        if (exports === store || exports?.default === store) return id
        first ??= id
    }
    return first
}

/**
 * Discord loads the part that saves profiles when someone opens its editor.
 * Until then it is found by what it needs: sixteen other parts, with the list
 * of users second, its own neighbor ninth, and the dispatcher eleventh.
 */
function findSaveBySignature() {
    const usersId = getUserStoreId()
    if (usersId === undefined || DispatcherModuleId === undefined) return

    const any = null
    const filter = withDependencies<SaveModule | undefined>([
        any,
        usersId,
        any,
        any,
        any,
        any,
        any,
        any,
        withDependencies.relative(1),
        any,
        DispatcherModuleId,
        any,
        any,
        any,
        any,
        2,
    ])
    for (const [exports] of lookupModules(filter)) {
        const save = readSave(exports)
        if (save) return save
    }
}

let saveProfile: SaveProfile | undefined

/** Discord's own way to save "About Me". Nothing if this version hides it. */
export function getSaveProfile() {
    if (saveProfile) return saveProfile

    const finders = [
        () =>
            readSave(
                lookupModule(
                    withProps<SaveModule>(
                        'saveProfileChanges',
                        'resetPendingProfileChanges',
                    ),
                )[0],
            ),
        () => readSave(lookupModuleWithImportedPath<SaveModule>(Paths.save)[0]),
        findSaveBySignature,
    ]
    for (const find of finders)
        try {
            const found = find()
            if (found) return (saveProfile = found)
        } catch {}
}

interface UsersModule {
    fetchProfile?: FetchProfile
    fetchCurrentUser?: unknown
}

const readFetch = (exports: UsersModule | undefined) =>
    typeof exports?.fetchProfile === 'function'
        ? exports.fetchProfile
        : undefined

let fetchProfile: FetchProfile | undefined

/** Asks Discord to load a profile again. It throws if that fails. */
export function getFetchProfile() {
    if (fetchProfile) return fetchProfile

    const finders = [
        () =>
            readFetch(
                lookupModule(
                    withProps<UsersModule>('fetchProfile', 'fetchCurrentUser'),
                )[0],
            ),
        () =>
            readFetch(
                lookupModuleWithImportedPath<UsersModule>(Paths.users)[0],
            ),
    ]
    for (const find of finders)
        try {
            const found = find()
            if (found) return (fetchProfile = found)
        } catch {}
}

/** For tests, and for a plugin that starts again. */
export function forgetDiscord() {
    saveProfile = undefined
    fetchProfile = undefined
}
