import { describe, expect, test, vi } from 'vitest'
import {
    channelContextOf,
    guildContextOf,
    messageContextOf,
    userContextOf,
} from '../src/contexts'
import { createMenuRegistry } from '../src/registry'
import {
    addPopupItems,
    appendToFirstList,
    componentNameOf,
    insertAfter,
    replaceFirst,
} from '../src/tree'
import type { ElementLike, TreeTools } from '../src/tree'

/// TREES

const Mark = Symbol('element')

/** An element as a plain object, frozen like the ones Discord keeps between two draws. */
function el(
    type: unknown,
    props: Record<string, unknown> = {},
    key?: string,
): ElementLike {
    return Object.freeze({
        mark: Mark,
        type,
        key,
        props: Object.freeze({ ...props }),
    }) as ElementLike
}

const tools: TreeTools = {
    isElement: (value): value is ElementLike =>
        (value as { mark?: unknown } | null)?.mark === Mark,
    clone: (element, props) =>
        el(
            element.type,
            { ...element.props, ...props },
            element.key as string | undefined,
        ),
}

/** The tree as text: `Type(child, child)`. */
function show(node: unknown): string {
    if (Array.isArray(node)) return `[${node.map(show).join(', ')}]`
    if (!tools.isElement(node)) return String(node)

    const name = typeof node.type === 'function' ? node.type.name : node.type
    const { children } = node.props
    return children === undefined
        ? String(name)
        : `${String(name)}(${show(children)})`
}

const added = el('Added')

describe('appendToFirstList', () => {
    test('adds after the groups, below wrappers with one child', () => {
        const groups = Object.freeze([
            el('Group', {}, 'a'),
            el('Group', {}, 'b'),
        ])
        const sheet = el('Provider', {
            children: el('Sheet', { header: el('Header'), children: groups }),
        })

        const next = appendToFirstList(sheet, tools, added)

        expect(show(next)).toBe('Provider(Sheet([Group, Group, Added]))')
        // Discord's own tree stays as it was
        expect(show(sheet)).toBe('Provider(Sheet([Group, Group]))')
        expect(groups).toHaveLength(2)
    })

    test('keeps the other props of the copied elements', () => {
        const header = el('Header')
        const sheet = el('Sheet', { header, children: [el('Group')] }, 'key')

        const next = appendToFirstList(sheet, tools, added) as ElementLike

        expect(next.props.header).toBe(header)
        expect(next.key).toBe('key')
    })

    test('takes the first list, not a list of rows inside a group', () => {
        const sheet = el('Sheet', {
            children: [el('Group', { children: [el('Row'), el('Row')] })],
        })

        expect(show(appendToFirstList(sheet, tools, added))).toBe(
            'Sheet([Group([Row, Row]), Added])',
        )
    })

    test('gives nothing for a tree without a list', () => {
        expect(appendToFirstList(null, tools, added)).toBeUndefined()
        expect(appendToFirstList('text', tools, added)).toBeUndefined()
        expect(appendToFirstList(el('Sheet'), tools, added)).toBeUndefined()
        expect(
            appendToFirstList(
                el('A', { children: el('B', { children: 'text' }) }),
                tools,
                added,
            ),
        ).toBeUndefined()
    })

    test('stops at the depth it was given', () => {
        const deep = el('A', {
            children: el('B', { children: el('C', { children: [el('Row')] }) }),
        })

        expect(appendToFirstList(deep, tools, added, 1)).toBeUndefined()
        expect(show(appendToFirstList(deep, tools, added, 2))).toBe(
            'A(B(C([Row, Added])))',
        )
    })
})

describe('insertAfter', () => {
    function Unread() {}
    function Primary() {}
    function Secondary() {}
    function Developer() {}

    const guildSheet = () =>
        el('BottomSheet', {
            children: el('Scroll', {
                children: [
                    el('Container', {
                        children: [
                            el('Header'),
                            el('Actions', {
                                children: [
                                    el(Unread),
                                    el(Primary),
                                    false,
                                    el(Secondary),
                                    el(Developer),
                                ],
                            }),
                        ],
                    }),
                    el('CloseButton'),
                ],
            }),
        })

    const isNamed = (name: string) => (child: ElementLike) =>
        componentNameOf(child.type) === name

    test('adds right after the child it looks for, deep in the tree', () => {
        const sheet = guildSheet()
        const next = insertAfter(sheet, tools, isNamed('Secondary'), added)

        expect(show(next)).toBe(
            'BottomSheet(Scroll([Container([Header, Actions([Unread, Primary, false, Secondary, Added, Developer])]), CloseButton]))',
        )
        expect(show(sheet)).not.toContain('Added')
    })

    test('takes the last child that fits', () => {
        const list = el('List', {
            children: [el(Primary), el('Other'), el(Primary), el('Last')],
        })

        expect(show(insertAfter(list, tools, isNamed('Primary'), added))).toBe(
            'List([Primary, Other, Primary, Added, Last])',
        )
    })

    test('gives nothing when no child fits', () => {
        expect(
            insertAfter(guildSheet(), tools, isNamed('Gone'), added),
        ).toBeUndefined()
    })
})

describe('addPopupItems', () => {
    const trigger = () => null
    const item = (label: string) => ({ label, action() {} })
    const labels = (tree: unknown) => {
        let found: unknown
        replaceFirst(tree, tools, 8, element => {
            if (Array.isArray(element.props.items)) found = element.props.items
            return undefined
        })
        return JSON.stringify(found, (key, value) =>
            key === 'action' ? undefined : value,
        )
    }

    test('adds a group to a menu with groups', () => {
        const menu = el('ContextMenu', {
            items: [[item('Copy')], [item('Block')]],
            children: trigger,
        })
        const tree = el('Provider', {
            children: [el('View', { children: menu }), el('Tooltip')],
        })

        const next = addPopupItems(tree, tools, [item('Mine')])

        expect(labels(next)).toBe(
            '[[{"label":"Copy"}],[{"label":"Block"}],[{"label":"Mine"}]]',
        )
        expect(menu.props.items).toHaveLength(2)
    })

    test('adds to the end of a menu with a plain list', () => {
        const menu = el('ContextMenu', {
            items: [item('Copy')],
            children: trigger,
        })

        expect(labels(addPopupItems(menu, tools, [item('Mine')]))).toBe(
            '[{"label":"Copy"},{"label":"Mine"}]',
        )
    })

    test('gives nothing for a tree without a pop-up menu', () => {
        // A list of items without the function that draws the button is something else
        const list = el('List', { items: [item('Row')], children: el('Row') })

        expect(addPopupItems(list, tools, [item('Mine')])).toBeUndefined()
        expect(addPopupItems(null, tools, [item('Mine')])).toBeUndefined()
    })
})

describe('componentNameOf', () => {
    function Rows() {}

    test('reads the name below memo and forwardRef', () => {
        expect(componentNameOf(Rows)).toBe('Rows')
        expect(componentNameOf({ type: Rows })).toBe('Rows')
        expect(componentNameOf({ type: { render: Rows } })).toBe('Rows')
        expect(componentNameOf({ displayName: 'Shown', type: Rows })).toBe(
            'Shown',
        )
    })

    test('has no name for other things', () => {
        expect(componentNameOf('View')).toBeUndefined()
        expect(componentNameOf(undefined)).toBeUndefined()
        expect(componentNameOf(() => {})).toBeUndefined()
        expect(componentNameOf({})).toBeUndefined()
    })
})

/// ITEMS

describe('menu items', () => {
    type Context = { id: string; isOwn?: boolean }
    const context: Context = { id: '1' }

    test('gives the items in their order, then in the order they came', () => {
        const menu = createMenuRegistry<Context>()
        menu.add({ id: 'late', label: 'Late', order: 10, onPress() {} })
        menu.add({ id: 'first', label: 'First', onPress() {} })
        menu.add({ id: 'second', label: 'Second', onPress() {} })
        menu.add({ id: 'early', label: 'Early', order: -1, onPress() {} })

        expect(menu.getItems(context).map(({ label }) => label)).toEqual([
            'Early',
            'First',
            'Second',
            'Late',
        ])
    })

    test('makes the label and the visibility for what the menu is about', () => {
        const menu = createMenuRegistry<Context>()
        menu.add({
            id: 'delete',
            label: ({ id }) => `Delete ${id}`,
            kind: 'danger',
            icon: 'TrashIcon',
            isVisible: ({ isOwn }) => isOwn === true,
            onPress() {},
        })

        expect(menu.getItems(context)).toEqual([])
        expect(menu.getItems({ id: '7', isOwn: true })).toEqual([
            expect.objectContaining({
                label: 'Delete 7',
                icon: 'TrashIcon',
                isDanger: true,
            }),
        ])
    })

    test('run hands the context to the item', () => {
        const menu = createMenuRegistry<Context>()
        const onPress = vi.fn()
        menu.add({ id: 'a', label: 'A', onPress })

        menu.getItems(context)[0]!.run()
        expect(onPress).toHaveBeenCalledExactlyOnceWith(context)
    })

    test('every item of a menu has its own key', () => {
        const menu = createMenuRegistry<Context>()
        menu.add({ id: 'same', label: 'Core', onPress() {} })
        menu.add({ id: 'same', label: 'A', onPress() {} }, 'plugin.a')
        menu.add({ id: 'same', label: 'B', onPress() {} }, 'plugin.b')

        const keys = menu.getItems(context).map(({ key }) => key)
        expect(new Set(keys).size).toBe(3)
    })

    test('refuses the same ID twice for one owner', () => {
        const menu = createMenuRegistry<Context>()
        menu.add({ id: 'a', label: 'A', onPress() {} }, 'plugin.a')

        expect(() =>
            menu.add({ id: 'a', label: 'Again', onPress() {} }, 'plugin.a'),
        ).toThrow('already exists')
    })

    test.each([
        ['no ID', { label: 'A', onPress() {} }],
        ['no label', { id: 'a', onPress() {} }],
        ['no onPress', { id: 'a', label: 'A' }],
    ])('refuses an item with %s', (_, item) => {
        expect(() => createMenuRegistry().add(item as never)).toThrow()
    })

    test('takes an item away, and an old remove leaves a new item alone', () => {
        const menu = createMenuRegistry<Context>()
        const remove = menu.add({ id: 'a', label: 'Old', onPress() {} })
        expect(menu.size).toBe(1)

        remove()
        expect(menu.size).toBe(0)

        menu.add({ id: 'a', label: 'New', onPress() {} })
        remove()
        expect(menu.getItems(context)[0]!.label).toBe('New')
    })

    test('an item that throws stays out, and the others show', () => {
        const onError = vi.fn()
        const menu = createMenuRegistry<Context>(onError)
        const broken = new Error('broken')

        menu.add(
            {
                id: 'label',
                label() {
                    throw broken
                },
                onPress() {},
            },
            'plugin.a',
        )
        menu.add({
            id: 'visible',
            label: 'Hidden',
            isVisible() {
                throw broken
            },
            onPress() {},
        })
        menu.add({ id: 'empty', label: () => '', onPress() {} })
        menu.add({ id: 'fine', label: 'Fine', onPress() {} })

        expect(menu.getItems(context).map(({ label }) => label)).toEqual([
            'Fine',
        ])
        expect(onError).toHaveBeenCalledWith(broken, 'plugin.a')
        expect(onError).toHaveBeenCalledWith(broken, undefined)
    })

    test('an error in onPress goes to the handler with the owner', () => {
        const onError = vi.fn()
        const menu = createMenuRegistry<Context>(onError)
        const broken = new Error('broken')
        menu.add(
            {
                id: 'a',
                label: 'A',
                onPress() {
                    throw broken
                },
            },
            'plugin.a',
        )

        expect(() => menu.getItems(context)[0]!.run()).not.toThrow()
        expect(onError).toHaveBeenCalledExactlyOnceWith(broken, 'plugin.a')
    })

    test('a handler that throws does not break the menu', () => {
        const menu = createMenuRegistry<Context>(() => {
            throw new Error('handler')
        })
        menu.add({
            id: 'a',
            label() {
                throw new Error('broken')
            },
            onPress() {},
        })

        expect(menu.getItems(context)).toEqual([])
    })
})

/// CONTEXTS

describe('contexts', () => {
    const channel = { id: '20', guild_id: '30' }
    const dm = { id: '21', guild_id: null }

    test('reads a message with its channel, server and author', () => {
        const message = {
            id: '10',
            channel_id: '20',
            content: 'hello',
            author: { id: '40' },
        }

        expect(messageContextOf({ message, channel })).toEqual({
            message,
            messageId: '10',
            channel,
            channelId: '20',
            guildId: '30',
            authorId: '40',
            content: 'hello',
        })
    })

    test('a message in a direct message has no server', () => {
        const context = messageContextOf({
            message: { id: '10', content: '' },
            channel: dm,
        })

        expect(context?.guildId).toBeUndefined()
        expect(context?.channelId).toBe('21')
        expect(context?.authorId).toBeUndefined()
    })

    test('falls back to the channel ID of the message', () => {
        expect(
            messageContextOf({ message: { id: '10', channel_id: '20' } }),
        ).toMatchObject({ channelId: '20', content: '' })
    })

    test('reads a channel and a server', () => {
        expect(channelContextOf({ channel })).toEqual({
            channel,
            channelId: '20',
            guildId: '30',
        })
        expect(channelContextOf({ channel: dm })?.guildId).toBeUndefined()

        const guild = { id: '30', name: 'Server' }
        expect(guildContextOf({ guild })).toEqual({ guild, guildId: '30' })
    })

    test('reads a user, with the server from where Discord has it', () => {
        const user = { id: '40' }

        expect(userContextOf({ user })).toEqual({
            user,
            userId: '40',
            channel: undefined,
            channelId: undefined,
            guildId: undefined,
        })
        expect(userContextOf({ user, guild_id: '30' })?.guildId).toBe('30')
        expect(
            userContextOf({ user, displayProfile: { guildId: '31' } })?.guildId,
        ).toBe('31')
        expect(userContextOf({ user, channel })).toMatchObject({
            channelId: '20',
            guildId: '30',
        })
    })

    test.each([
        ['no props', undefined],
        ['empty props', {}],
        [
            'a record without an ID',
            { message: {}, channel: {}, guild: {}, user: {} },
        ],
        [
            'an ID that is no text',
            {
                message: { id: 1 },
                channel: { id: 2 },
                guild: { id: 3 },
                user: { id: 4 },
            },
        ],
    ])('gives nothing for %s', (_, props) => {
        expect(messageContextOf(props)).toBeUndefined()
        expect(channelContextOf(props)).toBeUndefined()
        expect(guildContextOf(props)).toBeUndefined()
        expect(userContextOf(props)).toBeUndefined()
    })
})
