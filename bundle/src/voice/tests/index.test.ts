import { beforeEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({
    os: 'android',
    /** Whether the switch is on when the app starts. */
    isOn: false,
    /** What the loader answers. `Error` stands for a loader without the method. */
    canSee: true as boolean | Error,
    nativeCalls: [] as [name: string, args: unknown[]][],
    /** Whether this React Native has device events. */
    hasEvents: true,
    /** Listeners for device events, with the count of the loader's calls when each one came. */
    events: new Map<string, { listener: () => unknown; nativeCalls: number }>(),
    notices: [] as { id: string; kind: string; title: string }[],
    listeners: [] as ((enabled: boolean) => void)[],
    channel: null as string | null,
    hasStore: true,
    hasActions: true,
    selected: [] as unknown[],
}))

vi.mock('react-native', () => ({
    Platform: {
        get OS() {
            return state.os
        },
    },
    get DeviceEventEmitter() {
        if (!state.hasEvents) return undefined

        return {
            addListener(name: string, listener: () => unknown) {
                state.events.set(name, {
                    listener,
                    nativeCalls: state.nativeCalls.length,
                })
            },
        }
    },
}))

vi.mock('@duskcord/modules/native', () => ({
    async callNativeMethod(name: string, args: unknown[]) {
        state.nativeCalls.push([name, args])
        if (state.canSee instanceof Error) throw state.canSee
        return state.canSee
    },
}))

vi.mock('@duskcord/ui', () => ({
    showNotice(notice: { id: string; kind: string; title: string }) {
        state.notices.push(notice)
    },
}))

vi.mock('@duskcord/discord/flux', () => ({
    Stores: {
        get SelectedChannelStore() {
            return state.hasStore
                ? { getVoiceChannelId: () => state.channel }
                : undefined
        },
    },
}))

vi.mock('@duskcord/discord/utils/modules/finders', () => ({
    lookupModuleWithImportedPath(path: string) {
        if (
            !state.hasActions ||
            path !== 'actions/SelectedChannelActionCreators.tsx'
        )
            return []

        return [
            {
                default: {
                    selectVoiceChannel(channelId: unknown) {
                        state.selected.push(channelId)
                        state.channel = null
                    },
                },
            },
            1,
        ]
    },
}))

// The tests have no `~` paths, so a stand-in for the switches of Duskcord
vi.mock('~/preferences', () => ({
    preferences: {
        whenLoaded: () => Promise.resolve(),
        get: () => state.isOn,
        onChange(_: string, listener: (enabled: boolean) => void) {
            state.listeners.push(listener)
        },
    },
}))

const Event = 'duskcord.voice.taskRemoved'
const settle = () => new Promise(done => setTimeout(done))

/** The loader tells that the app was swiped away. Gives what the listener answers, which nobody reads. */
const swipe = () => state.events.get(Event)!.listener()

/** Starts over, like a new start of the app. */
async function start() {
    vi.resetModules()
    await import('../index')
    await settle()
}

/** The user changes the switch. */
async function change(enabled: boolean) {
    for (const listener of state.listeners) listener(enabled)
    await settle()
}

beforeEach(() => {
    Object.assign(state, {
        os: 'android',
        isOn: false,
        canSee: true,
        hasEvents: true,
        channel: null,
        hasStore: true,
        hasActions: true,
    })
    state.nativeCalls.length = 0
    state.events.clear()
    state.notices.length = 0
    state.listeners.length = 0
    state.selected.length = 0
})

describe('the switch', () => {
    test('says nothing to the loader while it is off', async () => {
        await start()

        expect(state.nativeCalls).toEqual([])
    })

    test('turns the loader on at the start, after it listens', async () => {
        state.isOn = true
        await start()

        // The loader was not told yet when the listener came
        expect([...state.events]).toEqual([
            [Event, { listener: expect.any(Function), nativeCalls: 0 }],
        ])
        expect(state.nativeCalls).toEqual([
            ['duskcord.voice.setLeaveOnClose', [true]],
        ])
    })

    test('listens with the switch off too, so a change needs no new start', async () => {
        await start()

        expect(state.events.has(Event)).toBe(true)
        expect(state.nativeCalls).toEqual([])
    })

    test('tells the loader about every change', async () => {
        await start()
        await change(true)
        await change(false)

        expect(state.nativeCalls).toEqual([
            ['duskcord.voice.setLeaveOnClose', [true]],
            ['duskcord.voice.setLeaveOnClose', [false]],
        ])
    })

    test('tells the user when the phone can not see the swipe', async () => {
        state.canSee = false
        await start()
        await change(true)

        expect(state.notices).toHaveLength(1)
        expect(state.notices[0]).toMatchObject({
            id: 'duskcord-voice',
            kind: 'warning',
        })
    })

    test('keeps quiet about that at the start and when it goes off', async () => {
        state.canSee = false
        state.isOn = true
        await start()
        await change(false)

        expect(state.notices).toEqual([])
    })

    test('lives with a loader that has no such method', async () => {
        state.canSee = new Error('Native bridge method not registered')
        state.isOn = true
        await start()
        await change(true)

        expect(state.notices).toEqual([])
    })

    test('does nothing outside of Android', async () => {
        state.os = 'ios'
        state.isOn = true
        await start()

        expect(state.events.size).toBe(0)
        expect(state.nativeCalls).toEqual([])
        expect(state.listeners).toEqual([])
    })

    test('leaves the loader off without device events, and tells the user', async () => {
        state.hasEvents = false
        state.isOn = true
        await start()

        // The event of the loader would reach nobody
        expect(state.nativeCalls).toEqual([])
        expect(state.notices).toEqual([])

        await change(true)
        expect(state.nativeCalls).toEqual([])
        expect(state.notices).toHaveLength(1)
        expect(state.notices[0]).toMatchObject({
            id: 'duskcord-voice',
            kind: 'warning',
        })

        await change(false)
        expect(state.nativeCalls).toEqual([
            ['duskcord.voice.setLeaveOnClose', [false]],
        ])
        expect(state.notices).toHaveLength(1)
    })
})

describe('the swipe', () => {
    test('leaves the voice channel', async () => {
        await start()
        state.channel = '1321'

        expect(swipe()).toBe('left')
        // No channel is how Discord leaves voice
        expect(state.selected).toEqual([null])
    })

    test('leaves nothing outside of voice', async () => {
        await start()

        expect(swipe()).toBe('not-in-voice')
        expect(state.selected).toEqual([])
    })

    test.each([
        ['store', { hasStore: false }],
        ['actions', { hasActions: false }],
    ])('says so on a Discord without the %s', async (_, missing) => {
        await start()
        Object.assign(state, missing, { channel: '1321' })

        expect(swipe()).toBe('unavailable')
        expect(state.selected).toEqual([])
    })

    test('never throws into the events of React Native', async () => {
        await start()
        state.channel = '1321'
        // A Discord whose store breaks when it is read
        Object.defineProperty(state, 'hasStore', {
            configurable: true,
            get() {
                throw new Error('Broken store')
            },
        })

        try {
            expect(swipe()).toBe('failed')
            expect(state.selected).toEqual([])
        } finally {
            Object.defineProperty(state, 'hasStore', {
                configurable: true,
                writable: true,
                value: true,
            })
        }
    })
})
