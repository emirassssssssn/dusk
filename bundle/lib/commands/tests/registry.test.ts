import { describe, expect, test, vi } from 'vitest'
import { createCommandRegistry, placeOf, readArgs } from '../src/registry'
import type { Command } from '../src/command'

const command = (overrides: Partial<Command> = {}): Command => ({
    name: 'roll',
    description: 'Rolls a die',
    execute() {},
    ...overrides,
})

/** A list like the one Discord makes of its own commands. */
const builtIn = [{ id: '-1' }, { id: '-2' }, { id: '-7' }]

const ChatType = 1

describe('registration', () => {
    test('adds a command and takes it away again', () => {
        const registry = createCommandRegistry()
        const unregister = registry.register(command(), 'plugin.a')

        expect(registry.get('roll')).toMatchObject({ owner: 'plugin.a' })
        expect(registry.getEntries()).toHaveLength(1)

        unregister()
        expect(registry.getEntries()).toEqual([])
    })

    test('refuses a name that is taken, and names the owner', () => {
        const registry = createCommandRegistry()
        registry.register(command(), 'plugin.a')

        expect(() => registry.register(command(), 'plugin.b')).toThrow(
            'plugin "plugin.a"',
        )
    })

    test('an old unregister does not remove a newer command with the same name', () => {
        const registry = createCommandRegistry()
        const unregister = registry.register(command())
        unregister()

        registry.register(command({ description: 'New' }))
        unregister()

        expect(registry.get('roll')!.command.description).toBe('New')
    })

    test.each([
        ['an empty name', { name: '' }],
        ['upper case', { name: 'Roll' }],
        ['a space', { name: 'roll die' }],
        ['a slash', { name: '/roll' }],
        ['a long name', { name: 'a'.repeat(33) }],
        ['no description', { description: '' }],
        ['no execute', { execute: undefined as never }],
    ])('refuses %s', (_, overrides) => {
        expect(() =>
            createCommandRegistry().register(command(overrides)),
        ).toThrow()
    })

    test('refuses options that are not complete', () => {
        const registry = createCommandRegistry()
        const withOptions = (options: Command['options']) => () =>
            registry.register(command({ options }))

        expect(
            withOptions([
                { name: 'a', description: 'A' },
                { name: 'a', description: 'Again' },
            ]),
        ).toThrow('two options')
        expect(withOptions([{ name: 'A b', description: 'A' }])).toThrow()
        expect(withOptions([{ name: 'a', description: '' }])).toThrow(
            'no description',
        )
        expect(
            withOptions([
                { name: 'a', description: 'A', type: 'date' as 'string' },
            ]),
        ).toThrow('unknown type')
        expect(
            withOptions([
                {
                    name: 'a',
                    description: 'A',
                    choices: Array.from({ length: 26 }, (_, i) => ({
                        name: `${i}`,
                        value: i,
                    })),
                },
            ]),
        ).toThrow('choices')
        expect(registry.getEntries()).toEqual([])
    })
})

describe("the command in Discord's form", () => {
    test('has the fields of a built-in chat command', () => {
        const registry = createCommandRegistry()
        registry.register(command())

        expect(registry.get('roll')!.discord).toMatchObject({
            name: 'roll',
            untranslatedName: 'roll',
            displayName: 'roll',
            type: 1,
            inputType: 0,
            applicationId: '-1',
            description: 'Rolls a die',
            untranslatedDescription: 'Rolls a die',
            displayDescription: 'Rolls a die',
            options: [],
        })
    })

    test('descriptions follow the language', () => {
        let language = 'en'
        const registry = createCommandRegistry()
        registry.register(
            command({
                description: () => (language === 'en' ? 'Rolls' : 'Atar'),
                options: [
                    {
                        name: 'sides',
                        description: () =>
                            language === 'en' ? 'Sides' : 'Yüz',
                    },
                ],
            }),
        )
        const { discord } = registry.get('roll')!

        expect(discord.displayDescription).toBe('Rolls')
        expect(discord.options[0]!.displayDescription).toBe('Sides')

        language = 'tr'
        expect(discord.displayDescription).toBe('Atar')
        expect(discord.untranslatedDescription).toBe('Atar')
        expect(discord.options[0]!.description).toBe('Yüz')
    })

    test('options get the numbers of Discord, required ones first', () => {
        const registry = createCommandRegistry()
        registry.register(
            command({
                options: [
                    { name: 'text', description: 'T' },
                    { name: 'count', description: 'C', type: 'integer' },
                    { name: 'ratio', description: 'R', type: 'number' },
                    { name: 'flag', description: 'F', type: 'boolean' },
                    {
                        name: 'who',
                        description: 'W',
                        type: 'user',
                        isRequired: true,
                    },
                    { name: 'where', description: 'W', type: 'channel' },
                    { name: 'role', description: 'R', type: 'role' },
                ],
            }),
        )

        expect(
            registry
                .get('roll')!
                .discord.options.map(({ name, type, required }) => [
                    name,
                    type,
                    required,
                ]),
        ).toEqual([
            ['who', 6, true],
            ['text', 3, false],
            ['count', 4, false],
            ['ratio', 10, false],
            ['flag', 5, false],
            ['where', 7, false],
            ['role', 8, false],
        ])
    })

    test('choices and limits go over as they are', () => {
        const registry = createCommandRegistry()
        registry.register(
            command({
                options: [
                    {
                        name: 'size',
                        description: 'Size',
                        choices: [{ name: 'Big', value: 'big' }],
                        minLength: 1,
                        maxLength: 5,
                    },
                    { name: 'plain', description: 'Plain' },
                ],
            }),
        )
        const [size, plain] = registry.get('roll')!.discord.options

        expect(size).toMatchObject({
            choices: [{ name: 'Big', displayName: 'Big', value: 'big' }],
            minLength: 1,
            maxLength: 5,
        })
        expect(plain).not.toHaveProperty('choices')
        expect(plain).not.toHaveProperty('minValue')
    })

    test('the predicate follows isAvailable, and a throw hides the command', () => {
        const registry = createCommandRegistry()
        registry.register(command())
        registry.register(
            command({
                name: 'server',
                isAvailable: place => place.guildId !== undefined,
            }),
        )
        registry.register(
            command({
                name: 'broken',
                isAvailable() {
                    throw new Error('broken')
                },
            }),
        )
        const predicate = (name: string, context: object) =>
            registry.get(name)!.discord.predicate(context)

        expect(predicate('roll', {})).toBe(true)
        expect(predicate('server', { channel: { id: '1' } })).toBe(false)
        expect(
            predicate('server', { channel: { id: '1' }, guild: { id: '2' } }),
        ).toBe(true)
        expect(predicate('broken', {})).toBe(false)
    })

    test('execute hands over to the runner and returns nothing', () => {
        const registry = createCommandRegistry()
        registry.register(command())
        const { discord } = registry.get('roll')!
        const values = [{ name: 'sides', value: 6 }]
        const context = { channel: { id: '1' } }

        // Without a runner the command does nothing
        expect(discord.execute(values, context)).toBeUndefined()

        const runner = vi.fn(() => 'ignored')
        registry.setRunner(runner)

        expect(discord.execute(values, context)).toBeUndefined()
        expect(runner).toHaveBeenCalledExactlyOnceWith(
            registry.get('roll'),
            values,
            context,
        )
    })
})

describe("adding to Discord's list", () => {
    test('adds the commands after the built-in ones, with IDs below theirs', () => {
        const registry = createCommandRegistry()
        registry.register(command())
        registry.register(command({ name: 'flip' }))

        const list = registry.addTo(builtIn, [ChatType], false)

        expect(list.map(({ id }) => id)).toEqual(['-1', '-2', '-7', '-8', '-9'])
        expect(list.slice(0, 3)).toEqual(builtIn)
        expect(builtIn).toHaveLength(3)
    })

    test('a command keeps its ID and its object', () => {
        const registry = createCommandRegistry()
        registry.register(command())

        const [first] = registry.addTo(builtIn, [ChatType], false).slice(-1)
        registry.register(command({ name: 'flip' }))
        const again = registry.addTo([{ id: '-1' }], [ChatType], false)

        expect(again[1]).toBe(first)
        expect(again.map(({ id }) => id)).toEqual(['-1', '-8', '-9'])
    })

    test('counts from the lowest ID of all built-in commands, if known', () => {
        const registry = createCommandRegistry()
        registry.register(command())

        const list = registry.addTo([{ id: '-1' }], [ChatType], false, [
            { id: '-1' },
            { id: '-40' },
        ])

        expect(list.map(({ id }) => id)).toEqual(['-1', '-41'])
    })

    test('never gives an ID that a built-in command has', () => {
        const registry = createCommandRegistry()
        registry.register(command())
        registry.register(command({ name: 'flip' }))

        // The first list is short, the second one shows more built-in commands
        registry.addTo([{ id: '-1' }], [ChatType], false)
        const list = registry.addTo(
            [{ id: '-1' }, { id: '-2' }, { id: '-3' }],
            [ChatType],
            false,
        )

        const ids = list.map(({ id }) => id)
        expect(new Set(ids).size).toBe(ids.length)
    })

    test('starts below zero when Discord has no numbers', () => {
        const registry = createCommandRegistry()
        registry.register(command())

        const list = registry.addTo([{ id: 'abc' }, {}], [ChatType], false)
        expect(list.at(-1)!.id).toBe('-1')
    })

    test('gives the same list back when there is nothing to add', () => {
        const registry = createCommandRegistry()
        expect(registry.addTo(builtIn, [ChatType], false)).toBe(builtIn)

        registry.register(command())

        // Only commands that put text into the message
        expect(registry.addTo(builtIn, [ChatType], true)).toBe(builtIn)
        // Commands of the menus of users and messages
        expect(registry.addTo(builtIn, [2, 3], false)).toBe(builtIn)
        expect(registry.addTo(builtIn, undefined, false)).toBe(builtIn)
    })

    test('takes one kind in place of a list of kinds', () => {
        const registry = createCommandRegistry()
        registry.register(command())

        expect(registry.addTo(builtIn, ChatType, false)).toHaveLength(4)
    })

    test('a removed command is not added anymore', () => {
        const registry = createCommandRegistry()
        const unregister = registry.register(command())
        registry.addTo(builtIn, [ChatType], false)

        unregister()
        expect(registry.addTo(builtIn, [ChatType], false)).toBe(builtIn)
    })
})

describe('values of the options', () => {
    const options: Command['options'] = [
        { name: 'text', description: 'T' },
        { name: 'count', description: 'C', type: 'integer' },
        { name: 'ratio', description: 'R', type: 'number' },
        { name: 'flag', description: 'F', type: 'boolean' },
        { name: 'who', description: 'W', type: 'user' },
    ]

    test('reads each value as the kind of its option', () => {
        expect(
            readArgs(options, [
                { name: 'text', value: 'hello' },
                { name: 'count', value: '4.7' },
                { name: 'ratio', value: 0.5 },
                { name: 'flag', value: 'true' },
                { name: 'who', value: '123' },
                { name: 'unknown', value: 'x' },
            ]),
        ).toEqual({
            text: 'hello',
            count: 4,
            ratio: 0.5,
            flag: true,
            who: '123',
        })
    })

    test('leaves out what is missing or of the wrong kind', () => {
        expect(
            readArgs(options, [
                { name: 'text', value: { rich: true } },
                { name: 'count', value: 'many' },
                { name: 'ratio', value: '' },
                { name: 'flag', value: 'maybe' },
            ]),
        ).toEqual({})

        expect(readArgs(options, undefined)).toEqual({})
        expect(readArgs(undefined, [{ name: 'text', value: 'x' }])).toEqual({})
        expect(readArgs(options, [null as never])).toEqual({})
    })

    test('a number given for a text becomes a text', () => {
        expect(readArgs(options, [{ name: 'text', value: 5 }])).toEqual({
            text: '5',
        })
        expect(readArgs(options, [{ name: 'flag', value: false }])).toEqual({
            flag: false,
        })
    })
})

describe('place of a command', () => {
    test('reads the channel and the server', () => {
        const channel = { id: '1', guild_id: '2' }
        const guild = { id: '2' }

        expect(placeOf({ channel, guild })).toEqual({
            channelId: '1',
            guildId: '2',
            channel,
            guild,
        })
    })

    test('takes the server from the channel, and has none in a direct message', () => {
        expect(placeOf({ channel: { id: '1', guild_id: '2' } }).guildId).toBe(
            '2',
        )
        expect(
            placeOf({ channel: { id: '1', guild_id: null } }).guildId,
        ).toBeUndefined()
        expect(placeOf({}).channelId).toBe('')
    })
})
