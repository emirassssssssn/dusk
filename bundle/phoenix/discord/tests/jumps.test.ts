import { beforeEach, describe, expect, it, vi } from 'vitest'

const app = vi.hoisted(() => ({
    now: 0,
    /** Whether Phoenix's activity is on the screen. */
    on: true,
    links: [] as unknown[][],
    logs: [] as string[],
    closed: [] as string[],
    shown: undefined as string | null | undefined,
    hints: [] as unknown[][],
}))

vi.mock('../../host', () => ({
    hostNow: () => app.now,
    hostLog: (_level: number, text: string) => app.logs.push(text),
    LogLevel: { Trace: 0, Info: 1, Warn: 2, Error: 3 },
}))
vi.mock('../../env/console', () => ({
    describe: (error: unknown) => String((error as Error)?.message ?? error),
}))
vi.mock('../../native/app', () => ({
    callApp(method: string, ...args: unknown[]) {
        if (method !== 'discord.open') return undefined
        if (app.on) app.links.push(args)
        return app.on
    },
}))
vi.mock('../../screens/channel', () => ({
    shownChat: () => app.shown,
    hintChannel: (...args: unknown[]) => app.hints.push(args),
}))
vi.mock('../gateway', () => ({
    channels: new Map([
        ['100', { id: '100', guild_id: '10' }],
        ['200', { id: '200', guild_id: null }],
    ]),
}))
vi.mock('../navigation', () => ({
    closeAllPages: () => app.closed.push('pages'),
}))
vi.mock('../overlays', () => ({
    closeOverlaysOfUser: () => app.closed.push('overlays'),
}))

import { FluxDispatcher } from '../flux'
import { JumpActions, LoadMs, RouterUtils } from '../jumps'

const jump = (channelId: string, messageId: string) =>
    JumpActions.jumpToMessage({ channelId, messageId })

/** Phoenix loaded messages around the one with the id `around`, or a page without one. */
const load = (channelId: string, ids: string[], around?: string) =>
    FluxDispatcher.dispatch({
        type: 'LOAD_MESSAGES_SUCCESS',
        channelId,
        messages: ids.map(id => ({ id })),
        ...(around && { jump: { messageId: around } }),
    })

beforeEach(() => {
    app.now += 60_000
    app.on = true
    app.shown = '100'
    for (const list of [app.links, app.logs, app.closed, app.hints])
        list.length = 0
})

describe('a jump to a message', () => {
    it('opens a link to it, above which nothing of Duskcord stays', async () => {
        await jump('100', '1000')

        expect(app.links).toEqual([['10', '100', '1000']])
        expect(app.closed).toEqual(['overlays', 'pages'])
        expect(app.hints).toEqual([['press', '100']])
    })

    it('has no server for a direct message', async () => {
        await jump('200', '1000')

        expect(app.links).toEqual([[null, '200', '1000']])
        expect(app.hints).toEqual([['press', '200']])
    })

    it('fails for a channel that nobody told, and for what is no message', async () => {
        await expect(jump('0', '1000')).rejects.toThrow('this channel')
        await expect(jump('300', '1000')).rejects.toThrow('this channel')
        await expect(jump('100', 'top')).rejects.toThrow('needs a message')

        expect(app.links).toEqual([])
        expect(app.closed).toEqual([])
    })

    it('fails while Phoenix is not on the screen', async () => {
        app.on = false
        await expect(jump('100', '1000')).rejects.toThrow("can't open")
    })

    it('ends where the message is', async () => {
        await jump('100', '1000')
        await load('100', ['1002', '1000', '998'], '1000')

        expect(app.links).toHaveLength(1)
        expect(app.logs).toEqual([
            'Phoenix loaded 3 messages for the jump of a plugin, with the one that it asked for',
        ])
    })
})

describe('a jump to a message that is not there', () => {
    it('goes on to the one after it', async () => {
        // A longer id is a bigger one
        await jump('100', '100')
        await load('100', ['1002', '1001', '300', '200'], '100')

        expect(app.links).toEqual([
            ['10', '100', '100'],
            ['10', '100', '200'],
        ])

        // Once, whatever Phoenix loads then
        await load('100', ['1002', '1001', '300'], '200')
        await load('100', ['1002', '1001', '300'], '100')
        expect(app.links).toHaveLength(2)
    })

    it('goes to the last one before it if none comes after', async () => {
        await jump('100', '5000')
        await load('100', ['1002', '1001', '998'], '5000')

        expect(app.links[1]).toEqual(['10', '100', '1002'])
    })

    it('ends in an empty chat', async () => {
        await jump('100', '100')
        await load('100', [], '100')

        expect(app.links).toHaveLength(1)
    })

    it('takes only the messages that Phoenix loads around it', async () => {
        await jump('100', '100')
        await load('100', ['1002'])
        await load('200', ['1002'], '100')
        await load('100', ['1002'], '90')
        expect(app.links).toHaveLength(1)

        await load('100', ['1002'], '100')
        expect(app.links).toHaveLength(2)
    })

    it('ends if the messages come late', async () => {
        await jump('100', '100')
        app.now += LoadMs + 1
        await load('100', ['1002'], '100')

        expect(app.links).toHaveLength(1)
    })

    it.each([undefined, '200'])(
        'ends if the user left the chat for %s',
        async shown => {
            await jump('100', '100')
            app.shown = shown
            await load('100', ['1002'], '100')

            expect(app.links).toHaveLength(1)
        },
    )

    it('goes on in a chat where the user can only read, which has no chat bar', async () => {
        app.shown = '200'
        await jump('100', '100')
        app.shown = undefined
        await load('100', ['1002'], '100')

        expect(app.links).toHaveLength(2)
    })

    it('goes on in a chat whose channel nothing told', async () => {
        app.shown = null
        await jump('100', '100')
        await load('100', ['1002'], '100')

        expect(app.links).toHaveLength(2)
    })

    it('ends if the user opened another chat with a link', async () => {
        await jump('100', '100')
        RouterUtils.transitionToGuild('10', '100')
        await load('100', ['1002'], '100')

        expect(app.links).toHaveLength(2)
    })

    it('says in the log that Phoenix left the screen', async () => {
        await jump('100', '100')
        app.on = false
        await load('100', ['1002'], '100')

        expect(app.logs.at(-1)).toContain("can't open a chat")
    })
})

describe("Discord's functions for the screens", () => {
    it('open a server, a chat and a message', () => {
        RouterUtils.transitionToGuild('10')
        RouterUtils.transitionToGuild('10', '300')
        RouterUtils.transitionToGuild('@me', '200', '1000')
        RouterUtils.transitionToGuild(null, '200')

        expect(app.links).toEqual([
            ['10', null, null],
            ['10', '300', null],
            [null, '200', '1000'],
            [null, '200', null],
        ])
    })

    it('read the address of a chat', () => {
        for (const path of [
            '/channels/10/300/1000',
            '/channels/@me/200/',
            '/channels/@me',
            '/channels/10/300?summaryId=5',
        ])
            RouterUtils.transitionTo(path)

        expect(app.links).toEqual([
            ['10', '300', '1000'],
            [null, '200', null],
            [null, null, null],
            ['10', '300', null],
        ])
        expect(app.logs).toEqual([])
    })

    it('say that no other screen opens', () => {
        for (const path of [
            '/store',
            '/channels/10/browse',
            '/channels/10/300/1000/5',
            'https://discord.com/channels/10/300',
            '/channels/10/../300',
        ])
            RouterUtils.transitionTo(path)

        expect(app.links).toEqual([])
        expect(app.logs).toHaveLength(5)
    })

    it('do not fail for their caller', () => {
        app.on = false
        RouterUtils.transitionToGuild('10', '300')

        expect(app.logs).toEqual(["Phoenix can't open a chat now"])
    })
})
