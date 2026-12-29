import { describe, expect, test, vi } from 'vitest'
import { fakeSources } from './fakes'
import type { FakeModule } from './fakes'

// The tests have no `~` paths
vi.mock('~/console/text', () => import('../../console/text'))
vi.mock('~/inspector/fiber', () => import('../../inspector/fiber'))

const { createModuleRegistry } = await import('../registry')
const { formatFinderCode, formatMemberCode, hasAllProps, suggestPropsFinder } =
    await import('../finder')

function suggest(target: number, list: FakeModule[], skipped: number[] = []) {
    const registry = createModuleRegistry(fakeSources(list, skipped).sources)
    return suggestPropsFinder(target, {
        loaded: registry.loadedIds(),
        exportsOf: registry.exportsOf,
    })
}

class ChannelStore {
    _dispatchToken = 'ID_2'
    getChannel() {}
    getDMFromUserId() {}
}

class GuildStore {
    _dispatchToken = 'ID_3'
    getChannel() {}
    getGuild() {}
}

describe('hasAllProps', () => {
    test('tests names anywhere up the prototypes, like the filter', () => {
        expect(hasAllProps(new ChannelStore(), ['getChannel'])).toBe(true)
        expect(hasAllProps({ a: 1, b: 2 }, ['a', 'b'])).toBe(true)
        expect(hasAllProps({ a: 1 }, ['a', 'b'])).toBe(false)
        expect(
            hasAllProps(
                Object.assign(() => {}, { x: 1 }),
                ['x'],
            ),
        ).toBe(true)
    })

    test('never matches proxies or plain values', () => {
        const proxy = new Proxy({}, { get: () => 1, has: () => true })
        expect(hasAllProps(proxy, ['anything'])).toBe(false)
        expect(hasAllProps(null, ['a'])).toBe(false)
        expect(hasAllProps('text', ['length'])).toBe(false)
    })
})

describe('suggestPropsFinder', () => {
    test('takes one name that only this module has', () => {
        expect(
            suggest(1, [
                { id: 1, exports: { sendMessage() {}, shared: 1 } },
                { id: 2, exports: { shared: 2 } },
            ]),
        ).toEqual({ kind: 'props', props: ['sendMessage'], gives: 'exports' })
    })

    test('combines names when each one alone is shared', () => {
        expect(
            suggest(1, [
                { id: 1, exports: { open: 1, close: 1 } },
                { id: 2, exports: { open: 1 } },
                { id: 3, exports: { close: 1 } },
            ]),
        ).toEqual({ kind: 'props', props: ['open', 'close'], gives: 'exports' })
    })

    test('finds a store in a default export by its methods', () => {
        expect(
            suggest(1, [
                { id: 1, exports: { default: new ChannelStore() } },
                { id: 2, exports: { default: new GuildStore() } },
            ]),
        ).toEqual({
            kind: 'props',
            props: ['getDMFromUserId'],
            gives: 'default',
        })
    })

    test('prefers readable names when they are as rare', () => {
        expect(
            suggest(1, [{ id: 1, exports: { _x: 1, ab: 1, render: 1 } }]),
        ).toEqual({ kind: 'props', props: ['render'], gives: 'exports' })
    })

    test('finds nothing when every name is shared, or the finders skip the module', () => {
        expect(
            suggest(1, [
                { id: 1, exports: { shared: 1 } },
                { id: 2, exports: { shared: 2, more: 1 } },
            ]),
        ).toBeUndefined()
        expect(
            suggest(1, [{ id: 1, exports: { unique: 1 } }], [1]),
        ).toBeUndefined()
        expect(suggest(1, [{ id: 1, state: 'waiting' }])).toBeUndefined()
    })
})

describe('formatFinderCode', () => {
    test('writes a finder by path', () => {
        expect(
            formatFinderCode({
                kind: 'path',
                path: 'modules/chat/native/ChatInput.tsx',
            }),
        ).toBe(
            [
                "import { lookupModuleWithImportedPath } from '@duskcord/discord/utils/modules/finders'",
                '',
                '// Only after Discord loaded the module. getModuleWithImportedPath waits for it.',
                "const [exports] = lookupModuleWithImportedPath('modules/chat/native/ChatInput.tsx')",
            ].join('\n'),
        )
    })

    test('writes a finder by names, and says what it gives', () => {
        const code = formatFinderCode({
            kind: 'props',
            props: ['getChannel', "it's"],
            gives: 'default',
        })
        expect(code).toContain(
            `const [found] = lookupModule(withProps('getChannel', "it's"))`,
        )
        expect(code).toContain('// Gives the default export of the module')
        expect(code).toContain(
            "import { withProps } from '@duskcord/modules/finders/filters'",
        )
    })
})

describe('formatMemberCode', () => {
    test('writes the way to a member', () => {
        expect(formatMemberCode(['default', 'Colors'])).toBe(
            'exports.default.Colors',
        )
        expect(formatMemberCode(['list', '0', 'my-key'])).toBe(
            "exports.list[0]['my-key']",
        )
        expect(formatMemberCode([])).toBe('exports')
    })
})

describe('the choice of names', () => {
    test('never uses names that every module can have', () => {
        const exports = { default: function Sheet() {} }
        Object.defineProperty(exports, '__esModule', { value: true })
        expect(
            suggest(1, [
                { id: 1, exports },
                { id: 2, exports: { other: 1 } },
            ]),
        ).toBeUndefined()
    })

    test('combines up to three names', () => {
        expect(
            suggest(1, [
                { id: 1, exports: { one: 1, two: 1, six: 1 } },
                { id: 2, exports: { one: 1, two: 1 } },
                { id: 3, exports: { one: 1, six: 1 } },
                { id: 4, exports: { two: 1, six: 1 } },
            ]),
        ).toEqual({
            kind: 'props',
            props: ['one', 'two', 'six'],
            gives: 'exports',
        })
    })

    test('combines the rarest names first', () => {
        expect(
            suggest(1, [
                { id: 1, exports: { tag: 1, sub: 1, unsub: 1 } },
                { id: 2, exports: { tag: 1, sub: 1 } },
                { id: 3, exports: { tag: 1 } },
                { id: 4, exports: { unsub: 1 } },
            ]),
        ).toEqual({ kind: 'props', props: ['sub', 'unsub'], gives: 'exports' })
    })

    test('takes the shortest readable name of those as rare', () => {
        expect(
            suggest(1, [{ id: 1, exports: { renderLater: 1, render: 1 } }]),
        ).toEqual({ kind: 'props', props: ['render'], gives: 'exports' })
    })
})
