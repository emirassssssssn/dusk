import { describe, expect, test, vi } from 'vitest'

// The tests have no `~` paths
vi.mock('~/console/text', () => import('../../console/text'))
vi.mock('~/inspector/details', () => import('../../inspector/details'))

const {
    createDevToolsFilter,
    filterOperations,
    Hidden,
    MaxDepth,
    UncheckedMessageError,
} = await import('../filter')

// Made from pieces, so no secret scanner takes them for real ones
const userToken = [`MTA${'x'.repeat(21)}`, 'GaBcDe', 'z'.repeat(38)].join('.')
const typed = ['hunter', '2', 'secret'].join('')

/** A table of texts as DevTools writes it: the length of each, then its code points. */
const table = (...texts: string[]) =>
    texts.flatMap(text => {
        const codes = [...text].map(char => char.codePointAt(0)!)
        return [codes.length, ...codes]
    })

/** An update of the tree with these texts, and what DevTools puts after them. */
function operations(texts: string[], rest: number[] = [1, 2, 3]) {
    const strings = table(...texts)
    return [1, 11, strings.length, ...strings, ...rest]
}

function readTexts(ops: unknown[]) {
    const end = 3 + (ops[2] as number)
    const texts: string[] = []
    for (let index = 3; index < end; ) {
        const length = ops[index] as number
        texts.push(
            String.fromCodePoint(
                ...(ops.slice(index + 1, index + 1 + length) as number[]),
            ),
        )
        index += 1 + length
    }
    return { texts, rest: ops.slice(end) }
}

const dehydrated = (data: unknown, cleaned: unknown[] = []) => ({
    data,
    cleaned,
    unserializable: [],
})

describe('filterOperations', () => {
    test('keeps an update without secrets as it is', () => {
        const ops = operations(['View', 'Text', 'ChatInput 😀'])
        expect(filterOperations(ops)).toBe(ops)
    })

    test('hides a secret in the name of a part, and keeps the rest', () => {
        const ops = operations(['View', `key ${userToken}`, 'Text'], [9, 8, 7])
        const { texts, rest } = readTexts(filterOperations(ops))
        expect(texts).toEqual(['View', 'key [token]', 'Text'])
        expect(rest).toEqual([9, 8, 7])
        expect(JSON.stringify(filterOperations(ops))).not.toContain('MTA')
    })

    test('keeps the renderer and the root', () => {
        const filtered = filterOperations(operations([userToken]))
        expect(filtered.slice(0, 2)).toEqual([1, 11])
    })

    test.each([
        ['no list', {}],
        ['too short', [1, 2]],
        ['a table longer than the update', [1, 2, 10, 1, 65]],
        ['a text longer than the table', [1, 2, 2, 5, 65]],
        ['a broken length', [1, 2, 2, -1, 65]],
        ['no code point', [1, 2, 2, 1, 0x110000]],
        ['a fraction', [1, 2, 2, 1, 65.5]],
        ['a table size that is no number', [1, 2, '2', 1, 65]],
        ['a table size below zero', [1, 2, -2, 1, 65]],
    ])('refuses an update with %s', (_, ops) => {
        expect(() => filterOperations(ops)).toThrow(UncheckedMessageError)
    })

    test('reads long names', () => {
        const name = 'n'.repeat(10_000)
        const { texts } = readTexts(
            filterOperations(operations([name, userToken])),
        )
        expect(texts).toEqual([name, '[token]'])
    })
})

describe('createDevToolsFilter', () => {
    test('hides secrets in the texts of any message', () => {
        const filter = createDevToolsFilter().filter('saveToClipboard', {
            value: `copied ${userToken}`,
        })
        expect(filter).toEqual({ value: 'copied [token]' })
    })

    test('hides the value of a key named like a secret, whatever it holds', () => {
        const filtered = createDevToolsFilter().filter('anything', {
            token: 12345,
            password: { a: 'b' },
            accessToken: ['x'],
            hasToken: true,
            tokenless: null,
            name: 'fine',
        })
        expect(filtered).toEqual({
            token: Hidden,
            password: Hidden,
            accessToken: Hidden,
            hasToken: true,
            tokenless: null,
            name: 'fine',
        })
    })

    test('hides secrets in keys too', () => {
        const filtered = createDevToolsFilter().filter('anything', {
            [userToken]: 1,
        }) as Record<string, unknown>
        expect(Object.keys(filtered)).toEqual(['[token]'])
    })

    test('hides what is too deep to read', () => {
        let value: unknown = 'end'
        for (let i = 0; i < MaxDepth + 5; i++) value = { next: value }
        expect(
            JSON.stringify(createDevToolsFilter().filter('x', value)),
        ).toContain(Hidden)
    })

    test('filters the updates of the tree', () => {
        const filtered = createDevToolsFilter().filter(
            'operations',
            operations([userToken]),
        ) as unknown[]
        expect(readTexts(filtered).texts).toEqual(['[token]'])
        expect(() => createDevToolsFilter().filter('operations', [1])).toThrow(
            UncheckedMessageError,
        )
    })

    test('filters the updates in the data of the profiler', () => {
        const filtered = createDevToolsFilter().filter('profilingData', {
            dataForRoots: [
                {
                    displayName: `root ${userToken}`,
                    operations: [operations([userToken])],
                },
            ],
            rendererID: 1,
        }) as {
            dataForRoots: { displayName: string; operations: unknown[][] }[]
        }
        const [root] = filtered.dataForRoots
        expect(root!.displayName).toBe('root [token]')
        expect(readTexts(root!.operations[0]!).texts).toEqual(['[token]'])
    })

    test.each([
        ['roots that are no list', { dataForRoots: {} }],
        ['a root that is no object', { dataForRoots: [1] }],
        ['updates that are no list', { dataForRoots: [{ operations: 1 }] }],
        ['a broken update', { dataForRoots: [{ operations: [[1]] }] }],
    ])('refuses data of the profiler with %s', (_, payload) => {
        expect(() =>
            createDevToolsFilter().filter('profilingData', payload),
        ).toThrow(UncheckedMessageError)
    })
})

describe('inspected parts', () => {
    function inspected(props: unknown, extra: Record<string, unknown> = {}) {
        return {
            type: 'full-data',
            id: 42,
            responseID: 1,
            value: {
                id: 42,
                displayName: 'TextInput',
                props: dehydrated(props, [['style']]),
                state: dehydrated({ text: typed, count: 3 }),
                hooks: dehydrated([
                    { id: 0, name: 'State', value: typed, subHooks: [] },
                    {
                        id: null,
                        name: 'Custom',
                        value: undefined,
                        subHooks: [
                            { id: 1, name: 'Ref', value: typed, subHooks: [] },
                        ],
                    },
                ]),
                ...extra,
            },
        }
    }

    test('shows a part as it is when it has no secret', () => {
        const filtered = createDevToolsFilter().filter(
            'inspectedElement',
            inspected({ value: 'hello', placeholder: 'Message' }),
        ) as ReturnType<typeof inspected>

        expect(filtered.value.props.data).toEqual({
            value: 'hello',
            placeholder: 'Message',
        })
        expect(filtered.value.props.cleaned).toEqual([['style']])
        expect(filtered.value.state.data).toEqual({ text: typed, count: 3 })
    })

    test('shows nothing of what was typed in a password field', () => {
        const filtered = createDevToolsFilter().filter(
            'inspectedElement',
            inspected({
                secureTextEntry: true,
                value: typed,
                defaultValue: typed,
                placeholder: 'Password',
            }),
        )
        const text = JSON.stringify(filtered)
        expect(text).not.toContain(typed)

        const { value } = filtered as ReturnType<typeof inspected>
        expect(value.props.data).toEqual({
            secureTextEntry: true,
            value: Hidden,
            defaultValue: Hidden,
            placeholder: 'Password',
        })
        expect(value.state.data).toEqual({ text: Hidden, count: Hidden })
        expect(value.hooks.data).toEqual([
            { id: 0, name: 'State', value: Hidden, subHooks: [] },
            {
                id: null,
                name: 'Custom',
                value: undefined,
                subHooks: [{ id: 1, name: 'Ref', value: Hidden, subHooks: [] }],
            },
        ])
    })

    test.each([
        ['a field for a one-time code', { textContentType: 'oneTimeCode' }],
        [
            'a field that fills in passwords',
            { autoComplete: 'current-password' },
        ],
    ])('takes %s for a password field', (_, props) => {
        const filtered = createDevToolsFilter().filter(
            'inspectedElement',
            inspected({ ...props, value: typed }),
        )
        expect(JSON.stringify(filtered)).not.toContain(typed)
    })

    test('keeps hiding the values of a password field that come one at a time', () => {
        const filter = createDevToolsFilter()
        filter.filter('inspectedElement', inspected({ secureTextEntry: true }))

        for (const path of [
            ['props', 'value'],
            ['props'],
            ['state', 'text'],
            ['hooks', 0, 'value'],
        ]) {
            const filtered = filter.filter('inspectedElement', {
                type: 'hydrated-path',
                id: 42,
                responseID: 2,
                path,
                value: dehydrated({ nested: typed }),
            })
            expect(JSON.stringify(filtered)).not.toContain(typed)
        }

        // What can't hold what was typed still shows
        const style = filter.filter('inspectedElement', {
            type: 'hydrated-path',
            id: 42,
            responseID: 3,
            path: ['props', 'style'],
            value: dehydrated({ color: 'red' }),
        }) as { value: { data: unknown } }
        expect(style.value.data).toEqual({ color: 'red' })
    })

    test('forgets a part that is no password field anymore', () => {
        const filter = createDevToolsFilter()
        filter.filter('inspectedElement', inspected({ secureTextEntry: true }))
        filter.filter('inspectedElement', inspected({ secureTextEntry: false }))

        const filtered = filter.filter('inspectedElement', {
            type: 'hydrated-path',
            id: 42,
            responseID: 4,
            path: ['state', 'text'],
            value: dehydrated('shown'),
        }) as { value: { data: unknown } }
        expect(filtered.value.data).toBe('shown')
    })

    test('drops paths that point into a hidden value, and filters the rest', () => {
        const filtered = createDevToolsFilter().filter(
            'inspectedElement',
            inspected({ session: { id: 'x' }, list: [1] }, {}),
        ) as ReturnType<typeof inspected>
        expect(filtered.value.props.data).toEqual({
            session: { id: 'x' },
            list: [1],
        })

        const withPaths = createDevToolsFilter().filter('inspectedElement', {
            type: 'full-data',
            id: 1,
            value: {
                props: {
                    data: { credentials: { user: 'a' }, other: {} },
                    cleaned: [
                        ['credentials', 'user'],
                        ['other', userToken],
                    ],
                    unserializable: [],
                },
            },
        }) as { value: { props: { data: unknown; cleaned: unknown[] } } }
        expect(withPaths.value.props.data).toEqual({
            credentials: Hidden,
            other: {},
        })
        expect(withPaths.value.props.cleaned).toEqual([['other', '[token]']])
    })

    test('hides secrets in the other fields of a part', () => {
        const filtered = createDevToolsFilter().filter(
            'inspectedElement',
            inspected({}, { displayName: `Chat ${userToken}`, key: userToken }),
        ) as { value: { displayName: string; key: string } }
        expect(filtered.value.displayName).toBe('Chat [token]')
        expect(filtered.value.key).toBe('[token]')
    })
})

describe('what was typed in a password field now', () => {
    const typedNow = () => new Set([typed, '12'])

    test('is hidden in the values of any part, also inside a longer text', () => {
        const filter = createDevToolsFilter({ typedSecrets: typedNow })
        const filtered = filter.filter('inspectedElement', {
            type: 'full-data',
            id: 3,
            value: {
                props: dehydrated({ label: 'fine', draft: `x ${typed} y` }),
                state: dehydrated({ password2: 'other', copy: typed }),
                hooks: dehydrated([
                    { id: 0, name: 'State', value: typed, subHooks: [] },
                ]),
            },
        })
        expect(JSON.stringify(filtered)).not.toContain(typed)
        const { value } = filtered as {
            value: { props: { data: unknown }; state: { data: unknown } }
        }
        expect(value.props.data).toEqual({ label: 'fine', draft: Hidden })
        expect((value.state.data as { copy: string }).copy).toBe(Hidden)
    })

    test('hides a short one only as a whole text', () => {
        const filtered = createDevToolsFilter({
            typedSecrets: typedNow,
        }).filter('inspectedElement', {
            type: 'full-data',
            id: 3,
            value: { props: dehydrated({ count: '12', label: 'page 12' }) },
        }) as { value: { props: { data: unknown } } }
        expect(filtered.value.props.data).toEqual({
            count: Hidden,
            label: 'page 12',
        })
    })

    test('is hidden in the values of a part that come one at a time', () => {
        const filtered = createDevToolsFilter({
            typedSecrets: typedNow,
        }).filter('inspectedElement', {
            type: 'hydrated-path',
            id: 4,
            path: ['hooks', 0, 'value'],
            value: dehydrated({ draft: typed, label: 'fine' }),
        })
        expect(JSON.stringify(filtered)).not.toContain(typed)
        expect((filtered as { value: { data: unknown } }).value.data).toEqual({
            draft: Hidden,
            label: 'fine',
        })
    })

    test('is hidden in values that DevTools sent without their wrapping', () => {
        const filtered = createDevToolsFilter({
            typedSecrets: typedNow,
        }).filter('inspectedElement', {
            type: 'full-data',
            id: 5,
            value: { props: { draft: typed, token: 'x' }, state: null },
        }) as { value: { props: unknown; state: unknown } }
        expect(filtered.value.props).toEqual({ draft: Hidden, token: Hidden })
        expect(filtered.value.state).toBeNull()
    })

    test('is hidden in a value that the computer copies', () => {
        const filtered = createDevToolsFilter({
            typedSecrets: typedNow,
        }).filter('saveToClipboard', { value: JSON.stringify(typed) })
        expect(filtered).toEqual({ value: Hidden })
    })

    test('is hidden in the JSON of a copied value, whatever JSON escapes in it', () => {
        const odd = ['pa"ss', 'w0rd!'].join('')
        const path = ['C:\\pass', '1234'].join('')
        const filter = createDevToolsFilter({
            typedSecrets: () => new Set([odd, path, 'abc', `tab\there`]),
        })
        // As DevTools writes a copied value
        const copy = (value: unknown) =>
            filter.filter('saveToClipboard', JSON.stringify(value, null, 2))

        const filtered = copy({
            draft: odd,
            file: `in ${path}`,
            short: 'abc',
            other: `tab\there`,
            token: 'a token',
            fine: 'kept',
        }) as string
        expect(JSON.parse(filtered)).toEqual({
            draft: Hidden,
            file: Hidden,
            short: Hidden,
            other: Hidden,
            token: Hidden,
            fine: 'kept',
        })
        // In the form that DevTools gave
        expect(filtered).toBe(JSON.stringify(JSON.parse(filtered), null, 2))
        expect(copy('abc')).toBe(JSON.stringify(Hidden))
        expect(copy(['abcd', 12])).toBe(JSON.stringify(['abcd', 12], null, 2))
    })

    test('is hidden in a copied value that is no JSON', () => {
        const filter = createDevToolsFilter({ typedSecrets: typedNow })
        expect(filter.filter('saveToClipboard', 'undefined')).toBe('undefined')
        expect(filter.filter('saveToClipboard', `function ${typed}() {}`)).toBe(
            Hidden,
        )
    })

    test('is hidden in what a screen waits for', () => {
        const filter = createDevToolsFilter({ typedSecrets: typedNow })
        const full = filter.filter('inspectedScreen', {
            type: 'full-data',
            id: 1,
            responseID: 2,
            value: {
                id: 1,
                props: null,
                state: null,
                hooks: null,
                suspendedBy: dehydrated([
                    { name: 'login', value: { draft: typed, kept: 'fine' } },
                ]),
                errors: [[`failed for ${typed}`, 1]],
            },
        })
        expect(JSON.stringify(full)).not.toContain(typed)
        expect(JSON.stringify(full)).toContain('fine')

        const path = filter.filter('inspectedScreen', {
            type: 'hydrated-path',
            id: 1,
            path: ['suspendedBy', 0, 'value'],
            value: dehydrated({ draft: typed }),
        })
        expect(JSON.stringify(path)).not.toContain(typed)
    })

    test('is read only for messages with values of parts', () => {
        const typedSecrets = vi.fn(typedNow)
        const filter = createDevToolsFilter({ typedSecrets })
        filter.filter('operations', operations(['View']))
        filter.filter('backendVersion', '8.0.1')
        expect(typedSecrets).not.toHaveBeenCalled()
        filter.filter('inspectedElement', { type: 'not-found', id: 1 })
        expect(typedSecrets).toHaveBeenCalledOnce()
    })

    test('stops a message when it can not be read', () => {
        const filter = createDevToolsFilter({
            typedSecrets: () => {
                throw new Error('broken')
            },
        })
        expect(() =>
            filter.filter('inspectedElement', {
                type: 'full-data',
                id: 1,
                value: {},
            }),
        ).toThrow(UncheckedMessageError)
    })
})
