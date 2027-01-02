import { beforeEach, describe, expect, it, vi } from 'vitest'

const app = vi.hoisted(() => ({
    callable: undefined as Record<string, (...args: any[]) => void> | undefined,
    logs: [] as string[],
}))

vi.mock('../../native/app', () => ({
    callApp: vi.fn(),
    appWindow: () => ({ locale: 'en-US' }),
}))
vi.mock('../../native/theme', () => ({
    onThemeChange: vi.fn(),
    repaintTheme: vi.fn(),
    setShownTheme: vi.fn(),
    themeBase: () => 'dark',
}))
vi.mock('../../host', () => ({
    hostLog: (_level: number, text: string) => app.logs.push(text),
    hostNow: () => 0,
    LogLevel: { Trace: 0, Info: 1, Warn: 2, Error: 3 },
}))
vi.mock('../../env/console', () => ({ describe: String }))
vi.mock('../../env/bridge', () => ({
    registerCallable: (name: string, make: () => any) => {
        if (name === 'DuskcordPhoenixDiscord') app.callable = make()
    },
}))
vi.mock('../overlays', () => ({ watchAlerts: vi.fn() }))
vi.mock('../../screens/views', () => ({
    screensOn: () => false,
    listen: () => () => {},
}))

import { allModules } from '../../metro/table'
import '../../modules/stores'
import { FluxDispatcher } from '../flux'
import {
    ChannelMessages,
    forgetMessages,
    keepMessages,
    keptMessages,
    MaxMessages,
    MaxOpened,
    MaxUnopened,
    MessageRecord,
} from '../history'
import type { Payload } from '../flux'

const Me = '1'
const gateway = () => app.callable!

/** A store as a plugin gets it: the default export of its module. */
const storeNamed = (name: string) =>
    (
        allModules().find(module => module.name === name)!.make!() as {
            default: any
        }
    ).default

const store = () => storeNamed('MessageStore')

const author = (id: string, more: Record<string, unknown> = {}) => ({
    id,
    username: `user${id}`,
    global_name: `User ${id}`,
    avatar: null,
    discriminator: '0',
    ...more,
})

const raw = (
    id: string,
    channel = '50',
    more: Record<string, unknown> = {},
) => ({
    id,
    channel_id: channel,
    type: 0,
    content: `text ${id}`,
    author: author('2'),
    timestamp: '2027-01-02T00:00:00.000000+00:00',
    edited_timestamp: null,
    attachments: [],
    embeds: [],
    mentions: [],
    mention_roles: [],
    mention_everyone: false,
    flags: 0,
    pinned: false,
    tts: false,
    ...more,
})

const event = (kind: string, d: object) =>
    gateway().event!(kind, JSON.stringify({ t: kind, s: 1, op: 0, d }))

const load = (channel: string, messages: object[], page: object = {}) =>
    gateway().loaded!('load', channel, JSON.stringify(messages), page)

const ids = (channel: string) =>
    store()
        .getMessages(channel)
        .map((message: MessageRecord) => message.id)

/** The actions that went by while `run` ran. */
function actions(run: () => void): Payload[] {
    const seen: Payload[] = []
    const dispatch = FluxDispatcher.dispatch
    FluxDispatcher.dispatch = payload => {
        seen.push(payload)
        return dispatch.call(FluxDispatcher, payload)
    }
    try {
        run()
    } finally {
        FluxDispatcher.dispatch = dispatch
    }
    return seen
}

beforeEach(() => {
    forgetMessages()
    app.logs.length = 0
    gateway().ready!(
        author(Me),
        [
            {
                id: '40',
                name: 'Server',
                channels: [
                    { id: '50', type: 0, name: 'general' },
                    { id: '51', type: 0, name: 'other' },
                ],
            },
        ],
        [{ id: '60', type: 1 }],
    )
})

describe('the messages that Phoenix loads', () => {
    it('are in the store, oldest first, as records with the names of Discord', () => {
        load('50', [
            raw('102', '50', {
                edited_timestamp: '2027-01-02T00:01:00.000000+00:00',
                mentions: [author(Me)],
                message_reference: { channel_id: '50', message_id: '101' },
                sticker_items: [{ id: '9', name: 'wave' }],
            }),
            raw('101'),
        ])

        expect(ids('50')).toEqual(['101', '102'])
        const message = store().getMessage('50', '102')
        expect(message).toBeInstanceOf(MessageRecord)
        expect(message).toMatchObject({
            content: 'text 102',
            channel_id: '50',
            state: 'SENT',
            mentions: [Me],
            mentioned: true,
            messageReference: { channel_id: '50', message_id: '101' },
            stickerItems: [{ id: '9', name: 'wave' }],
            author: { id: '2', username: 'user2', globalName: 'User 2' },
        })
        expect(message.isEdited()).toBe(true)
        expect(message.timestamp.valueOf()).toBe(Date.UTC(2027, 0, 2))
        expect(store().getMessage('50', '101').isEdited()).toBe(false)
        expect(store().getMessage('50', '101').mentioned).toBe(false)
        expect(store().isReady('50')).toBe(true)
        expect(storeNamed('UserStore').getUser('2')).toMatchObject({
            username: 'user2',
        })
    })

    it("come with Discord's action, which tells the page", () => {
        const full = Array.from({ length: 50 }, (_, i) => raw(String(199 - i)))
        const [first] = actions(() => load('50', full, { limit: 50 }))
        expect(first).toMatchObject({
            type: 'LOAD_MESSAGES_SUCCESS',
            channelId: '50',
            isBefore: false,
            isAfter: false,
            hasMoreBefore: true,
            hasMoreAfter: false,
            limit: 50,
        })
        expect(first!.messages).toHaveLength(50)
        expect(store().getMessages('50').hasMoreBefore).toBe(true)

        const [older] = actions(() =>
            load('50', [raw('120'), raw('110')], { limit: 50, before: '150' }),
        )
        expect(older).toMatchObject({ isBefore: true, hasMoreBefore: false })
        expect(store().getMessages('50').hasMoreBefore).toBe(false)

        const [newer] = actions(() =>
            load('51', [raw('300', '51')], { limit: 50, after: '299' }),
        )
        expect(newer).toMatchObject({ isAfter: true, hasMoreAfter: false })
        // The page says nothing about older messages, which the chat can have
        expect(store().getMessages('51').hasMoreBefore).toBe(true)

        const [jump] = actions(() =>
            load('51', [raw('80', '51')], { limit: 50, around: '80' }),
        )
        expect(jump).toMatchObject({
            hasMoreBefore: true,
            hasMoreAfter: true,
            jump: { messageId: '80' },
        })
    })

    it('leave out what is no message of the chat', () => {
        load('50', [
            raw('101'),
            raw('102', '51'),
            null as never,
            { id: 5 } as never,
        ])
        expect(ids('50')).toEqual(['101'])

        gateway().loaded!('load', '50', 'no json: the secret text', null)
        expect(app.logs.join()).not.toContain('secret')
    })

    it('hold the message that the user sent, once Discord answered', () => {
        const seen = actions(() =>
            gateway().loaded!(
                'send',
                '60',
                JSON.stringify(raw('200', '60', { author: author(Me) })),
                {},
            ),
        )

        expect(seen.map(action => action.type)).not.toContain('MESSAGE_CREATE')
        expect(store().getMessage('60', '200').content).toBe('text 200')
        expect(store().hasCurrentUserSentMessage('60')).toBe(true)
        // One message is no page
        expect(store().isReady('60')).toBe(false)
    })
})

describe('the messages of the gateway', () => {
    it('come, change and go in the store', () => {
        load('50', [raw('101')])
        event('MESSAGE_CREATE', raw('102'))
        expect(ids('50')).toEqual(['101', '102'])

        // Discord also tells of a preview, without a text
        event('MESSAGE_UPDATE', {
            id: '102',
            channel_id: '50',
            embeds: [{ url: 'https://example.com' }],
        })
        expect(store().getMessage('50', '102')).toMatchObject({
            content: 'text 102',
            embeds: [{ url: 'https://example.com' }],
        })
        event('MESSAGE_UPDATE', {
            id: '102',
            channel_id: '50',
            content: 'changed',
            edited_timestamp: '2027-01-02T00:05:00.000000+00:00',
        })
        expect(store().getMessage('50', '102')).toMatchObject({
            content: 'changed',
            author: { id: '2' },
        })

        event('MESSAGE_DELETE', { id: '101', channel_id: '50' })
        expect(ids('50')).toEqual(['102'])
        event('MESSAGE_DELETE_BULK', { ids: ['102', '9'], channel_id: '50' })
        expect(ids('50')).toEqual([])
    })

    it('still hold the old message while a plugin hears of the change', () => {
        load('50', [raw('101')])

        const seen: unknown[] = []
        const dispatch = FluxDispatcher.dispatch
        // As the bundle puts the listeners of plugins in front
        FluxDispatcher.dispatch = payload => {
            seen.push(store().getMessage('50', '101')?.content)
            return dispatch.call(FluxDispatcher, payload)
        }
        try {
            event('MESSAGE_UPDATE', {
                id: '101',
                channel_id: '50',
                content: 'new',
            })
            event('MESSAGE_DELETE', { id: '101', channel_id: '50' })
        } finally {
            FluxDispatcher.dispatch = dispatch
        }

        expect(seen).toEqual(['text 101', 'new'])
        expect(store().getMessage('50', '101')).toBeUndefined()
    })

    it('stay in the store when a plugin keeps the action back', () => {
        load('50', [raw('101')])

        const dispatch = FluxDispatcher.dispatch
        FluxDispatcher.dispatch = () => Promise.resolve()
        try {
            event('MESSAGE_DELETE', { id: '101', channel_id: '50' })
        } finally {
            FluxDispatcher.dispatch = dispatch
        }

        expect(ids('50')).toEqual(['101'])
    })

    it('tell nothing about a change to a message that nobody knows', () => {
        load('50', [raw('101')])
        const before = store().getMessages('50')
        const heard = vi.fn()
        store().addChangeListener(heard)

        event('MESSAGE_UPDATE', { id: '9', channel_id: '50', content: 'x' })
        event('MESSAGE_DELETE', { id: '9', channel_id: '50' })
        event('MESSAGE_DELETE', { id: '9', channel_id: '77' })

        expect(heard).not.toHaveBeenCalled()
        expect(store().getMessages('50')).toBe(before)
        store().removeChangeListener(heard)
    })

    it('go with their channel and with their server', () => {
        load('50', [raw('101')])
        load('51', [raw('102', '51')])
        load('60', [raw('103', '60')])

        event('CHANNEL_DELETE', { id: '51', type: 0, guild_id: '40' })
        expect(ids('51')).toEqual([])
        event('GUILD_DELETE', { id: '40' })
        expect(ids('50')).toEqual([])
        expect(ids('60')).toEqual(['103'])
        expect(keptMessages()).toBe(1)
    })
})

describe('threads', () => {
    const channels = () => storeNamed('ChannelStore')
    const thread = (id: string, more: object = {}) => ({
        id,
        type: 11,
        name: `thread ${id}`,
        parent_id: '50',
        ...more,
    })

    it('are channels of their server', () => {
        event('THREAD_LIST_SYNC', {
            guild_id: '40',
            threads: [thread('70'), thread('71')],
            most_recent_messages: [],
            members: [],
        })
        event('GUILD_CREATE', { id: '41', threads: [thread('80')] })

        for (const [id, guild] of [
            ['70', '40'],
            ['71', '40'],
            ['80', '41'],
        ]) {
            expect(channels().getChannel(id)).toMatchObject({
                name: `thread ${id}`,
                guild_id: guild,
            })
            expect(channels().getChannel(id).isThread()).toBe(true)
        }
    })

    it('come, change and go with the actions of Discord', () => {
        const heard = vi.fn()
        channels().addChangeListener(heard)

        const seen = actions(() => {
            event(
                'THREAD_CREATE',
                thread('70', { guild_id: '40', newly_created: true }),
            )
            event(
                'THREAD_UPDATE',
                thread('70', { guild_id: '40', name: 'new' }),
            )
            load('70', [raw('101', '70')])
            event('THREAD_DELETE', {
                id: '70',
                guild_id: '40',
                parent_id: '50',
                type: 11,
            })
        })

        expect(seen.map(({ type }) => type)).toEqual([
            'THREAD_CREATE',
            'THREAD_UPDATE',
            'LOAD_MESSAGES_SUCCESS',
            'THREAD_DELETE',
        ])
        expect(seen[0]).toMatchObject({ isNewlyCreated: true })
        expect(seen[3]!.channel).toMatchObject({ id: '70', name: 'new' })
        expect(heard).toHaveBeenCalledTimes(3)
        expect(channels().getChannel('70')).toBeUndefined()
        expect(ids('70')).toEqual([])
        channels().removeChangeListener(heard)
    })

    it('of no server change nothing', () => {
        expect(
            actions(() =>
                event('THREAD_LIST_SYNC', { threads: [thread('70')] }),
            ),
        ).toEqual([])
        expect(channels().getChannel('70')).toBeUndefined()
    })
})

describe('chats that the user did not open', () => {
    it('have no messages in the store, as in the other client', () => {
        load('50', [raw('101')])
        event('MESSAGE_CREATE', raw('102', '51'))

        expect(ids('51')).toEqual([])
        expect(store().getMessage('51', '102')).toBeUndefined()
    })

    it('have what came by before once the user opens them', () => {
        load('50', [raw('101')])
        event('MESSAGE_CREATE', raw('102', '51'))
        const heard = vi.fn()
        store().addChangeListener(heard)

        gateway().channel!('read', '51')

        expect(heard).toHaveBeenCalledOnce()
        expect(ids('51')).toEqual(['102'])
        expect(store().isReady('51')).toBe(false)
        store().removeChangeListener(heard)
    })

    it('count while nothing told which chats were opened', () => {
        event('MESSAGE_CREATE', raw('102', '51'))

        expect(store().getMessage('51', '102')?.content).toBe('text 102')
    })
})

describe('a list of messages', () => {
    const make = (...names: string[]) =>
        new ChannelMessages(
            '50',
            names.map(id => new MessageRecord({ id, channel_id: '50' })),
        )

    it('answers what the list of Discord answers', () => {
        // A longer id is newer
        const list = make('98', '99', '100', '101')

        expect(list.length).toBe(4)
        expect(list.first()?.id).toBe('98')
        expect(list.last()?.id).toBe('101')
        expect(list.get('100')?.id).toBe('100')
        expect(list.get('97')).toBeUndefined()
        expect(list.has('99')).toBe(true)
        expect(list.getByIndex(1)?.id).toBe('99')
        expect(list.getAfter('99')?.id).toBe('100')
        expect(list.getAfter('101')).toBeNull()
        expect(list.getBefore('100')?.id).toBe('99')
        expect(list.getBefore('98')).toBeNull()
        expect(list.findNewest(message => message.id < '99')?.id).toBe('101')
        expect(list.findOldest(message => message.id > '0')?.id).toBe('98')
        expect(list.reduce((sum, message) => sum + message.id, '')).toBe(
            '9899100101',
        )

        const seen: string[] = []
        list.forEach(message => seen.push(message.id), undefined, true)
        expect(seen).toEqual(['101', '100', '99', '98'])
    })

    it('puts each message in its place, and takes a known one over', () => {
        const list = make('98', '101')
        const next = list.with([
            new MessageRecord({ id: '100', channel_id: '50' }),
            new MessageRecord({ id: '98', channel_id: '50', content: 'new' }),
        ])

        expect(next.map(message => message.id)).toEqual(['98', '100', '101'])
        expect(next.get('98')?.content).toBe('new')
        // The list from before is still what it was
        expect(list.map(message => message.id)).toEqual(['98', '101'])
    })

    it('is the same one while nothing changed', () => {
        load('50', [raw('101')])
        expect(store().getMessages('50')).toBe(store().getMessages('50'))
        expect(store().getMessages('77')).toBe(store().getMessages('77'))

        const before = store().getMessages('50')
        event('MESSAGE_CREATE', raw('102'))
        expect(store().getMessages('50')).not.toBe(before)
    })
})

describe('the room for messages', () => {
    const page = (channel: string, from: number, count: number) =>
        Array.from({ length: count }, (_, i) => raw(String(from + i), channel))

    it('keeps the newest messages of a chat', () => {
        load('50', page('50', 10_000, MaxOpened))
        event('MESSAGE_CREATE', raw('20000'))

        expect(store().getMessages('50').length).toBe(MaxOpened)
        expect(store().getMessage('50', '10000')).toBeUndefined()
        expect(store().getMessage('50', '20000')).toBeDefined()
        expect(keptMessages()).toBe(MaxOpened)
    })

    it('keeps the messages that the user reads, and the newest ones', () => {
        // Messages with numbers ten apart, as the user scrolls up from the newest page by page
        const pageFrom = (oldest: number) =>
            Array.from({ length: 50 }, (_, i) =>
                raw(String(oldest + 490 - i * 10)),
            )
        load('50', pageFrom(90_000))
        for (let oldest = 89_500; oldest >= 70_000; oldest -= 500)
            load('50', pageFrom(oldest), { before: String(oldest + 500) })

        const known = ids('50')
        expect(known).toHaveLength(MaxOpened)
        expect(known).toEqual([...known].sort((a, b) => Number(a) - Number(b)))
        // The page that came last with what stands below it, and the end of the chat
        expect(known.slice(0, 500)).toEqual(
            Array.from({ length: 500 }, (_, i) => String(70_000 + i * 10)),
        )
        expect(known[500]).toBe('85500')
        expect(known.at(-1)).toBe('90490')

        // New messages take the place of ones that the user doesn't see
        for (let i = 0; i < 100; i++)
            event('MESSAGE_CREATE', raw(String(95_000 + i)))
        expect(ids('50').slice(0, 250)).toEqual(known.slice(0, 250))
        expect(ids('50').at(-1)).toBe('95099')
        expect(keptMessages()).toBe(MaxOpened)
    })

    it('keeps the messages around one that the user went to', () => {
        load('50', page('50', 50_000, MaxOpened))
        load('50', page('50', 10_000, 50).reverse(), { around: '10025' })

        const known = ids('50')
        expect(known).toHaveLength(MaxOpened)
        expect(known.slice(0, 50)).toEqual(
            page('50', 10_000, 50).map(message => message.id),
        )
        expect(known.at(-1)).toBe('50999')

        // Back at the end, which Phoenix loads again, only the newest count. Some came while that page was on its way.
        for (const message of page('50', 60_050, 3))
            event('MESSAGE_CREATE', message)
        load('50', page('50', 60_000, 50).reverse())
        for (const message of page('50', 70_000, 947))
            event('MESSAGE_CREATE', message)
        expect(ids('50')).toEqual(
            [...page('50', 60_000, 53), ...page('50', 70_000, 947)].map(
                message => message.id,
            ),
        )
    })

    it('keeps few messages of a chat that the user did not open', () => {
        load('50', [raw('1')])
        for (const message of page('51', 10_000, MaxUnopened + 10))
            event('MESSAGE_CREATE', message)

        expect(keptMessages()).toBe(1 + MaxUnopened)
    })

    it('lets go of chats that the user did not open first, then of the one that changed the longest ago', () => {
        load('50', page('50', 10_000, 900))
        load('60', page('60', 10_000, 900))
        keepMessages('51', page('51', 10_000, MaxUnopened), Me)
        load('61', page('61', 10_000, 900))
        load('62', page('62', 10_000, 900))
        expect(keptMessages()).toBe(3650)

        load('63', page('63', 10_000, 390))
        // The chat without an open went
        expect(keptMessages()).toBe(3990)
        expect(ids('50')).toHaveLength(900)

        load('63', page('63', 11_000, 20))
        expect(ids('50')).toHaveLength(0)
        expect(ids('60')).toHaveLength(900)
        expect(keptMessages()).toBeLessThanOrEqual(MaxMessages)
    })
})

describe('another account', () => {
    it('starts without the messages of the one before', () => {
        load('50', [raw('101')])
        gateway().ready!(author(Me), [], [])
        expect(ids('50')).toEqual(['101'])

        gateway().ready!(author('3'), [], [])
        expect(ids('50')).toEqual([])
        expect(keptMessages()).toBe(0)
    })
})

describe('what a plugin asks the store', () => {
    it('finds the last message, and the last one that the user can change', () => {
        load('50', [
            raw('105', '50', { author: author(Me), type: 7 }),
            raw('104', '50', { author: author(Me), flags: 64 }),
            raw('103', '50', { author: author(Me) }),
            raw('102'),
        ])

        expect(store().getLastMessage('50').id).toBe('105')
        expect(store().getLastEditableMessage('50').id).toBe('103')
        expect(store().getLastNonCurrentUserMessage('50').id).toBe('102')
        // A question without an answer here
        expect(store().isLoadingMessages('50')).toBe(false)
    })

    it('runs a callback once the chat is ready', () => {
        const ready = vi.fn()
        store().whenReady('50', ready)
        event('MESSAGE_CREATE', raw('101'))
        expect(ready).not.toHaveBeenCalled()

        load('50', [raw('102')])
        load('50', [raw('103')])
        expect(ready).toHaveBeenCalledOnce()

        const now = vi.fn()
        store().whenReady('50', now)
        expect(now).toHaveBeenCalledOnce()
    })

    it('answers about reactions and flags of a message', () => {
        load('50', [
            raw('101', '50', {
                flags: 4096,
                reactions: [
                    { emoji: { id: null, name: '👍' }, count: 2 },
                    { emoji: { id: '7', name: 'blob' }, count: 1 },
                ],
            }),
        ])
        const message = store().getMessage('50', '101')

        expect(message.hasFlag(4096)).toBe(true)
        expect(message.hasFlag(64)).toBe(false)
        expect(message.getReaction({ id: null, name: '👍' }).count).toBe(2)
        expect(message.getReaction({ id: '7', name: 'x' }).count).toBe(1)
        expect(message.getReaction({ name: 'blob' })).toBeUndefined()
        expect(message.getChannelId()).toBe('50')
    })
})
