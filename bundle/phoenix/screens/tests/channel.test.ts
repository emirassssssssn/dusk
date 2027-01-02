import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ViewEvent } from '../views'

const app = vi.hoisted(() => ({
    now: 0,
    on: true,
    rules: [] as Array<{ kind: string; names?: readonly string[] }>,
    heard: undefined as ((event: ViewEvent) => void) | undefined,
}))

vi.mock('../../host', () => ({ hostNow: () => app.now }))
vi.mock('../views', () => ({
    screensOn: () => app.on,
    listen(
        rules: Array<{ kind: string; names?: readonly string[] }>,
        heard: (event: ViewEvent) => void,
    ) {
        app.rules = rules
        app.heard = heard
        return () => {}
    },
}))

/** The module keeps the channel, so every test gets a new one. */
const load = () => import('../channel')

/** The channel of a chat that comes now, while no other chat is on the screen. */
const next = (channel: Awaited<ReturnType<typeof load>>) =>
    channel.channelOfNewChat(() => false)?.channel

const press = (name: string | null): ViewEvent => ({
    kind: 'press',
    id: 7,
    name,
    data: {},
})

beforeEach(() => {
    vi.resetModules()
    app.now = 10_000
    app.on = true
    app.rules = []
    app.heard = undefined
})

describe('what the user types', () => {
    it('names the open channel', async () => {
        const channel = await load()
        const opened = vi.fn()
        const hints: unknown[] = []
        channel.onOpenChannel(opened)
        channel.onChannelHint((kind, id) => hints.push([kind, id]))

        expect(channel.openChannel()).toBeUndefined()

        channel.hintChannel('typing', '11')
        expect(channel.openChannel()).toBe('11')
        channel.hintChannel('typing', '11')
        channel.hintChannel('typing', '12')
        expect(channel.openChannel()).toBe('12')

        // The same channel again is no change
        expect(opened).toHaveBeenCalledTimes(2)
        expect(hints).toEqual([
            ['typing', '11'],
            ['typing', '11'],
            ['typing', '12'],
        ])
    })

    it('is left out when it is no kind or no channel', async () => {
        const channel = await load()
        const hint = vi.fn()
        channel.onChannelHint(hint)

        channel.hintChannel('typing', 11)
        channel.hintChannel('typing', '')
        channel.hintChannel('typing', '12a')
        channel.hintChannel('typing', '123456789012345678901')
        channel.hintChannel('typing', undefined)
        channel.hintChannel('other', '11')
        channel.hintChannel(undefined, '11')
        // The app once told only the channel
        channel.hintChannel('11', undefined)

        expect(hint).not.toHaveBeenCalled()
        expect(channel.openChannel()).toBeUndefined()
    })
})

describe('a message that Phoenix sends or marks as read', () => {
    it('can be one of another chat, so it names no open channel', async () => {
        const channel = await load()
        const hint = vi.fn()
        channel.hintChannel('typing', '11')
        channel.onChannelHint(hint)

        // The user forwards a message, and marks a chat in the list as read
        channel.hintChannel('send', '12')
        channel.hintChannel('read', '13')

        expect(channel.openChannel()).toBe('11')
        // The chat bars decide what it means for them
        expect(hint.mock.calls).toEqual([
            ['send', '12'],
            ['read', '13'],
        ])
    })

    it('names it where no chat bar is followed, as nothing better does', async () => {
        app.on = false
        const channel = await load()

        channel.hintChannel('send', '12')
        expect(channel.openChannel()).toBe('12')
        channel.hintChannel('read', '13')
        expect(channel.openChannel()).toBe('13')
    })

    it('names the chat that comes if it was marked as read, not if it was sent to', async () => {
        const channel = await load()

        channel.hintChannel('send', '12')
        expect(next(channel)).toBeUndefined()
        channel.hintChannel('read', '13')
        expect(next(channel)).toBe('13')
        app.now += channel.HintWindowMs + 1
        expect(next(channel)).toBeUndefined()
    })
})

describe('a press on a row and loaded messages', () => {
    it('name no open channel by themselves', async () => {
        const channel = await load()
        const opened = vi.fn()
        const hint = vi.fn()
        channel.onOpenChannel(opened)
        channel.onChannelHint(hint)

        channel.hintChannel('press', '21')
        channel.hintChannel('load', '22')

        expect(channel.openChannel()).toBeUndefined()
        expect(opened).not.toHaveBeenCalled()
        expect(hint.mock.calls).toEqual([
            ['press', '21'],
            ['load', '22'],
        ])
    })

    it('name the channel of a chat that comes within three seconds', async () => {
        const channel = await load()

        expect(next(channel)).toBeUndefined()

        channel.hintChannel('load', '22')
        app.now += channel.HintWindowMs
        expect(next(channel)).toBe('22')
        app.now += 1
        expect(next(channel)).toBeUndefined()

        channel.hintChannel('press', '21')
        app.now += channel.HintWindowMs
        expect(next(channel)).toBe('21')
        app.now += 1
        expect(next(channel)).toBeUndefined()
    })

    it('take the press for the chat, whatever Phoenix loads around it', async () => {
        const channel = await load()

        channel.hintChannel('load', '30')
        app.now += 100
        channel.hintChannel('press', '21')
        app.now += 100
        channel.hintChannel('load', '31')
        app.now += 100

        expect(next(channel)).toBe('21')

        // The press is too old by now. What Phoenix loaded last is the best guess.
        app.now += channel.HintWindowMs - 150
        expect(next(channel)).toBe('31')
    })

    it('say what told the channel', async () => {
        const channel = await load()

        channel.hintChannel('read', '30')
        expect(channel.channelOfNewChat(() => false)).toEqual({
            channel: '30',
            by: 'read',
        })
        channel.hintChannel('load', '31')
        expect(channel.channelOfNewChat(() => false)?.by).toBe('load')
        channel.hintChannel('press', '21')
        expect(channel.channelOfNewChat(() => false)?.by).toBe('press')
    })

    it('name one chat with a press', async () => {
        const channel = await load()
        expect(channel.openPress()).toBeUndefined()
        channel.hintChannel('press', '21')

        // Another chat came
        channel.endPress('22')
        expect(next(channel)).toBe('21')
        expect(channel.openPress()).toBe('21')

        channel.endPress('21')
        expect(next(channel)).toBeUndefined()
        expect(channel.openPress()).toBeUndefined()

        channel.hintChannel('press', '21')
        channel.hintChannel('press', '22')
        expect(next(channel)).toBe('22')
        channel.endPress()
        expect(next(channel)).toBeUndefined()
    })

    it('name the chat of a slow phone once Phoenix asked for something of it', async () => {
        const channel = await load()
        channel.hintChannel('press', '21')
        channel.hintChannel('load', '30')
        channel.hintChannel('send', '21')
        app.now += channel.HintWindowMs + 1
        expect(next(channel)).toBeUndefined()

        channel.hintChannel('load', '21')
        channel.hintChannel('load', '30')
        app.now += channel.HintWindowMs + 1
        expect(channel.channelOfNewChat(() => false)).toEqual({
            channel: '21',
            by: 'press',
        })
    })

    it('name no new chat with the request for one that is on the screen', async () => {
        const channel = await load()
        channel.hintChannel('load', '30')

        expect(
            channel.channelOfNewChat(shown => shown === '30'),
        ).toBeUndefined()
        expect(channel.channelOfNewChat(shown => shown === '31')?.channel).toBe(
            '30',
        )

        // The user can go back to a chat that is there below the open one, in a bar of its own
        channel.hintChannel('press', '30')
        expect(channel.channelOfNewChat(() => true)?.channel).toBe('30')
    })

    it('say nothing more once the chat of the request left', async () => {
        const channel = await load()
        channel.hintChannel('load', '30')

        channel.chatLeft('31')
        expect(next(channel)).toBe('30')
        channel.chatLeft('30')
        expect(next(channel)).toBeUndefined()
    })
})

describe('the chat on the screen', () => {
    it('is the open channel', async () => {
        const channel = await load()
        const opened = vi.fn()
        channel.onOpenChannel(opened)

        channel.chatShows('41')
        expect(channel.openChannel()).toBe('41')
        channel.chatShows('41')
        expect(opened).toHaveBeenCalledTimes(1)
    })

    it('has no channel while nothing told which chat it is', async () => {
        const channel = await load()
        const opened = vi.fn()
        channel.chatShows('41')
        channel.onOpenChannel(opened)

        // Another chat came, and nothing said which
        channel.chatShows(null)

        expect(channel.openChannel()).toBeUndefined()
        expect(opened).toHaveBeenCalledTimes(1)
    })

    it('stays the open channel after the user left it, as in the other client', async () => {
        const channel = await load()
        channel.chatShows('41')

        channel.chatShows(undefined)
        expect(channel.openChannel()).toBe('41')

        // A chat that nothing named came and went. The last chat that was known counts again.
        channel.chatShows(null)
        channel.chatShows(undefined)
        expect(channel.openChannel()).toBe('41')
    })

    it('is what the requests say while no chat bar is followed', async () => {
        const channel = await load()

        channel.hintChannel('typing', '51')
        expect(channel.openChannel()).toBe('51')

        // A chat with another channel shows
        channel.chatShows('52')
        channel.hintChannel('read', '51')
        expect(channel.openChannel()).toBe('52')
    })
})

describe('the rows of chats', () => {
    it('are heard by the start of their names', async () => {
        const channel = await load()
        channel.startChannelRows(() => true)

        expect(app.rules).toEqual([
            { kind: 'press', names: ['navigation.channel:*', 'dm.row:*'] },
        ])
    })

    it('name the channel of the chat that comes', async () => {
        const channel = await load()
        channel.startChannelRows(() => true)

        app.heard!(press('navigation.channel:61'))
        expect(next(channel)).toBe('61')

        app.heard!(press('dm.row:62'))
        expect(next(channel)).toBe('62')
    })

    it('are left out when they open no chat or name no channel', async () => {
        const channel = await load()
        const hint = vi.fn()
        channel.onChannelHint(hint)
        channel.startChannelRows(id => id !== '63')

        // A voice channel
        app.heard!(press('navigation.channel:63'))
        app.heard!(press('navigation.channel:'))
        app.heard!(press('navigation.channel:6a'))
        app.heard!(press('navigation.category:64'))
        app.heard!(press('xdm.row:65'))
        app.heard!(press(null))

        expect(hint).not.toHaveBeenCalled()
    })

    it('are not asked for when scripts are off the screens of Phoenix', async () => {
        app.on = false
        const channel = await load()

        channel.startChannelRows(() => true)

        expect(app.heard).toBeUndefined()
    })
})
