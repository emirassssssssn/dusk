import { describe, expect, test, vi } from 'vitest'

// The tests have no `~` paths
vi.mock('~/console/text', () => import('../../console/text'))
vi.mock('~/inspector/fiber', () => import('../../inspector/fiber'))
vi.mock('~/module-browser/values', () => import('../../module-browser/values'))

const { formatError, formatResult, MaxResultChars } = await import('../format')

/** Characters that the last cut dropped, which stays small when formatting stopped in time. */
const leftOut = (text: string) =>
    Number(/\((\d+) more characters\)$/.exec(text)?.[1] ?? 0)

describe('formatResult', () => {
    test('shows simple values like a console', () => {
        expect(formatResult('text')).toBe('"text"')
        expect(formatResult('say "hi"\n')).toBe('"say \\"hi\\"\\n"')
        expect(formatResult(42)).toBe('42')
        expect(formatResult(-0)).toBe('-0')
        expect(formatResult(Number.NaN)).toBe('NaN')
        expect(formatResult(10n)).toBe('10n')
        expect(formatResult(true)).toBe('true')
        expect(formatResult(undefined)).toBe('undefined')
        expect(formatResult(null)).toBe('null')
        expect(formatResult(Symbol('name'))).toBe('Symbol(name)')
    })

    test('names functions and classes', () => {
        function named() {}
        class Store {
            read() {}
        }
        const unnamed = [() => {}][0]
        expect(formatResult(named)).toBe('[Function: named]')
        expect(formatResult(unnamed)).toBe('[Function: anonymous]')
        expect(formatResult(Store)).toBe('[class Store]')
    })

    test('shows objects and arrays, two levels deep', () => {
        expect(formatResult({ a: 1, 'b-c': 'x', list: [1, 2] })).toBe(
            '{ a: 1, "b-c": "x", list: [ 1, 2 ] }',
        )
        expect(formatResult([1, [2, [3, [4]]]])).toBe(
            '[ 1, [ 2, [ 3, [Array] ] ] ]',
        )
        expect(formatResult({ a: { b: { c: { d: 1 } } } })).toBe(
            '{ a: { b: { c: [Object] } } }',
        )
        expect(formatResult({})).toBe('{}')
        expect(formatResult([])).toBe('[]')
    })

    test('runs no getter', () => {
        const read = vi.fn(() => 'secret')
        const target = {
            plain: 1,
            get value() {
                return read()
            },
            set only(_: unknown) {},
            get both() {
                return read()
            },
            set both(_: unknown) {},
        }
        expect(formatResult(target)).toBe(
            '{ plain: 1, value: [Getter], only: [Setter], both: [Getter/Setter] }',
        )
        expect(read).not.toHaveBeenCalled()
    })

    test('never reads a proxy', () => {
        const get = vi.fn(() => 1)
        expect(formatResult(new Proxy({}, { get }))).toBe('Proxy {}')
        expect(
            formatResult({ inner: new Proxy({}, { has: () => true }) }),
        ).toBe('{ inner: Proxy {} }')
    })

    test('shows the class of an object and its methods', () => {
        class UserStore {
            count = 2
            getUser() {}
            getUsers() {}
        }
        expect(formatResult(new UserStore())).toBe(
            'UserStore { count: 2 }\nMethods: getUser, getUsers',
        )
    })

    test('marks an object that holds itself', () => {
        const target: Record<string, unknown> = { name: 'loop' }
        target.self = target
        expect(formatResult(target)).toBe('{ name: "loop", self: [Circular] }')

        // The same object twice, side by side, is no loop
        const shared = { a: 1 }
        expect(formatResult([shared, shared])).toBe('[ { a: 1 }, { a: 1 } ]')
    })

    test('shows maps, sets, dates, patterns and promises', () => {
        expect(formatResult(new Map([['a', 1]]))).toBe('Map(1) { "a" => 1 }')
        expect(formatResult(new Set([1, 2]))).toBe('Set(2) { 1, 2 }')
        expect(formatResult(new Date(0))).toBe('1970-01-01T00:00:00.000Z')
        expect(formatResult(new Date(Number.NaN))).toBe('Invalid Date')
        expect(formatResult(/a+/g)).toBe('/a+/g')
        expect(formatResult(Promise.resolve(1))).toBe('Promise {}')
        expect(formatResult(new Uint8Array([7]))).toBe('Uint8Array { "0": 7 }')
    })

    test('counts the entries of a map instead of reading its size', () => {
        const read = vi.fn(() => 99)
        class Counted extends Map<string, number> {
            override get size() {
                return read()
            }
        }
        expect(formatResult(new Counted([['a', 1]]))).toBe(
            'Map(1) { "a" => 1 }',
        )
        expect(read).not.toHaveBeenCalled()
    })

    test('shows React parts by their kind', () => {
        const element = {
            $$typeof: Symbol.for('react.transitional.element'),
            type: 'View',
            props: {},
        }
        expect(formatResult(element)).toBe('<View>')
        expect(formatResult({ child: element })).toBe('{ child: <View> }')
    })

    test('shows the stack of an error, and only its message inside of a value', () => {
        const error = new Error('boom')
        expect(formatResult(error)).toContain('Error: boom')
        expect(formatResult({ error })).toBe('{ error: [Error: boom] }')
    })

    test('puts long objects on lines of their own', () => {
        const text = formatResult({
            first: 'a'.repeat(30),
            second: 'b'.repeat(30),
            third: [1, 2],
        })
        expect(text).toBe(
            `{\n  first: "${'a'.repeat(30)}",\n  second: "${'b'.repeat(30)}",\n  third: [ 1, 2 ]\n}`,
        )
    })

    test('shows at most a hundred items', () => {
        const text = formatResult(Array.from({ length: 150 }, (_, i) => i))
        expect(text).toContain('99,\n')
        expect(text).not.toContain('100,')
        expect(text).toContain('... 50 more')
    })

    test('stays short for a large value', () => {
        const long = formatResult('x'.repeat(200_000))
        expect(long.length).toBeLessThan(MaxResultChars + 100)
        // Cut while it was read, not only at the end
        expect(leftOut(long)).toBeGreaterThan(0)
        expect(leftOut(long)).toBeLessThan(2000)

        const wide = Array.from({ length: 100 }, () => 'y'.repeat(5000))
        const text = formatResult(wide)
        expect(text.length).toBeLessThan(MaxResultChars + 100)
        expect(text).toContain('...')
        expect(leftOut(text)).toBeLessThan(5000)

        const deep = Array.from({ length: 100 }, () =>
            Array.from({ length: 100 }, () => 'z'.repeat(50)),
        )
        expect(formatResult(deep).length).toBeLessThan(MaxResultChars + 100)
    })

    test('hides secrets', () => {
        const token = ['mfa', 'q'.repeat(84)].join('.')
        const text = formatResult({ note: token })
        expect(text).not.toContain(token)
        expect(text).toContain('[token]')

        // A secret by the name of its key, too
        expect(formatResult({ token: 'abc' })).toBe('{ token: "[hidden]" }')
    })

    test('gives a short text for a value that breaks while it is read', () => {
        const broken = Object.create(Map.prototype) as Map<string, string>
        expect(formatResult(broken)).toBe('[Value]')
    })
})

describe('formatError', () => {
    test('shows the stack of an error', () => {
        const text = formatError(new TypeError('wrong'))
        expect(text).toContain('TypeError: wrong')
    })

    test('shows what was thrown when it is no error', () => {
        expect(formatError('text')).toBe('Uncaught "text"')
        expect(formatError({ code: 1 })).toBe('Uncaught { code: 1 }')
    })

    test('hides secrets in the stack', () => {
        const token = ['mfa', 'q'.repeat(84)].join('.')
        expect(formatError(new Error(`with ${token}`))).not.toContain(token)
    })
})
