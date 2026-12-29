import { describe, expect, test, vi } from 'vitest'

// The tests have no `~` paths
vi.mock('~/console/text', () => import('../../console/text'))
vi.mock('~/inspector/fiber', () => import('../../inspector/fiber'))

const {
    describeValue,
    getClassName,
    isProxyLike,
    MaxEntries,
    readDataMember,
    readMembers,
    readMethods,
    resolveMember,
} = await import('../values')

/** An object with a getter that must never run unless asked. */
function withGetter() {
    const read = vi.fn(() => 'value')
    const value = { plain: 1 }
    Object.defineProperty(value, 'lazy', { enumerable: true, get: read })
    return { value, read }
}

/** A proxy that answers for every name, like the ones the finders skip. */
const anything = () =>
    new Proxy(
        {},
        {
            get: () => 'answer',
            has: () => true,
        },
    )

class FakeStore {
    static displayName = 'UserStore'
    _dispatchToken = 'ID_1'
    getUser() {}
    getCurrentUser() {}
    get busy() {
        throw new Error('a getter on the prototype ran')
    }
}

describe('describeValue', () => {
    test('shows plain values as code writes them', () => {
        expect(describeValue('Send')).toEqual({
            kind: 'string',
            summary: '"Send"',
            canOpen: false,
        })
        expect(describeValue(12).summary).toBe('12')
        expect(describeValue(true).kind).toBe('boolean')
        expect(describeValue(10n).summary).toBe('10')
        expect(describeValue(undefined).kind).toBe('undefined')
        expect(describeValue(null).kind).toBe('null')
        expect(describeValue(Symbol('mark')).summary).toBe('Symbol(mark)')
    })

    test('cuts long texts', () => {
        const { summary } = describeValue('x'.repeat(1000))
        expect(summary.length).toBeLessThan(200)
        expect(summary).toContain('...')
    })

    test('tells functions, classes and class components apart', () => {
        function send(_channel: string, _text: string) {}
        expect(describeValue(send)).toEqual({
            kind: 'function',
            summary: 'ƒ send(2)',
            canOpen: false,
        })

        function withMembers() {}
        withMembers.Sizes = { small: 1 }
        expect(describeValue(withMembers).canOpen).toBe(true)

        expect(describeValue(FakeStore)).toEqual({
            kind: 'class',
            summary: 'class UserStore',
            canOpen: true,
        })

        class Base {}
        Object.assign(Base.prototype, { isReactComponent: {} })
        class Card extends Base {}
        expect(describeValue(Card)).toMatchObject({
            kind: 'component',
            summary: 'class Card',
        })

        expect(describeValue(() => {}).summary).toBe('ƒ anonymous(0)')
    })

    test('names the parts of React', () => {
        function Avatar() {}
        const memo = { $$typeof: Symbol.for('react.memo'), type: Avatar }
        const forward = {
            $$typeof: Symbol.for('react.forward_ref'),
            render: Avatar,
        }
        const context = {
            $$typeof: Symbol.for('react.context'),
            displayName: 'Theme',
        }
        const element = {
            $$typeof: Symbol.for('react.transitional.element'),
            type: 'RCTView',
        }

        expect(describeValue(memo)).toMatchObject({
            kind: 'memo',
            summary: 'memo(Avatar)',
        })
        expect(describeValue(forward).summary).toBe('forwardRef(Avatar)')
        expect(describeValue(context).summary).toBe('Context Theme')
        expect(describeValue(element).summary).toBe('<View>')
        expect(describeValue({ $$typeof: Symbol.for('react.lazy') }).kind).toBe(
            'lazy',
        )
    })

    test('shows lists, collections and stores', () => {
        expect(describeValue([1, 2])).toEqual({
            kind: 'array',
            summary: 'Array(2)',
            canOpen: true,
        })
        expect(describeValue([]).canOpen).toBe(false)
        expect(describeValue(new Map([[1, 2]])).summary).toBe('Map(1)')
        expect(describeValue(new Set()).summary).toBe('Set(0)')
        expect(describeValue(Promise.resolve()).kind).toBe('promise')
        expect(describeValue(new FakeStore())).toEqual({
            kind: 'store',
            summary: 'UserStore',
            canOpen: true,
        })
    })

    test('reads the size of a map or set without the getter of a subclass', () => {
        const read = vi.fn(() => 99)
        class CountedMap extends Map<number, number> {
            override get size() {
                return read()
            }
        }
        class CountedSet extends Set<number> {
            override get size() {
                return read()
            }
        }
        expect(describeValue(new CountedMap([[1, 2]])).summary).toBe('Map(1)')
        expect(describeValue(new CountedSet([1, 2])).summary).toBe('Set(2)')
        expect(read).not.toHaveBeenCalled()

        // No map inside, so the built-in getter refuses it
        const fake = Object.create(Map.prototype) as object
        expect(describeValue(fake).kind).toBe('unreadable')
    })

    test('counts the members of objects, without running getters', () => {
        const { value, read } = withGetter()
        expect(describeValue(value)).toEqual({
            kind: 'object',
            summary: 'Object {2}',
            canOpen: true,
        })
        expect(read).not.toHaveBeenCalled()

        class Point {
            x = 1
        }
        expect(describeValue(new Point()).summary).toBe('Point {1}')
        expect(describeValue({}).canOpen).toBe(false)
    })

    test('never reads into a proxy', () => {
        expect(describeValue(anything())).toEqual({
            kind: 'proxy',
            summary: 'Proxy',
            canOpen: false,
        })
        expect(isProxyLike(anything())).toBe(true)
        expect(isProxyLike({})).toBe(false)
    })

    test('a value that throws is unreadable', () => {
        const broken = new Proxy(
            {},
            {
                get() {
                    throw new Error('no')
                },
            },
        )
        expect(describeValue(broken).kind).toBe('proxy')
        expect(isProxyLike(broken)).toBe(true)
    })
})

describe('readMembers', () => {
    test('lists members in order, and shows getters without running them', () => {
        const { value, read } = withGetter()
        const { entries, methods, more } = readMembers(value)

        expect(entries.map(entry => [entry.key, entry.kind])).toEqual([
            ['plain', 'number'],
            ['lazy', 'getter'],
        ])
        expect(entries[1]).toMatchObject({ canOpen: true, line: 'lazy: get' })
        expect(read).not.toHaveBeenCalled()
        expect(methods).toEqual([])
        expect(more).toBe(0)
    })

    test('leaves out what every module or function has', () => {
        const exports = { send: 1 }
        Object.defineProperty(exports, '__esModule', { value: true })
        expect(readMembers(exports).entries.map(entry => entry.key)).toEqual([
            'send',
        ])

        function fn() {}
        fn.Sizes = 1
        expect(readMembers(fn).entries.map(entry => entry.key)).toEqual([
            'Sizes',
        ])
        expect(readMembers(['a', 'b']).entries.map(entry => entry.key)).toEqual(
            ['0', '1'],
        )
    })

    test('lists the methods of a store, and of the instances of a class', () => {
        expect(readMembers(new FakeStore()).methods).toEqual([
            'getCurrentUser',
            'getUser',
        ])
        expect(readMethods(FakeStore)).toEqual(['getCurrentUser', 'getUser'])
        expect(getClassName(new FakeStore())).toBe('UserStore')
    })

    test(`shows at most ${MaxEntries} members, and how many more there are`, () => {
        const big = Object.fromEntries(
            Array.from({ length: MaxEntries + 3 }, (_, index) => [
                `key${index}`,
                index,
            ]),
        )
        const { entries, more } = readMembers(big)
        expect(entries).toHaveLength(MaxEntries)
        expect(more).toBe(3)
    })

    test('hides secrets in the lines', () => {
        const token = ['abc', 'def', 'ghi'].join('')
        const { entries } = readMembers({
            accessToken: token,
            contact: 'someone@example.com',
        })
        expect(entries.map(entry => entry.line)).toEqual([
            'accessToken: "[hidden]"',
            'contact: "[email]"',
        ])
    })

    test('gives nothing for proxies and plain values', () => {
        expect(readMembers(anything()).entries).toEqual([])
        expect(readMembers('text').entries).toEqual([])
        expect(readMembers(null).entries).toEqual([])
    })
})

describe('resolveMember', () => {
    test('goes down data members', () => {
        const exports = { default: { Colors: { red: '#f00' } } }
        expect(resolveMember(exports, ['default', 'Colors'])).toEqual({
            found: true,
            value: { red: '#f00' },
        })
        expect(resolveMember(exports, [])).toEqual({
            found: true,
            value: exports,
        })
    })

    test('runs a getter on the way, as the user asked for it', () => {
        const { value, read } = withGetter()
        expect(resolveMember(value, ['lazy'])).toEqual({
            found: true,
            value: 'value',
        })
        expect(read).toHaveBeenCalledTimes(1)
    })

    test('finds nothing past a missing member, a plain value or a proxy', () => {
        expect(resolveMember({ a: 1 }, ['b'])).toEqual({ found: false })
        expect(resolveMember({ a: 1 }, ['a', 'b'])).toEqual({ found: false })
        expect(resolveMember({ p: anything() }, ['p', 'x'])).toEqual({
            found: false,
        })

        const broken = {}
        Object.defineProperty(broken, 'x', {
            get() {
                throw new Error('no')
            },
        })
        expect(resolveMember(broken, ['x'])).toEqual({ found: false })
    })
})

describe('readDataMember', () => {
    test('reads values, but not getters', () => {
        const { value, read } = withGetter()
        expect(readDataMember(value, 'plain')).toBe(1)
        expect(readDataMember(value, 'lazy')).toBeUndefined()
        expect(readDataMember('text', 'length')).toBeUndefined()
        expect(read).not.toHaveBeenCalled()
    })
})

describe('edge cases', () => {
    test('a proxy that only answers `in` is a proxy too', () => {
        const proxy = new Proxy({}, { has: () => true })
        expect(isProxyLike(proxy)).toBe(true)
        expect(describeValue(proxy).kind).toBe('proxy')
    })

    test('an object with methods only can be opened', () => {
        class Queue {
            push() {}
        }
        expect(describeValue(new Queue())).toEqual({
            kind: 'object',
            summary: 'Queue {0}',
            canOpen: true,
        })
        expect(readMembers(new Queue()).methods).toEqual(['push'])
    })

    test('lists no methods of arrays', () => {
        expect(readMembers(['a']).methods).toEqual([])
    })
})
