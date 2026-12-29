import { beforeEach, describe, expect, test, vi } from 'vitest'

interface FakeStore {
    isConnected?: () => boolean
}

type Patch = (payload: object) => object | undefined

const mocks = vi.hoisted(() => ({
    /** Patches of each event, by its type. */
    patches: new Map<string, Set<(payload: object) => object | undefined>>(),
    /** Who waits for the store, while it is not there. */
    waiting: new Set<(store: FakeStore) => void>(),
    store: { value: undefined as FakeStore | undefined },
    asked: [] as string[],
}))

vi.mock('@duskcord/discord/flux', () => ({
    onFluxEventDispatched: (type: string, patch: Patch) => {
        mocks.asked.push(type)

        const patches = mocks.patches.get(type) ?? new Set()
        mocks.patches.set(type, patches.add(patch))

        return () => void patches.delete(patch)
    },
    getStore: (name: string, found: (store: FakeStore) => void) => {
        mocks.asked.push(name)

        if (mocks.store.value) {
            found(mocks.store.value)
            return () => {}
        }

        mocks.waiting.add(found)
        return () => void mocks.waiting.delete(found)
    },
}))

import { onceConnected } from '../connection'

const patchesOf = (type: string) => [...(mocks.patches.get(type) ?? [])]

const patchCount = () =>
    [...mocks.patches.values()].reduce((sum, patches) => sum + patches.size, 0)

/** Sends an event through its patches, like Discord's dispatcher does. */
function send(type: string) {
    let payload: object | undefined = { type }
    for (const patch of patchesOf(type)) payload = patch(payload!)
    return payload
}

const open = () => send('CONNECTION_OPEN')

/** The module of the store loads, which tells who waits for it. */
function loadStore(store: FakeStore) {
    mocks.store.value = store
    for (const found of [...mocks.waiting]) found(store)
}

beforeEach(() => {
    mocks.patches.clear()
    mocks.waiting.clear()
    mocks.store.value = undefined
    mocks.asked.length = 0
})

describe('onceConnected', () => {
    test('runs when Discord opens its connection, once', () => {
        const run = vi.fn()
        onceConnected(run)

        expect(mocks.asked).toEqual([
            'CONNECTION_OPEN',
            'CONNECTION_RESUMED',
            'GatewayConnectionStore',
        ])
        expect(run).not.toHaveBeenCalled()

        // Discord's event must go on
        expect(open()).toEqual({ type: 'CONNECTION_OPEN' })
        expect(run).toHaveBeenCalledTimes(1)

        open()
        send('CONNECTION_RESUMED')
        loadStore({ isConnected: () => true })
        expect(run).toHaveBeenCalledTimes(1)
        expect(patchCount()).toBe(0)
        expect(mocks.waiting.size).toBe(0)
    })

    test('runs when Discord takes its connection up again', () => {
        // The connection broke before the wait began, so no new one opens
        mocks.store.value = { isConnected: () => false }
        const run = vi.fn()
        onceConnected(run)

        expect(send('CONNECTION_RESUMED')).toEqual({
            type: 'CONNECTION_RESUMED',
        })
        expect(run).toHaveBeenCalledTimes(1)
        expect(patchCount()).toBe(0)

        open()
        expect(run).toHaveBeenCalledTimes(1)
    })

    test('does not run for another event', () => {
        const run = vi.fn()
        onceConnected(run)

        send('CONNECTION_CLOSED')
        send('CONNECTION_INTERRUPTED')

        expect(run).not.toHaveBeenCalled()
        expect(patchCount()).toBe(2)
    })

    test('runs at once if the connection was there first', () => {
        mocks.store.value = { isConnected: () => true }
        const run = vi.fn()

        onceConnected(run)

        expect(run).toHaveBeenCalledTimes(1)
        expect(patchCount()).toBe(0)

        open()
        expect(run).toHaveBeenCalledTimes(1)
    })

    test('waits for the event if the store says that there is no connection yet', () => {
        mocks.store.value = { isConnected: () => false }
        const run = vi.fn()

        onceConnected(run)
        expect(run).not.toHaveBeenCalled()

        open()
        expect(run).toHaveBeenCalledTimes(1)
    })

    test('asks a store that loads later', () => {
        const run = vi.fn()
        onceConnected(run)

        loadStore({ isConnected: () => true })

        expect(run).toHaveBeenCalledTimes(1)
        expect(patchCount()).toBe(0)
    })

    test('runs once even if an answer comes after the wait ended', () => {
        const run = vi.fn()
        onceConnected(run)
        const [found] = [...mocks.waiting]
        const [opened] = patchesOf('CONNECTION_OPEN')
        const [resumed] = patchesOf('CONNECTION_RESUMED')

        open()
        // All of them were on their way already
        found!({ isConnected: () => true })
        expect(opened!({ type: 'CONNECTION_OPEN' })).toEqual({
            type: 'CONNECTION_OPEN',
        })
        expect(resumed!({ type: 'CONNECTION_RESUMED' })).toEqual({
            type: 'CONNECTION_RESUMED',
        })

        expect(run).toHaveBeenCalledTimes(1)
    })

    test('waits for the event if the store can not tell', () => {
        const broken = [
            {},
            {
                isConnected: () => {
                    throw new Error('No socket')
                },
            },
        ]

        for (const store of broken) {
            mocks.patches.clear()
            mocks.store.value = store
            const run = vi.fn()

            onceConnected(run)
            expect(run).not.toHaveBeenCalled()

            open()
            expect(run).toHaveBeenCalledTimes(1)
        }
    })

    test('lets Discord go on if what it runs fails', () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

        onceConnected(() => {
            throw new Error('Broken')
        })

        expect(open()).toEqual({ type: 'CONNECTION_OPEN' })
        expect(logged).toHaveBeenCalledTimes(1)
        logged.mockRestore()
    })

    test('ends the wait when asked', () => {
        const run = vi.fn()
        const stop = onceConnected(run)

        stop()
        expect(patchCount()).toBe(0)
        expect(mocks.waiting.size).toBe(0)

        open()
        send('CONNECTION_RESUMED')
        loadStore({ isConnected: () => true })
        expect(run).not.toHaveBeenCalled()
    })
})
