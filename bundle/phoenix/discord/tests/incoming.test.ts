import { beforeEach, describe, expect, it, vi } from 'vitest'

const app = vi.hoisted(() => ({
    callable: undefined as Record<string, (...args: any[]) => void> | undefined,
    calls: [] as Array<[string, ...unknown[]]>,
}))

vi.mock('../../native/app', () => ({
    callApp: (method: string, ...args: unknown[]) => {
        app.calls.push([method, ...args])
    },
    appWindow: () => ({ locale: 'en-US' }),
}))
vi.mock('../../native/theme', () => ({
    onThemeChange: vi.fn(),
    repaintTheme: vi.fn(),
    setShownTheme: vi.fn(),
    themeBase: () => 'dark',
}))
vi.mock('../../host', () => ({
    hostLog: vi.fn(),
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

import '../../modules/stores'
import { FluxDispatcher } from '../flux'
import { forgetMessages, messageOf } from '../history'
import type { Payload } from '../flux'

type Patch = (payload: Payload) => Payload | undefined

const raw = (id: string, more: Record<string, unknown> = {}) => ({
    id,
    channel_id: '50',
    guild_id: '40',
    type: 0,
    content: `text ${id}`,
    author: { id: '2', username: 'user', bot: true },
    attachments: [],
    embeds: [],
    ...more,
})

const original = FluxDispatcher.dispatch

/** Puts a patch of a plugin in front of the dispatcher, as the bundle does. */
function patch(type: string, run: Patch) {
    FluxDispatcher.dispatch = payload => {
        const next = payload.type === type ? run(payload) : payload
        return next ? original.call(FluxDispatcher, next) : Promise.resolve()
    }
}

/** A message of the gateway that Phoenix waits for, under this number. */
const held = (id: number, kind: string, d: object) =>
    app.callable!.event!(kind, JSON.stringify({ t: kind, s: 1, op: 0, d }), id)

const passes = (kind: string, d: object) =>
    app.callable!.event!(kind, JSON.stringify({ t: kind, s: 1, op: 0, d }))

const verdicts = () =>
    app.calls
        .filter(call => call[0] === 'discord.settle')
        .map(([, id, verdict]) => [id, verdict])

/** What Phoenix was told in the way of the gateway. */
const added = () =>
    app.calls
        .filter(call => call[0] === 'discord.add')
        .map(([, kind, data]) => [kind, JSON.parse(data as string)])

const wants = () =>
    app.calls.findLast(call => call[0] === 'discord.want')?.[1] as
        | { holds: string[] }
        | undefined

beforeEach(() => {
    FluxDispatcher.dispatch = original
    FluxDispatcher.onPatches!([])
    forgetMessages()
    app.calls.length = 0
})

describe('which actions Phoenix waits for', () => {
    it('are the ones about messages that a plugin has a patch on', () => {
        FluxDispatcher.onPatches!(['APP_STATE_UPDATE', 'MESSAGE_DELETE'])
        expect(wants()?.holds).toEqual(['MESSAGE_DELETE'])

        // Nothing new for the app
        app.calls.length = 0
        FluxDispatcher.onPatches!(['MESSAGE_DELETE', 'CONNECTION_OPEN'])
        expect(app.calls).toEqual([])

        FluxDispatcher.onPatches!([])
        expect(wants()?.holds).toEqual([])
    })

    it('are all of them for a plugin that hears every action', () => {
        FluxDispatcher.onPatches!(undefined)
        expect(wants()?.holds).toEqual([
            'MESSAGE_CREATE',
            'MESSAGE_UPDATE',
            'MESSAGE_DELETE',
            'MESSAGE_DELETE_BULK',
        ])
    })
})

describe('an action that Phoenix waits for', () => {
    it('goes on when no patch changes it', () => {
        held(1, 'MESSAGE_CREATE', raw('101'))
        held(2, 'MESSAGE_UPDATE', { ...raw('101'), content: 'new' })
        held(3, 'MESSAGE_DELETE', {
            id: '101',
            channel_id: '50',
            guild_id: '40',
        })
        held(4, 'MESSAGE_DELETE_BULK', { ids: ['1', '2'], channel_id: '50' })

        expect(verdicts()).toEqual(
            [1, 2, 3, 4].map(id => [id, { action: 'pass' }]),
        )
        expect(added()).toEqual([])
    })

    it('never reaches Phoenix when a patch keeps it back', () => {
        passes('MESSAGE_CREATE', raw('101'))
        patch('MESSAGE_DELETE', () => undefined)
        held(1, 'MESSAGE_DELETE', { id: '101', channel_id: '50' })

        expect(verdicts()).toEqual([[1, { action: 'drop' }]])
        // And it stays in the store
        expect(messageOf('50', '101')?.content).toBe('text 101')
    })

    it('reaches Phoenix as a patch changed it', () => {
        patch('MESSAGE_CREATE', payload => ({
            ...payload,
            message: { ...payload.message, content: 'changed' },
        }))
        held(1, 'MESSAGE_CREATE', raw('101'))

        const [[id, verdict]] = verdicts() as [[number, any]]
        expect([id, verdict.action]).toEqual([1, 'change'])
        expect(JSON.parse(verdict.data)).toEqual(
            raw('101', { content: 'changed' }),
        )
    })

    it('reaches Phoenix changed also when the patch wrote into the message', () => {
        patch('MESSAGE_CREATE', payload => {
            payload.message.content = 'changed'
            return payload
        })
        held(1, 'MESSAGE_CREATE', raw('101'))

        expect(JSON.parse((verdicts()[0]![1] as any).data).content).toBe(
            'changed',
        )
    })

    it('keeps the ids that a patch left in a list of deleted messages', () => {
        patch('MESSAGE_DELETE_BULK', payload => ({ ...payload, ids: ['2'] }))
        held(1, 'MESSAGE_DELETE_BULK', {
            ids: ['1', '2'],
            channel_id: '50',
            guild_id: '40',
        })

        const verdict = verdicts()[0]![1] as any
        expect(verdict.action).toBe('change')
        expect(JSON.parse(verdict.data)).toEqual({
            ids: ['2'],
            channel_id: '50',
            guild_id: '40',
        })
    })

    it('goes on when it is no JSON, which Phoenix may read', () => {
        app.callable!.event!('MESSAGE_CREATE', '{"t":', 7)

        expect(verdicts()).toEqual([[7, { action: 'pass' }]])
    })

    it('goes on when a listener of a plugin fails', () => {
        const fails = () => {
            throw new Error('broken')
        }
        FluxDispatcher.subscribe('MESSAGE_CREATE', fails)
        held(1, 'MESSAGE_CREATE', raw('101'))
        FluxDispatcher.unsubscribe('MESSAGE_CREATE', fails)

        expect(verdicts()).toEqual([[1, { action: 'pass' }]])
    })
})

describe('an action that a plugin dispatches itself', () => {
    it('reaches Phoenix as the gateway would tell it', () => {
        void FluxDispatcher.dispatch({
            type: 'MESSAGE_DELETE',
            id: '101',
            channelId: '50',
            guildId: '40',
            mine: true,
        })

        expect(added()).toEqual([
            ['MESSAGE_DELETE', { guild_id: '40', id: '101', channel_id: '50' }],
        ])
    })

    it('can take the place of one that the plugin keeps back', () => {
        passes('MESSAGE_CREATE', raw('101'))
        patch('MESSAGE_DELETE', payload => {
            void FluxDispatcher.dispatch({
                type: 'MESSAGE_UPDATE',
                message: {
                    id: payload.id,
                    channel_id: payload.channelId,
                    content: '[deleted]',
                },
            })
            return undefined
        })
        held(1, 'MESSAGE_DELETE', { id: '101', channel_id: '50' })

        expect(verdicts()).toEqual([[1, { action: 'drop' }]])
        // Phoenix gets the whole message, of which the plugin named a part
        expect(added()).toEqual([
            [
                'MESSAGE_UPDATE',
                expect.objectContaining({
                    ...raw('101', { content: '[deleted]' }),
                    author: expect.objectContaining({
                        id: '2',
                        username: 'user',
                    }),
                }),
            ],
        ])
        expect(messageOf('50', '101')?.content).toBe('[deleted]')
    })

    it('is a whole message, also when the plugin made one up', () => {
        void FluxDispatcher.dispatch({
            type: 'MESSAGE_CREATE',
            channelId: '50',
            message: { id: '900', content: 'hi', author: { id: '1' } },
        })

        const [[kind, data]] = added() as [[string, any]]
        expect(kind).toBe('MESSAGE_CREATE')
        expect(data).toMatchObject({
            id: '900',
            channel_id: '50',
            content: 'hi',
            type: 0,
            mentions: [],
            attachments: [],
            author: { id: '1', username: '', avatar: null },
        })
        expect(Number.isNaN(Date.parse(data.timestamp))).toBe(false)
    })

    it('is left out when it lacks what Phoenix needs', () => {
        for (const payload of [
            { type: 'MESSAGE_UPDATE', message: { id: '5', channel_id: '50' } },
            { type: 'MESSAGE_CREATE', message: { content: 'no id' } },
            { type: 'MESSAGE_DELETE', id: '5' },
            { type: 'MESSAGE_DELETE_BULK', channelId: '50' },
            { type: 'TYPING_START', channelId: '50' },
        ])
            FluxDispatcher.dispatch(payload).catch(() => {})

        expect(added()).toEqual([])
    })

    it('is none that came from the gateway', () => {
        passes('MESSAGE_CREATE', raw('101'))
        passes('MESSAGE_DELETE', { id: '101', channel_id: '50' })

        expect(added()).toEqual([])
        expect(verdicts()).toEqual([])
    })
})
