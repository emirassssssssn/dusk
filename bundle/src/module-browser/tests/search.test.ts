import { describe, expect, test, vi } from 'vitest'
import { fakeSources } from './fakes'

// The tests have no `~` paths
vi.mock('~/console/text', () => import('../../console/text'))
vi.mock('~/inspector/fiber', () => import('../../inspector/fiber'))

const { createModuleRegistry } = await import('../registry')
const { buildSearchIndex, MaxHits, MaxWords, searchModules, wordsOf } =
    await import('../search')

class UserStore {
    _dispatchToken = 'ID_1'
    getCurrentUser() {}
}

function setup() {
    const fake = fakeSources([
        {
            id: 1,
            path: 'stores/UserStore.tsx',
            exports: { default: new UserStore() },
        },
        {
            id: 2,
            path: 'modules/chat/native/ChatInput.tsx',
            exports: { ChatInput() {}, sendMessage() {} },
        },
        {
            id: 3,
            exports: { getCurrentUserId() {} },
        },
        { id: 4, state: 'waiting', path: 'modules/user/UserProfile.tsx' },
        { id: 5, state: 'failed', error: new Error('broke') },
    ])
    const registry = createModuleRegistry(fake.sources)
    return { registry, records: buildSearchIndex(registry) }
}

const search = (query: string, filter = 'all' as const) => {
    const { registry, records } = setup()
    return searchModules(records, query, filter, registry.stateOf)
}

describe('wordsOf', () => {
    test('takes members, names and the methods of a default store', () => {
        function Sheet() {}
        expect(wordsOf({ default: new UserStore(), helper: 1 })).toEqual([
            'helper',
            '_dispatchToken',
            'UserStore',
            'getCurrentUser',
        ])
        expect(wordsOf(Sheet)).toEqual(['Sheet'])
    })

    test('runs no getter, and reads nothing of a proxy', () => {
        const read = vi.fn()
        const exports = {}
        Object.defineProperty(exports, 'default', {
            enumerable: true,
            get: read,
        })
        expect(wordsOf(exports)).toEqual([])
        expect(read).not.toHaveBeenCalled()

        const proxy = new Proxy({}, { get: () => 1, has: () => true })
        expect(wordsOf(proxy)).toEqual([])
        expect(wordsOf(undefined)).toEqual([])
    })
})

describe('searchModules', () => {
    test('without a text, lists every module with the counts of each filter', () => {
        const result = search('')
        expect(result.hits.map(hit => hit.id)).toEqual([2, 4, 1, 3, 5])
        expect(result.counts).toEqual({
            all: 5,
            loaded: 3,
            waiting: 1,
            failed: 1,
        })
        expect(result.hits[0]).toEqual({
            id: 2,
            path: 'modules/chat/native/ChatInput.tsx',
            state: 'loaded',
        })
    })

    test('finds a module by its ID', () => {
        expect(search('3').hits.map(hit => hit.id)).toEqual([3])
        expect(search(' 9 ').hits).toEqual([])
    })

    test('puts whole names first, then paths, then parts of names', () => {
        const result = search('getcurrentuser')
        expect(result.hits.map(hit => [hit.id, hit.matched])).toEqual([
            [1, 'getCurrentUser'],
            [3, 'getCurrentUserId'],
        ])

        expect(search('user').hits.map(hit => hit.id)).toEqual([4, 1, 3])
        expect(search('USER').hits[0]!.matched).toBeUndefined()

        // The path shows on the row, so no word is named for it
        expect(search('user').hits[1]).toEqual({
            id: 1,
            path: 'stores/UserStore.tsx',
            state: 'loaded',
        })
    })

    test('ranks by how well a module matches, not by where it is in the list', () => {
        const fake = fakeSources([
            { id: 1, path: 'a/first.tsx', exports: { sendMessageLater: 1 } },
            { id: 2, path: 'b/second.tsx', exports: { userName: 1 } },
            { id: 3, path: 'c/user.tsx', exports: { sendMessage: 1 } },
        ])
        const registry = createModuleRegistry(fake.sources)
        const records = buildSearchIndex(registry)
        const ids = (query: string) =>
            searchModules(records, query, 'all', registry.stateOf).hits.map(
                hit => hit.id,
            )

        // A whole name before part of a name, and a path before part of a name
        expect(ids('sendmessage')).toEqual([3, 1])
        expect(ids('user')).toEqual([3, 2])
    })

    test('filters by state, and counts every filter for the same text', () => {
        const result = search('user', 'loaded' as never)
        expect(result.hits.map(hit => hit.id)).toEqual([1, 3])
        expect(result.counts).toEqual({
            all: 3,
            loaded: 2,
            waiting: 1,
            failed: 0,
        })
        expect(search('', 'failed' as never).hits.map(hit => hit.id)).toEqual([
            5,
        ])
    })

    test(`shows at most ${MaxHits} modules, and counts the rest`, () => {
        const fake = fakeSources(
            Array.from({ length: MaxHits + 20 }, (_, index) => ({
                id: index,
                exports: { shared: index },
            })),
        )
        const registry = createModuleRegistry(fake.sources)
        const result = searchModules(
            buildSearchIndex(registry),
            'shared',
            'all',
            registry.stateOf,
        )
        expect(result.hits).toHaveLength(MaxHits)
        expect(result.total).toBe(MaxHits + 20)
    })
})

describe('limits and states', () => {
    test(`keeps at most ${MaxWords} words of a module`, () => {
        const exports = Object.fromEntries(
            Array.from({ length: MaxWords + 50 }, (_, index) => [
                `name${index}`,
                index,
            ]),
        )
        expect(wordsOf(exports)).toHaveLength(MaxWords)
    })

    test('counts a module that loads now as not loaded yet', () => {
        const fake = fakeSources([{ id: 1, state: 'loading' }, { id: 2 }])
        const registry = createModuleRegistry(fake.sources)
        const result = searchModules(
            buildSearchIndex(registry),
            '',
            'waiting',
            registry.stateOf,
        )
        expect(result.hits.map(hit => [hit.id, hit.state])).toEqual([
            [1, 'loading'],
        ])
        expect(result.counts.waiting).toBe(1)
    })

    test('shows the whole name that matched before a longer one', () => {
        const fake = fakeSources([
            { id: 1, exports: { getUserId: 1, getUser: 1 } },
        ])
        const registry = createModuleRegistry(fake.sources)
        const result = searchModules(
            buildSearchIndex(registry),
            'getuser',
            'all',
            registry.stateOf,
        )
        expect(result.hits[0]!.matched).toBe('getUser')
    })
})
