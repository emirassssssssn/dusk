import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ViewInfo, Watcher } from '../views'

interface View {
    kind: string
    parent?: number
    name?: string
}

const app = vi.hoisted(() => ({
    now: 0,
    views: new Map<number, View>(),
    watchers: [] as Watcher[],
    /** The channel of each message that Duskcord knows. */
    messages: new Map<string, string>(),
    channels: new Map<string, unknown>(),
    learned: [] as Array<() => void>,
    /** How often the views around one were asked for. */
    paths: 0,
}))

vi.mock('../../host', () => ({ hostNow: () => app.now }))
vi.mock('../../discord/gateway', () => ({ channels: app.channels }))
vi.mock('../../discord/history', () => ({
    findMessage(id: string) {
        const channel = app.messages.get(id)
        return channel && { id, channel_id: channel }
    },
}))
vi.mock('../../modules/stores', () => ({
    MessageStore: {
        addChangeListener: (listener: () => void) => app.learned.push(listener),
    },
}))
vi.mock('../views', () => ({
    screensOn: () => true,
    epoch: () => 1,
    listen: () => () => {},
    watch(watcher: Watcher) {
        app.watchers.push(watcher)
        return () => {}
    },
    above(id: number, steps: number) {
        app.paths++
        const out: ViewInfo[] = []
        let at: number | undefined = id
        while (at !== undefined && out.length <= steps) {
            const view: View | undefined = app.views.get(at)
            if (!view) break
            out.push({
                ...view,
                id: at,
                hidden: false,
                windowed: false,
                children: [],
            })
            at = view.parent
        }
        return out
    },
}))

const Root = 1

/** Puts a view of Phoenix into another one. */
function view(id: number, parent: number, kind = 'view', name?: string) {
    app.views.set(id, { kind, parent, ...(name && { name }) })
}

/** A chat: its screen, and in it a list of messages and a message box in a few views. */
function screen(id: number, parent = Root, kind = 'view') {
    view(id, parent, kind)
    view(id + 1, id, 'list')
    view(id + 2, id)
    view(id + 3, id + 2)
    view(id + 4, id + 3, 'input', 'composer')
    return { list: id + 1, box: id + 4 }
}

let nextRow = 1000
let shown: number[] = []

/** These messages are in the list now. The ones that were there before keep their views. */
function messages(list: number, ...ids: string[]) {
    const [watcher] = app.watchers
    const idOf = (row: number) =>
        app.views.get(row + 1)!.name!.slice('message.content:'.length)

    const before = shown.filter(row => app.views.get(row)!.parent === list)
    const gone = before.filter(row => !ids.includes(idOf(row)))
    const kept = before.filter(row => !gone.includes(row)).map(idOf)
    for (const row of gone) {
        watcher!.changed!(row + 1, app.views.get(row + 1)!.name!, false)
        app.views.delete(row)
        app.views.delete(row + 1)
    }
    shown = shown.filter(row => !gone.includes(row))
    more(list, ...ids.filter(id => !kept.includes(id)))
}

/** These messages come into the list, beside the ones that are there. */
function more(list: number, ...ids: string[]) {
    const [watcher] = app.watchers
    for (const id of ids) {
        const row = (nextRow += 10)
        view(row, list, 'view', 'message-row')
        view(row + 1, row, 'view', `message.content:${id}`)
        shown.push(row)
        watcher!.changed!(row + 1, `message.content:${id}`, true)
    }
    watcher!.settled!()
}

/** Duskcord learns of messages of a channel, as when Phoenix loads them. */
function load(channel: string, ...ids: string[]) {
    for (const id of ids) app.messages.set(id, channel)
    for (const listener of app.learned) listener()
}

/** The screen with this list and everything in it leaves. */
function leave(list: number) {
    messages(list)
    app.views.delete(list)
}

function pass(ms: number) {
    app.now += ms
    vi.advanceTimersByTime(ms)
}

/** The modules keep what they know, so every test gets new ones. */
async function start() {
    const chats = await import('../bar-chat')
    const rows = await import('../rows')
    const channel = await import('../channel')
    rows.startRows(chats.lookAtMessages)

    /** What every bar was told, in order. */
    const told: string[] = []
    return {
        chats,
        told,
        channel,
        bar(box: number) {
            const chat = chats.chatOfNewBar(box)
            chat.changed = before => told.push(`${before} > ${chat.channel}`)
            chats.lookAtMessages()
            return chat
        },
        press(id: string) {
            channel.hintChannel('press', id)
            chats.chatPressed(id)
        },
        /** A request of Phoenix while the user was last seen in this bar. */
        ask(
            chat: { hint(kind: never, channel: string): void },
            kind: 'typing' | 'send' | 'read' | 'load',
            id: string,
        ) {
            channel.hintChannel(kind, id)
            chat.hint(kind as never, id)
        },
    }
}

beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    app.now = 10_000
    app.views.clear()
    app.views.set(Root, { kind: 'view' })
    app.watchers = []
    app.messages.clear()
    app.channels.clear()
    app.learned = []
    app.paths = 0
    shown = []
})
afterEach(() => void vi.useRealTimers())

describe('the messages beside a chat bar', () => {
    it('tell its chat as soon as Duskcord knows them', async () => {
        const { bar, told } = await start()
        const { list, box } = screen(100)
        // As at the start of the app: the chat of the last time is there, with messages from the cache of Phoenix
        messages(list, '11', '12', '13')
        const chat = bar(box)
        expect(chat.channel).toBe('0')

        load('7', '12', '13', '14')
        expect(chat.channel).toBe('7')
        expect(told).toEqual(['0 > 7'])
    })

    it('set a wrong guess right', async () => {
        const { bar, ask } = await start()
        const { list, box } = screen(100)
        const chat = bar(box)
        // Phoenix loads another chat ahead
        ask(chat, 'load', '8')
        expect(chat.channel).toBe('8')

        load('7', '11', '12')
        messages(list, '11', '12')
        expect(chat.channel).toBe('7')
    })

    it('tell that another chat came into the bar', async () => {
        const { bar } = await start()
        const { list, box } = screen(100)
        load('7', '11', '12')
        load('8', '21', '22')
        messages(list, '11', '12')
        const chat = bar(box)
        expect(chat.channel).toBe('7')

        // A notification opened it, so no row was pressed
        messages(list, '21', '22')
        expect(chat.channel).toBe('8')
    })

    it('count by the chat that most of them are from', async () => {
        const { bar } = await start()
        const { list, box } = screen(100)
        load('7', '11', '12', '13')
        load('8', '21', '22')
        messages(list, '21', '11', '22', '12')
        const chat = bar(box)
        expect(chat.channel).toBe('0')

        more(list, '13')
        expect(chat.channel).toBe('7')
    })

    it('leave the message out that a thread hangs on', async () => {
        const { bar, ask } = await start()
        const { list, box } = screen(100)
        app.channels.set('11', { id: '11' })
        load('7', '11')
        messages(list, '11')
        const chat = bar(box)
        expect(chat.channel).toBe('0')

        ask(chat, 'load', '11')
        expect(chat.channel).toBe('11')
        load('11', '31', '32')
        messages(list, '11', '31', '32')
        expect(chat.channel).toBe('11')
    })

    it('count less than a pressed row when there is only one', async () => {
        const { bar, press } = await start()
        const { list, box } = screen(100)
        load('7', '11')
        messages(list, '11')
        expect(bar(box).channel).toBe('7')

        const other = screen(200)
        press('9')
        // The thread is new, and Duskcord doesn't know it yet
        messages(other.list, '11')
        expect(bar(other.box).channel).toBe('9')
    })

    it('are looked at again only while they can tell something new', async () => {
        const { bar } = await start()
        const { list, box } = screen(100)
        load('7', '11', '12', '13', '14')
        messages(list, '11', '12')
        const chat = bar(box)
        expect(chat.channel).toBe('7')

        app.paths = 0
        more(list, '13')
        more(list, '14')
        expect(app.paths).toBe(0)
        more(list, '99')
        expect(app.paths).toBeGreaterThan(0)
        expect(chat.channel).toBe('7')
    })
})

describe('messages that nothing told of', () => {
    it('keep the chat while one that is known is there', async () => {
        const { bar, ask } = await start()
        const { list, box } = screen(100)
        load('7', '11', '12')
        messages(list, '11', '12')
        const chat = bar(box)

        more(list, '91', '92')
        ask(chat, 'load', '8')
        ask(chat, 'read', '8')
        expect(chat.channel).toBe('7')
    })

    it('can be those of another chat, so a request names it', async () => {
        const { bar, ask } = await start()
        const { list, box } = screen(100)
        load('7', '11', '12')
        messages(list, '11', '12')
        const chat = bar(box)

        app.now += 60_000
        messages(list, '91', '92')
        expect(chat.channel).toBe('7')
        ask(chat, 'load', '8')
        expect(chat.channel).toBe('8')
    })

    it('can be those of the chat that Phoenix just loaded', async () => {
        const { bar, ask } = await start()
        const { list, box } = screen(100)
        load('7', '11', '12')
        messages(list, '11', '12')
        const chat = bar(box)

        ask(chat, 'load', '8')
        expect(chat.channel).toBe('7')
        messages(list, '91', '92')
        expect(chat.channel).toBe('8')
    })

    it('are older ones of the same chat if they come one by one', async () => {
        const { bar, ask } = await start()
        const { list, box } = screen(100)
        load('7', '11', '12')
        messages(list, '11', '12')
        const chat = bar(box)

        // The user scrolls up, and no message that Duskcord knows is left in the end
        messages(list, '91', '11', '12')
        messages(list, '92', '91', '11')
        messages(list, '93', '92', '91')
        messages(list, '94', '93', '92')
        messages(list, '95', '94', '93')
        // Meanwhile Phoenix loads another chat ahead
        ask(chat, 'load', '8')
        ask(chat, 'read', '8')
        expect(chat.channel).toBe('7')

        // Far down again at once, to messages that came by in the gateway
        messages(list, '96', '97')
        ask(chat, 'load', '7')
        ask(chat, 'load', '8')
        expect(chat.channel).toBe('7')
    })

    it('are mostly older ones of the same chat', async () => {
        const { bar, ask } = await start()
        const { list, box } = screen(100)
        load('7', '11', '12')
        messages(list, '11', '12')
        const chat = bar(box)

        // The user scrolls up, and Phoenix loads more of the chat
        ask(chat, 'load', '7')
        messages(list, '91', '92')
        ask(chat, 'load', '8')
        expect(chat.channel).toBe('7')
        load('7', '91', '92')
        expect(chat.channel).toBe('7')
    })
})

describe('what a user does', () => {
    it('names the chat by what they type', async () => {
        const { bar, ask } = await start()
        const { box } = screen(100)
        const chat = bar(box)
        ask(chat, 'read', '8')
        ask(chat, 'typing', '7')
        ask(chat, 'read', '8')
        ask(chat, 'load', '8')
        ask(chat, 'send', '8')
        expect(chat.channel).toBe('7')
    })

    it('gives the pressed chat to one bar only', async () => {
        const { bar, press, ask } = await start()
        press('7')
        const chat = bar(screen(100).box)
        expect(chat.channel).toBe('7')

        // A thread opens from that chat two seconds later
        pass(2000)
        const thread = bar(screen(200).box)
        expect(thread.channel).toBe('0')
        ask(thread, 'load', '9')
        expect(thread.channel).toBe('9')
    })

    it('can bring the pressed chat into the bar that is there', async () => {
        const { bar, press, ask } = await start()
        const { list, box } = screen(100)
        load('7', '11', '12')
        messages(list, '11', '12')
        const chat = bar(box)

        press('8')
        expect(chat.channel).toBe('7')
        ask(chat, 'load', '8')
        expect(chat.channel).toBe('8')

        // The messages of the last chat leave only now
        more(list, '91')
        expect(chat.channel).toBe('8')
        messages(list, '91', '92')
        expect(chat.channel).toBe('8')

        // So the press is used up
        expect(bar(screen(200).box).channel).toBe('0')
        expect(chat.channel).toBe('8')
    })

    it('leaves the pressed chat in that bar when a thread opens over it', async () => {
        const { bar, press, ask } = await start()
        const { list, box } = screen(100)
        load('7', '11', '12')
        messages(list, '11', '12')
        const below = bar(box)

        // Phoenix draws the chat from its cache, and then asks Discord for what is new there
        press('8')
        messages(list, '21', '22')
        ask(below, 'load', '8')
        load('8', '21', '22')
        expect(below.channel).toBe('8')

        pass(1000)
        ask(below, 'read', '8')
        pass(1000)
        const thread = bar(screen(200).box)
        expect(thread.channel).toBe('0')
        expect(below.channel).toBe('8')
    })

    it('leaves it there too while nothing told of its messages', async () => {
        const { bar, press, ask } = await start()
        const { list, box } = screen(100)
        load('7', '11', '12')
        messages(list, '11', '12')
        const below = bar(box)

        press('8')
        messages(list, '91', '92')
        expect(below.channel).toBe('8')
        pass(4000)
        ask(below, 'read', '8')
        const thread = bar(screen(200).box)
        expect(thread.channel).toBe('0')
        expect(below.channel).toBe('8')
    })

    it('gives the bar its chat back when a slow phone shows the pressed one late', async () => {
        const { bar, press, ask } = await start()
        const { list, box } = screen(100)
        load('7', '11', '12')
        messages(list, '11', '12')
        const below = bar(box)

        press('8')
        ask(below, 'load', '8')
        pass(4000)
        expect(below.channel).toBe('8')
        const above = bar(screen(200).box)
        expect([below.channel, above.channel]).toEqual(['7', '8'])
    })

    it('names a late one by its first request too', async () => {
        const { bar, press, ask } = await start()
        const below = bar(screen(100).box)
        ask(below, 'typing', '7')

        press('8')
        pass(4000)
        const above = bar(screen(200).box)
        expect([below.channel, above.channel]).toEqual(['7', '0'])
        ask(above, 'read', '8')
        pass(10_000)
        expect([below.channel, above.channel]).toEqual(['7', '8'])
    })

    it('gives the bar its chat back when the pressed one comes in a bar of its own', async () => {
        const { bar, press, ask, told } = await start()
        const { list, box } = screen(100)
        load('7', '11', '12')
        messages(list, '11', '12')
        const below = bar(box)

        press('8')
        ask(below, 'load', '8')
        expect(below.channel).toBe('8')
        pass(500)
        const above = bar(screen(200).box)

        expect(above.channel).toBe('8')
        expect(below.channel).toBe('7')
        expect(told).toEqual(['0 > 7', '7 > 8', '8 > 7'])

        // Back in the chat below, a late request for the other one changes nothing
        above.leave()
        ask(below, 'read', '8')
        expect(below.channel).toBe('7')
    })

    it('gives the bar its chat back when the user presses another row', async () => {
        const { bar, press, ask } = await start()
        const { list, box } = screen(100)
        load('7', '11', '12')
        messages(list, '11', '12')
        const below = bar(box)

        press('8')
        ask(below, 'load', '8')
        pass(500)
        press('9')
        expect(below.channel).toBe('7')
        ask(below, 'load', '9')
        expect(below.channel).toBe('9')

        const above = bar(screen(200).box)
        expect([below.channel, above.channel]).toEqual(['7', '9'])
    })

    it('gives it back when the chat from before goes on', async () => {
        const { bar, press, ask } = await start()
        const { list, box } = screen(100)
        load('7', '11', '12', '13')
        messages(list, '11', '12')
        const chat = bar(box)

        press('8')
        ask(chat, 'load', '8')
        expect(chat.channel).toBe('8')
        more(list, '13')
        expect(chat.channel).toBe('7')

        // The user types there
        press('8')
        ask(chat, 'load', '8')
        ask(chat, 'typing', '7')
        expect(chat.channel).toBe('7')
    })

    it('gives it back after ten seconds if the messages from before are still there', async () => {
        const { bar, press, ask } = await start()
        const { list, box } = screen(100)
        messages(list, '11', '12')
        const chat = bar(box)
        ask(chat, 'typing', '7')

        // Nothing is known of the messages, and the other chat never came
        press('8')
        ask(chat, 'load', '8')
        pass(9999)
        expect(chat.channel).toBe('8')
        pass(1)
        expect(chat.channel).toBe('7')
        ask(chat, 'read', '8')
        expect(chat.channel).toBe('7')
    })

    it('leaves the pressed chat there if nothing says otherwise', async () => {
        const { bar, press, ask } = await start()
        const empty = bar(screen(100).box)
        ask(empty, 'typing', '7')
        press('8')
        ask(empty, 'load', '8')
        pass(60_000)
        expect(empty.channel).toBe('8')

        // The start of the app: nothing told the open chat, until the user presses its row
        const { list, box } = screen(200)
        messages(list, '11', '12')
        const chat = bar(box)
        expect(chat.channel).toBe('0')
        press('9')
        ask(chat, 'read', '9')
        pass(60_000)
        expect(chat.channel).toBe('9')
    })

    it('uses up a press on the row of the open chat in a second', async () => {
        const { bar, press, ask } = await start()
        const open = bar(screen(100).box)
        ask(open, 'typing', '7')

        press('7')
        pass(1000)
        const thread = bar(screen(200).box)
        expect(thread.channel).toBe('0')
        ask(thread, 'read', '7')
        ask(thread, 'load', '9')
        expect([open.channel, thread.channel]).toEqual(['7', '9'])

        // Phoenix builds the chat anew
        thread.leave()
        press('7')
        open.leave()
        pass(900)
        expect(bar(screen(300).box).channel).toBe('7')
    })

    it('waits for the pressed chat as long when they press its row again', async () => {
        const { bar, press, ask } = await start()
        const { list, box } = screen(100)
        messages(list, '11', '12')
        const chat = bar(box)
        ask(chat, 'typing', '7')

        press('8')
        ask(chat, 'load', '8')
        pass(3000)
        press('8')
        pass(9999)
        expect(chat.channel).toBe('8')
        pass(1)
        expect(chat.channel).toBe('7')
    })
})

describe('a chat where the user can only read', () => {
    /** Chat 7 with a bar below, and the list of a page over it. */
    async function read() {
        const all = await start()
        load('7', '11', '12')
        load('8', '21', '22', '23')
        view(50, Root, 'navigator')
        const below = screen(100, 50)
        messages(below.list, '11', '12')
        const chat = all.bar(below.box)
        view(200, 50)
        view(201, 200, 'list')
        return { ...all, chat, below, list: 201 }
    }

    it('is the open one, and leaves the bar below as it was', async () => {
        const { chats, chat, press, ask, told, list } = await read()
        press('8')
        ask(chat, 'load', '8')
        messages(list, '21', '22')
        expect(chat.channel).toBe('7')
        expect(told).toEqual(['0 > 7', '7 > 8', '8 > 7'])
        expect(chats.chatInUse()).toBe('8')

        ask(chat, 'read', '8')
        pass(60_000)
        more(list, '23')
        expect(chat.channel).toBe('7')
        expect(chats.chatInUse()).toBe('8')

        leave(list)
        expect(chats.chatInUse()).toBe('7')
    })

    it('can have threads, which have a bar', async () => {
        const { chats, bar, press, ask, list } = await read()
        press('8')
        messages(list, '21', '22')
        ask({ hint() {} }, 'load', '8')

        const thread = bar(screen(300, 50).box)
        expect(thread.channel).toBe('0')
        expect(chats.chatInUse()).toBeNull()
        ask(thread, 'read', '8')
        ask(thread, 'load', '9')
        expect(thread.channel).toBe('9')
        expect(chats.chatInUse()).toBe('9')

        thread.leave()
        expect(chats.chatInUse()).toBe('8')
    })

    it('can leave for another one in the same list', async () => {
        const { chats, chat, press, list, below } = await read()
        load('9', '31', '32')
        press('8')
        messages(list, '21', '22')
        messages(list, '31', '32')
        expect(chats.chatInUse()).toBe('9')

        // The user goes back by the list of chats
        press('7')
        expect(chats.chatInUse()).toBe('7')
        more(below.list, '12')
        expect(chat.channel).toBe('7')
    })

    it('is none if its bar just comes later', async () => {
        const { chats, chat, bar, press } = await read()
        const other = screen(300, 50)
        press('8')
        messages(other.list, '21', '22')
        expect(chats.chatInUse()).toBe('8')
        const above = bar(other.box)
        expect([chat.channel, above.channel]).toEqual(['7', '8'])

        leave(other.list)
        above.leave()
        expect(chats.chatInUse()).toBe('7')
    })

    it('is the open one before Duskcord knows its messages', async () => {
        for (const known of ['8', '9']) {
            app.messages.clear()
            const { chats, chat, press, ask, told, list } = await read()
            press('8')
            ask(chat, 'load', '8')
            messages(list, '91', '92')
            expect(chats.chatInUse()).toBe('8')
            expect(told).toEqual(['0 > 7', '7 > 8', '8 > 7'])
            expect(chats.channelOfList(list)).toBe('8')
            pass(60_000)
            expect([chats.chatInUse(), chat.channel]).toEqual(['8', '7'])

            // Then they tell
            load(known, '91', '92')
            expect([chats.chatInUse(), chat.channel]).toEqual([known, '7'])
            leave(list)
            expect(chats.chatInUse()).toBe('7')
            leave(101)
            chat.leave()
        }
    })

    it('is none of a list whose messages were there before the press', async () => {
        const { chats, press, list } = await read()
        messages(list, '91', '92')
        press('8')
        more(list, '93')
        expect(chats.chatInUse()).toBe('7')
        // All of them are other ones now
        messages(list, '94', '95')
        expect(chats.chatInUse()).toBe('8')
    })

    it('is told by its list where no chat has a bar', async () => {
        const { chats, press } = await start()
        load('8', '21', '22')
        load('9', '31', '32')
        view(201, Root, 'list')
        press('8')
        messages(201, '21', '22')
        expect(chats.chatInUse()).toBe('8')
        // A notification opens another one in the same place
        messages(201, '31', '32')
        expect(chats.chatInUse()).toBe('9')
    })

    it('leaves the press to a bar that comes right after its messages', async () => {
        const { chats, chat, bar, press } = await read()
        const other = screen(300, 50)
        press('8')
        messages(other.list, '91', '92')
        expect(chats.chatInUse()).toBe('8')
        pass(900)
        expect(bar(other.box).channel).toBe('8')
        expect(chat.channel).toBe('7')
    })

    it('leaves it to a bar in another place too, as the messages can be of something else', async () => {
        const { chats, bar, press, list } = await read()
        press('8')
        messages(list, '91', '92')
        pass(900)
        expect(bar(screen(300, 50).box).channel).toBe('8')
        expect(chats.chatInUse()).toBe('8')
    })

    it('hands its chat to a bar that comes later', async () => {
        const { chats, chat, bar, press, ask } = await read()
        const other = screen(300, 50)
        press('8')
        messages(other.list, '91', '92')
        pass(5000)
        const above = bar(other.box)
        expect(above.channel).toBe('8')
        expect([chats.chatInUse(), chat.channel]).toEqual(['8', '7'])

        // It is a chat with a bar from then on. So this one is nowhere else once another one came into that bar.
        load('9', '31', '32')
        messages(other.list, '31', '32')
        expect(above.channel).toBe('9')
        const next = bar(screen(400, 50).box)
        ask(next, 'load', '8')
        expect(next.channel).toBe('8')
    })

    it('leaves the press to no thread in it', async () => {
        const { chats, bar, press, ask, list } = await read()
        press('8')
        ask({ hint() {} }, 'load', '8')
        messages(list, '91', '92')
        pass(900)
        more(list, '93')
        pass(100)
        const thread = bar(screen(300, 50).box)
        expect(thread.channel).toBe('0')
        expect(chats.chatInUse()).toBeNull()
    })

    it('shows again when another one over it leaves', async () => {
        const { chats, press, list } = await read()
        load('9', '31', '32')
        press('8')
        messages(list, '21', '22')
        view(210, 50)
        view(211, 210, 'list')
        press('9')
        messages(211, '31', '32')
        expect(chats.chatInUse()).toBe('9')
        leave(211)
        expect(chats.chatInUse()).toBe('8')
        leave(list)
        expect(chats.chatInUse()).toBe('7')
    })

    it('is the open one again when the user presses its row again', async () => {
        const { chats, press, list } = await read()
        press('8')
        messages(list, '21', '22')
        press('7')
        expect(chats.chatInUse()).toBe('7')
        press('8')
        expect(chats.chatInUse()).toBe('8')
    })

    it('can lose its bar after its messages came', async () => {
        for (const ids of [
            ['21', '22'],
            ['91', '92'],
        ]) {
            app.messages.clear()
            const { chats, chat, bar, press } = await read()
            load('9', '31', '32')
            const over = screen(300, 50)
            messages(over.list, '31', '32')
            const above = bar(over.box)
            expect(above.channel).toBe('9')

            // Phoenix takes the screen of that chat for the pressed one, where the user can't write
            press('8')
            messages(over.list, ...ids)
            expect(above.channel).toBe('8')
            above.leave()
            expect([chats.chatInUse(), chat.channel]).toEqual(['8', '7'])
            expect(chats.channelOfList(over.list)).toBe('8')
            leave(over.list)
            expect(chats.chatInUse()).toBe('7')
            leave(101)
            chat.leave()
        }
    })

    it('comes to no front only because its bar left', async () => {
        const { chats, chat, bar, press } = await read()
        load('9', '31', '32')
        const over = screen(300, 50)
        messages(over.list, '31', '32')
        const above = bar(over.box)
        expect(chats.chatInUse()).toBe('9')
        press('7')
        above.leave()
        expect([chats.chatInUse(), chat.channel]).toEqual(['7', '7'])
    })

    it('can get a bar again, also if nothing told of it', async () => {
        const { bar, ask } = await start()
        const { list, box } = screen(100)
        messages(list, '91', '92')
        bar(box).leave()
        const chat = bar(box)
        expect(chat.channel).toBe('0')
        ask(chat, 'load', '9')
        expect(chat.channel).toBe('9')
    })

    it('is none that Phoenix had before it started its views anew', async () => {
        const { chats, chat, below } = await read()
        expect(chats.chatInUse()).toBe('7')
        app.views.clear()
        chat.leave()
        // A view of the new ones has the same number
        view(below.list, Root)
        expect(chats.chatInUse()).toBeUndefined()
    })

    it('is none without a press, as other lists show messages too', async () => {
        const { chats, chat, list } = await read()
        messages(list, '21', '22')
        expect(chats.chatInUse()).toBe('7')
        expect(chat.channel).toBe('7')
    })
})

describe('requests of Phoenix', () => {
    it('are for the chat that is on the screen already if they name its channel', async () => {
        const { bar, ask } = await start()
        const chat = bar(screen(100).box)
        ask(chat, 'typing', '7')
        ask(chat, 'read', '7')

        // A thread opens without a pressed row
        const thread = bar(screen(200).box)
        expect(thread.channel).toBe('0')
        ask(thread, 'read', '7')
        expect(thread.channel).toBe('0')
        ask(thread, 'load', '9')
        expect(thread.channel).toBe('9')
    })

    it('say nothing of the next chat once theirs left', async () => {
        const { bar, ask } = await start()
        const chat = bar(screen(100).box)
        ask(chat, 'load', '7')
        ask(chat, 'read', '7')
        chat.leave()
        expect(bar(screen(200).box).channel).toBe('0')
    })

    it('name the chat that comes right after them, and a better one takes its place', async () => {
        const { bar, channel, ask } = await start()
        channel.hintChannel('read', '7')
        const chat = bar(screen(100).box)
        expect(chat.channel).toBe('7')

        // The first chat that Phoenix loads counts, and after that the first one that it marks as read
        ask(chat, 'load', '8')
        ask(chat, 'load', '9')
        expect(chat.channel).toBe('8')
        ask(chat, 'read', '10')
        ask(chat, 'read', '11')
        expect(chat.channel).toBe('10')
    })

    it('name no other chat when the user forwards a message to one', async () => {
        const { bar, channel, ask } = await start()
        channel.hintChannel('read', '7')
        const chat = bar(screen(100).box)
        ask(chat, 'send', '8')
        expect(chat.channel).toBe('7')

        // A message that the user sends from a chat of which nothing told is for that one
        const other = bar(screen(200).box)
        ask(other, 'send', '9')
        expect(other.channel).toBe('9')
    })

    it('come late after the start of the app, once Phoenix is connected', async () => {
        const { bar, chats, ask } = await start()
        const chat = bar(screen(100).box)
        app.now += 20_000
        ask(chat, 'load', '7')
        expect(chat.channel).toBe('0')

        // Reading the first message of a connection takes longer than the request after it
        app.now += 500
        chats.chatsConnected()
        expect(chat.channel).toBe('7')
    })

    it('come after the connection too', async () => {
        const { bar, chats, ask } = await start()
        const chat = bar(screen(100).box)
        app.now += 20_000
        chats.chatsConnected()
        app.now += 1000
        ask(chat, 'load', '7')
        expect(chat.channel).toBe('7')

        // A new connection changes nothing that is known
        ask(chat, 'load', '8')
        chats.chatsConnected()
        expect(chat.channel).toBe('7')
    })
})

describe('the channel of a list of messages', () => {
    it('is the one that most of its messages are from', async () => {
        const { bar, chats, ask } = await start()
        load('7', '11', '12')
        const { list, box } = screen(100)
        messages(list, '11', '12', '99')
        bar(box)
        expect(chats.channelOfList(list)).toBe('7')

        // A thread over the chat, in which nothing is known
        const over = screen(200)
        messages(over.list, '91', '92')
        const thread = bar(over.box)
        expect(chats.channelOfList(over.list)).toBeUndefined()
        ask(thread, 'typing', '9')
        expect(chats.channelOfList(over.list)).toBe('9')
        expect(chats.channelOfList(list)).toBe('7')
    })

    it('is none for a list without messages and without a chat bar', async () => {
        const { bar, chats, ask } = await start()
        view(50, Root, 'navigator')
        ask(bar(screen(100, 50).box), 'typing', '7')
        view(200, 50)
        view(201, 200, 'list')
        expect(chats.channelOfList(201)).toBeUndefined()
        expect(chats.channelOfList(999)).toBeUndefined()
    })
})

describe('the list of messages of a bar', () => {
    it('is the one on its own screen', async () => {
        const { bar } = await start()
        load('7', '11', '12')
        load('9', '31', '32')
        const below = screen(100)
        messages(below.list, '11', '12')
        const chat = bar(below.box)

        // A thread over the chat, whose messages are still to come
        const over = screen(200)
        const thread = bar(over.box)
        expect(thread.channel).toBe('0')
        messages(over.list, '31', '32')
        expect(thread.channel).toBe('9')
        expect(chat.channel).toBe('7')
    })

    it('is none of another page or of a window', async () => {
        const { bar } = await start()
        load('7', '11', '12')
        view(50, Root, 'navigator')
        const page = screen(100, 50)
        const other = screen(200, 50)
        messages(other.list, '11', '12')
        expect(bar(page.box).channel).toBe('0')

        // A sheet with messages over a chat without any
        view(60, Root)
        const open = screen(300, 60)
        view(70, 60, 'sheet')
        view(71, 70, 'list')
        messages(71, '11', '12')
        expect(bar(open.box).channel).toBe('0')
    })

    it('is the nearer one of two', async () => {
        const { bar } = await start()
        load('7', '11', '12')
        load('8', '21', '22', '23')
        const { list, box } = screen(100)
        // What others said about the user, beside the chat
        view(90, Root, 'list')
        messages(90, '21', '22', '23')
        messages(list, '99')
        const chat = bar(box)
        expect(chat.channel).toBe('0')

        more(list, '11', '12')
        expect(chat.channel).toBe('7')
    })
})
