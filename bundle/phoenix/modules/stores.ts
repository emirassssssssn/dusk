import { namedStore } from '../discord/flux'
import { define, esModule } from '../metro/table'
import { appWindow } from '../native/app'
import {
    isLightTheme,
    onThemeChange,
    repaintTheme,
    themeBase,
} from '../native/theme'
import { ImportTrackerId } from './core'
import { DispatcherId } from './flux'
import type { Store } from '../discord/flux'

/**
 * Discord's stores, which hold what the app knows: the user, the channels, the theme and so on.
 *
 * Phoenix keeps all of this in its Rust core, out of reach. The stores here have the right names and answer what
 * Duskcord can know. A store answers a question it can't know with nothing, so a plugin that asks goes on without
 * the answer. It does not stop.
 */

const NoList: readonly unknown[] = Object.freeze([])
const NoTable: Readonly<Record<string, unknown>> = Object.freeze({})

/**
 * What a store answers to a question it has no answer for, by the name of the method: no for `is…`, an empty list
 * for `…Array` and `…Ids`, 0 for `…Count`, an empty table for a plural such as `getGuilds`, else nothing.
 *
 * The answer is the same value at every call, as React asks a store again and again and takes a new value for a
 * change.
 */
export function emptyAnswer(name: string): unknown {
    if (/^(is|has|can|should|did|was)[A-Z]/.test(name)) return false
    if (
        /(Array|Ids|List|Keys|Values|Entries)$/.test(name) ||
        /^(keys|values|entries|getAll|filter|map)/.test(name)
    )
        return NoList
    if (/Count$/.test(name) || /^count/.test(name)) return 0
    if (
        /^get(Mutable)?[A-Z]\w*(s|Map|Dict)$/.test(name) &&
        !/(Status|Permissions|Flags|Access|Progress|Class|Address|Bounds)$/.test(
            name,
        )
    )
        return NoTable
    return undefined
}

/** Answers calls of methods that the store lacks, see {@link emptyAnswer}. */
function lenient<T extends Store>(store: T): T {
    const made = new Map<string, () => unknown>()

    return new Proxy(store, {
        get(target, name, receiver) {
            if (typeof name !== 'string' || name in target)
                return Reflect.get(target, name, receiver)
            if (
                !/^(is|has|can|should|did|was|get|use|find|count|keys|values|entries|filter|map)([A-Z]|$)/.test(
                    name,
                )
            )
                return undefined

            let method = made.get(name)
            if (!method) {
                const answer = emptyAnswer(name)
                method = () => answer
                made.set(name, method)
            }
            return method
        },
    })
}

function defineStore(store: Store) {
    const exports = esModule({ default: lenient(store) })
    return define(`${store.getName()}`, () => exports, {
        deps: () => [DispatcherId, ImportTrackerId],
    })
}

const ThemeStore = namedStore('ThemeStore', {
    /** Discord's own name of the theme, where `dark` is the one it shows as Ash. */
    get theme(): string {
        return themeBase()
    },
    get systemTheme(): string {
        return isLightTheme() ? 'light' : 'dark'
    },
    get darkSidebar() {
        return false
    },
    get isSystemThemeAvailable() {
        return true
    },
    getState() {
        return { theme: themeBase() }
    },
})

// Duskcord's themes tell this store when the colors change, see `src/themes/discord.ts`. Then everything that
// shows colors has to be drawn again, as it is when Phoenix changes its theme.
const tellThemeStore = ThemeStore.emitChange.bind(ThemeStore)
let themeChanged = false
ThemeStore.emitChange = () => {
    if (themeChanged) tellThemeStore()
    else repaintTheme()
}
onThemeChange(() => {
    themeChanged = true
    try {
        tellThemeStore()
    } finally {
        themeChanged = false
    }
})

const LocaleStore = namedStore('LocaleStore', {
    get locale(): string {
        return appWindow().locale
    },
    get systemLocale(): string {
        return appWindow().locale
    },
    getState() {
        return { locale: appWindow().locale }
    },
})

let connected = false

const GatewayConnectionStore = namedStore(
    'GatewayConnectionStore',
    {
        isConnected: () => connected,
        isTryingToConnect: () => false,
        isConnectedOrOverlay: () => connected,
        lastTimeConnectedChanged: () => 0,
    },
    () => ({
        CONNECTION_OPEN: () => void (connected = true),
        CONNECTION_RESUMED: () => void (connected = true),
        CONNECTION_CLOSED: () => void (connected = false),
    }),
)

interface User {
    id: string
    username?: string
    globalName?: string | null
    discriminator?: string
    avatar?: string | null
    bot?: boolean
}

const users = new Map<string, User>()
let currentUserId: string | undefined

const UserStore = namedStore(
    'UserStore',
    {
        getCurrentUser: () =>
            currentUserId ? users.get(currentUserId) : undefined,
        getUser: (id: string) => users.get(id),
        getUsers: () => Object.fromEntries(users),
        findByTag: () => undefined,
        filter: (test: (user: User) => boolean) =>
            [...users.values()].filter(test),
        forEach: (visit: (user: User) => void) => users.forEach(visit),
    },
    () => ({
        CONNECTION_OPEN(action) {
            const user = (action as { user?: User }).user
            if (user?.id) {
                currentUserId = user.id
                users.set(user.id, user)
            }
        },
    }),
)

for (const store of [
    ThemeStore,
    LocaleStore,
    GatewayConnectionStore,
    UserStore,
])
    defineStore(store)

const NoMap: ReadonlyMap<string, unknown> = new Map()

/** What `MessageStore.getMessages` gives for a channel: Discord's list of messages, here with none. */
const NoMessages = Object.freeze({
    _array: NoList,
    length: 0,
    ready: false,
    hasMoreBefore: false,
    hasMoreAfter: false,
    toArray: () => NoList,
    get: () => undefined,
    has: () => false,
    first: () => undefined,
    last: () => undefined,
    forEach() {},
    map: () => NoList,
    filter: () => NoList,
    find: () => undefined,
})

const NoPresences = Object.freeze({
    statuses: NoTable,
    clientStatuses: NoTable,
    activities: NoTable,
    activityMetadata: NoTable,
})

/**
 * Stores that plugins ask for and that have nothing to tell yet.
 *
 * The methods written out here are the ones whose empty answer the name alone doesn't tell, see {@link emptyAnswer}
 * for the rest.
 */
const Quiet: Record<string, Record<string, () => unknown>> = {
    ChannelStore: {
        getSortedPrivateChannels: () => NoList,
        getDMUserIds: () => NoList,
        getPrivateChannelsVersion: () => 0,
    },
    GuildStore: {},
    GuildMemberStore: {
        getMembers: () => NoList,
    },
    GuildMemberCountStore: {
        getMemberCount: () => undefined,
        getOnlineCount: () => undefined,
    },
    GuildChannelStore: {
        getChannels: () => ({ SELECTABLE: NoList, VOCAL: NoList, count: 0 }),
    },
    SortedGuildStore: {
        getGuildFolders: () => NoList,
        getFlattenedGuildIds: () => NoList,
    },
    SelectedChannelStore: {},
    SelectedGuildStore: {},
    MessageStore: {
        getMessages: () => NoMessages,
    },
    ReadStateStore: {
        getReadStatesByChannel: () => NoMap,
        getAllReadStates: () => NoList,
        getMentionCount: () => 0,
        getUnreadCount: () => 0,
        getGuildChannelUnreadState: () => ({ mentionCount: 0, unread: false }),
    },
    RelationshipStore: {
        getRelationshipType: () => 0,
        getFriendIDs: () => NoList,
        getBlockedIDs: () => NoList,
        getIgnoredIDs: () => NoList,
        getPendingCount: () => 0,
    },
    PresenceStore: {
        getState: () => NoPresences,
        getStatus: () => 'offline',
        getActivities: () => NoList,
        getClientStatus: () => undefined,
    },
    SelfPresenceStore: {
        getStatus: () => 'online',
        getActivities: () => NoList,
        getLocalPresence: () => ({
            status: 'online',
            since: 0,
            activities: NoList,
            afk: false,
        }),
    },
    LocalActivityStore: {
        getActivities: () => NoList,
    },
    UserProfileStore: {},
    PermissionStore: {
        getGuildVersion: () => 0,
        getChannelsVersion: () => 0,
    },
    VoiceStateStore: {
        getAllVoiceStates: () => NoTable,
        getVoiceStatesForChannel: () => NoTable,
        getVoiceStates: () => NoTable,
    },
    RTCConnectionStore: {
        getState: () => 'DISCONNECTED',
    },
    AudioManagerStore: {},
    MediaEngineStore: {
        getLocalVolume: () => 100,
        getInputVolume: () => 100,
        getOutputVolume: () => 100,
    },
    CallStore: {},
    TypingStore: {
        getTypingUsers: () => NoTable,
    },
    DraftStore: {
        getDraft: () => '',
    },
    EmojiStore: {},
    AuthenticationStore: {},
    MultiAccountStore: {
        getUsers: () => NoList,
        getValidUsers: () => NoList,
        getState: () => ({ users: NoList, isValidatingUsers: false }),
    },
    MultiAccountSwitchStore: {},
    UserSettingsProtoStore: {},
    UserGuildSettingsStore: {
        getMutedChannels: () => new Set<string>(),
    },
    ExperimentStore: {},
    ThreadStore: {},
    PendingReplyStore: {},
    EditMessageStore: {},
    StreamerModeStore: {},
    AccessibilityStore: {},
    ApplicationStore: {},
    SpotifyStore: {},
}

for (const name in Quiet) defineStore(namedStore(name, Quiet[name]!))
