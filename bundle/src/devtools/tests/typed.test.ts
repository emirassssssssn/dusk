import { describe, expect, test, vi } from 'vitest'

// The tests have no `~` paths
vi.mock('~/console/text', () => import('../../console/text'))
vi.mock('~/inspector/details', () => import('../../inspector/details'))
vi.mock('~/inspector/fiber', () => import('../../inspector/fiber'))

const {
    createTypedMemory,
    findTypedSecrets,
    MaxFibers,
    MaxHooks,
    MaxOwners,
    MaxRemembered,
} = await import('../typed')

interface FakeFiber {
    tag: number
    memoizedProps?: unknown
    memoizedState?: unknown
    child: FakeFiber | null
    sibling: FakeFiber | null
    return?: FakeFiber | null
}

/** A fiber with these children, linked as React links them. */
function fiber(
    tag: number,
    props: unknown,
    ...children: FakeFiber[]
): FakeFiber {
    children.forEach((child, index) => {
        child.sibling = children[index + 1] ?? null
    })
    return {
        tag,
        memoizedProps: props,
        child: children[0] ?? null,
        sibling: null,
    }
}

const rootOf = (current: FakeFiber) => ({ current })

/** Links each fiber of the tree to its parent, as React does. */
function linked(parent: FakeFiber) {
    for (let child = parent.child; child; child = child.sibling) {
        child.return = parent
        linked(child)
    }
    return parent
}

/** A function component's hooks, holding these values. */
function hooks(...values: unknown[]) {
    let first: { memoizedState: unknown; next: unknown } | null = null
    for (const value of values.reverse())
        first = { memoizedState: value, next: first }
    return first
}

/** The same fiber, with this state. */
function withState(target: FakeFiber, state: unknown) {
    target.memoizedState = state
    return target
}

describe('findTypedSecrets', () => {
    test('finds what was typed in the password fields of the screen', () => {
        const root = rootOf(
            fiber(
                3,
                null,
                fiber(
                    0,
                    {},
                    fiber(5, { secureTextEntry: true, text: 'first-one' }),
                    fiber(5, { placeholder: 'Name', text: 'visible' }),
                ),
                fiber(
                    5,
                    {},
                    fiber(5, {
                        textContentType: 'oneTimeCode',
                        value: '123456',
                    }),
                    fiber(5, {
                        autoComplete: 'current-password',
                        defaultValue: 'kept',
                    }),
                ),
            ),
        )
        expect(findTypedSecrets([root])).toEqual(
            new Set(['first-one', '123456', 'kept']),
        )
    })

    test('leaves out fields of other parts than host parts, and empty ones', () => {
        const root = rootOf(
            fiber(
                3,
                null,
                fiber(0, {
                    secureTextEntry: true,
                    value: 'a prop of a component',
                }),
                fiber(5, { secureTextEntry: true, text: '' }),
                fiber(5, { secureTextEntry: true, value: 42 }),
            ),
        )
        expect(findTypedSecrets([root])).toEqual(new Set())
    })

    test('reads every root, and takes broken ones', () => {
        const one = rootOf(
            fiber(3, null, fiber(5, { secureTextEntry: true, text: 'one' })),
        )
        const two = rootOf(
            fiber(3, null, fiber(5, { secureTextEntry: true, text: 'two' })),
        )
        expect(
            findTypedSecrets([one, null, {}, { current: null }, two]),
        ).toEqual(new Set(['one', 'two']))
    })

    test('takes a field whose props throw for a password field', () => {
        const props = new Proxy(
            { text: 'hidden anyway' },
            {
                get(target, key) {
                    if (key === 'secureTextEntry') throw new Error('broken')
                    return Reflect.get(target, key)
                },
            },
        )
        const root = rootOf(fiber(3, null, fiber(5, props)))
        expect(findTypedSecrets([root])).toEqual(new Set(['hidden anyway']))
    })

    test('goes on past a part that throws as it is read', () => {
        const broken = fiber(5, {})
        Object.defineProperty(broken, 'child', {
            get() {
                throw new Error('broken')
            },
        })
        // The last child is read first, so the broken one comes before the field
        const root = rootOf(
            fiber(
                3,
                null,
                fiber(5, { secureTextEntry: true, text: 'after' }),
                broken,
            ),
        )
        expect(findTypedSecrets([root])).toEqual(new Set(['after']))
    })

    test('stops in a tree that never ends', () => {
        const loop = fiber(0, {})
        loop.child = loop
        expect(MaxFibers).toBeGreaterThan(10_000)
        expect(findTypedSecrets([rootOf(loop)])).toEqual(new Set())
    })

    test('finds what the parts that draw a field keep in their state', () => {
        // React Native's own field keeps what was typed when nobody passes it a value, and puts the provider of a
        // context around the native field
        const field = withState(
            fiber(
                0,
                { secureTextEntry: true },
                fiber(10, { value: true }, fiber(5, { secureTextEntry: true })),
            ),
            hooks({ current: null }, 7, 'typed-hunter2', { selection: 1 }, ''),
        )
        const wrapper = withState(
            fiber(
                0,
                { secureTextEntry: true, value: 'wrapper-value' },
                fiber(
                    5,
                    { style: {} },
                    fiber(11, { secureTextEntry: true }, field),
                ),
            ),
            hooks('wrapper-state'),
        )
        const form = withState(
            fiber(1, { autoComplete: 'password' }, wrapper),
            { password: 'class-state', count: 3 },
        )
        // A page that keeps the text too, which the filter hides as it knows the text now
        const page = withState(fiber(0, {}, form), hooks('page-state'))
        const root = rootOf(linked(fiber(3, null, page)))

        expect(findTypedSecrets([root])).toEqual(
            new Set([
                'typed-hunter2',
                'wrapper-value',
                'wrapper-state',
                'class-state',
            ]),
        )
    })

    test('reads no parts above the first component without the props of the field', () => {
        const far = withState(
            fiber(
                0,
                { secureTextEntry: true },
                fiber(
                    0,
                    {},
                    fiber(5, { secureTextEntry: true, text: 'own text' }),
                ),
            ),
            hooks('far-state'),
        )
        expect(findTypedSecrets([rootOf(linked(fiber(3, null, far)))])).toEqual(
            new Set(['own text']),
        )
    })

    test('reads no state of a field that is no password field', () => {
        const field = withState(
            fiber(
                0,
                { placeholder: 'Name' },
                fiber(5, { placeholder: 'Name' }),
            ),
            hooks('a name'),
        )
        expect(
            findTypedSecrets([rootOf(linked(fiber(3, null, field)))]),
        ).toEqual(new Set())
    })

    test('stops in parts and hooks that never end', () => {
        const host = fiber(5, { secureTextEntry: true })
        const owner = withState(fiber(0, { secureTextEntry: true }), null)
        const hook: { memoizedState: unknown; next: unknown } = {
            memoizedState: 'looped',
            next: null,
        }
        hook.next = hook
        owner.memoizedState = hook
        host.return = owner
        owner.return = owner
        owner.child = host
        expect(MaxOwners).toBeLessThan(100)
        expect(MaxHooks).toBeLessThan(1000)
        expect(findTypedSecrets([rootOf(owner)])).toEqual(new Set(['looped']))
    })

    test('goes on past parts above a field that throw as they are read', () => {
        const owner = fiber(0, {})
        Object.defineProperty(owner, 'memoizedProps', {
            get() {
                throw new Error('broken')
            },
        })
        const broken = fiber(5, { secureTextEntry: true, text: 'first' })
        broken.return = owner
        const root = rootOf(
            fiber(
                3,
                null,
                fiber(5, { secureTextEntry: true, text: 'second' }),
                fiber(0, {}, broken),
            ),
        )
        expect(findTypedSecrets([root])).toEqual(new Set(['first', 'second']))
    })
})

describe('createTypedMemory', () => {
    test('keeps texts after their field went away, for one run', () => {
        let now = ['one', 'two']
        const read = createTypedMemory(() => now)
        expect(read()).toEqual(new Set(['one', 'two']))
        now = []
        expect(read()).toEqual(new Set(['one', 'two']))
        now = ['three']
        expect(read()).toEqual(new Set(['one', 'two', 'three']))
        expect(createTypedMemory(() => [])()).toEqual(new Set())
    })

    test('lets the oldest texts go, and keeps those that are still typed', () => {
        let now = Array.from(
            { length: MaxRemembered },
            (_, index) => `old ${index}`,
        )
        const read = createTypedMemory(() => now)
        read()
        now = ['old 0', 'new']
        const texts = read()
        expect(texts.size).toBe(MaxRemembered)
        expect(texts.has('old 0')).toBe(true)
        expect(texts.has('new')).toBe(true)
        expect(texts.has('old 1')).toBe(false)
    })

    test('keeps every text on screen, also past the limit', () => {
        let now = ['earlier']
        const read = createTypedMemory(() => now)
        read()
        now = Array.from(
            { length: MaxRemembered + 5 },
            (_, index) => `now ${index}`,
        )
        const texts = read()
        expect(texts.size).toBe(MaxRemembered + 5)
        expect(now.every(text => texts.has(text))).toBe(true)
        expect(texts.has('earlier')).toBe(false)
    })

    test('throws as reading the screen throws, so that nothing goes unchecked', () => {
        const read = createTypedMemory(() => {
            throw new Error('broken')
        })
        expect(() => read()).toThrow('broken')
    })
})
