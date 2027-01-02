import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Stands in for the app: the views with a name that Phoenix shows, and what the scripts asked of it. */
const app = vi.hoisted(() => ({
    on: true,
    epoch: 1,
    views: [] as Array<[number, string]>,
    calls: [] as Array<[string, ...unknown[]]>,
}))

const matches = (pattern: string, name: string) =>
    pattern.endsWith('*')
        ? name.startsWith(pattern.slice(0, -1))
        : name === pattern

vi.mock('../../native/app', () => ({
    callApp(method: string, ...args: unknown[]) {
        app.calls.push([method, ...args])
        switch (method) {
            case 'views.state':
                return { on: app.on, epoch: app.epoch }
            case 'views.watch':
                return app.views.filter(([, name]) =>
                    (args[0] as string[]).some(pattern =>
                        matches(pattern, name),
                    ),
                )
            case 'views.send':
            case 'views.decide':
                return true
            case 'views.path':
                return [{ i: args[0], k: 'view', p: 1, n: 'send', c: [4, 5] }]
            default:
                return undefined
        }
    },
}))
vi.mock('../../host', () => ({
    hostLog: vi.fn(),
    LogLevel: { Trace: 0, Info: 1, Warn: 2, Error: 3 },
}))
vi.mock('../../env/console', () => ({ describe: String }))

/** The module keeps what it asked the app, so every test gets a new one. */
const load = () => import('../views')

const calls = (method: string) =>
    app.calls.filter(call => call[0] === method).map(call => call.slice(1))

beforeEach(() => {
    vi.resetModules()
    app.on = true
    app.epoch = 1
    app.views = []
    app.calls.length = 0
})

describe('watching names', () => {
    it('tells a new watcher the views that are there, then what comes and goes', async () => {
        const views = await load()
        app.views = [
            [5, 'composer'],
            [6, 'send'],
        ]
        const seen: unknown[] = []
        views.watch({
            names: ['composer', 'composer.*'],
            changed: (id, name, came) => seen.push([id, name, came]),
            settled: () => seen.push('settled'),
        })

        expect(calls('views.watch')).toEqual([[['composer', 'composer.*']]])
        expect(seen).toEqual([[5, 'composer', true], 'settled'])
        expect(views.viewsNamed('composer')).toEqual([5])

        seen.length = 0
        views.receiveViews([
            ['+', 7, 'composer.gift'],
            ['-', 5, 'composer'],
            ['+', 8, 'other'],
        ])
        expect(seen).toEqual([
            [7, 'composer.gift', true],
            [5, 'composer', false],
            'settled',
        ])
        expect(views.viewsNamed('composer')).toEqual([])
        expect(views.nameOf(7)).toBe('composer.gift')
    })

    it('asks the app for the names of every watcher, and for fewer when one ends', async () => {
        const views = await load()
        views.watch({ names: ['composer'] })
        const end = views.watch({ names: ['send', 'composer'] })
        end()

        expect(calls('views.watch')).toEqual([
            [['composer']],
            [['composer', 'send']],
            [['composer']],
        ])
    })

    it('tells each watcher only its own names', async () => {
        const views = await load()
        const a = vi.fn()
        const b = vi.fn()
        views.watch({ names: ['composer'], changed: a })
        views.watch({ names: ['alert-scroll:*'], changed: b })

        views.receiveViews([['+', 9, 'alert-scroll:delete-message-1']])

        expect(a).not.toHaveBeenCalled()
        expect(b).toHaveBeenCalledWith(9, 'alert-scroll:delete-message-1', true)
    })

    it('takes a view that got another name as gone and come', async () => {
        const views = await load()
        app.views = [[5, 'send']]
        const seen: unknown[] = []
        views.watch({
            names: ['send', 'voice'],
            changed: (id, name, came) => seen.push([id, name, came]),
        })
        seen.length = 0

        views.receiveViews([
            ['-', 5, 'send'],
            ['+', 5, 'voice'],
        ])

        expect(seen).toEqual([
            [5, 'send', false],
            [5, 'voice', true],
        ])
        expect(views.nameOf(5)).toBe('voice')
    })

    it('forgets every view when Phoenix starts its views anew', async () => {
        const views = await load()
        app.views = [[5, 'composer']]
        const reset = vi.fn()
        views.watch({ names: ['composer'], reset })

        views.receiveViews([['r', 2]])

        expect(reset).toHaveBeenCalledOnce()
        expect(views.epoch()).toBe(2)
        expect(views.viewsNamed('composer')).toEqual([])
    })

    it("stops for good when the app says that scripts are off Phoenix's screens", async () => {
        const views = await load()
        const stopped = vi.fn()
        const changed = vi.fn()
        views.watch({ names: ['composer'], stopped, changed })

        views.receiveViews([['x']])
        views.receiveViews([['+', 5, 'composer']])

        expect(stopped).toHaveBeenCalledOnce()
        expect(changed).not.toHaveBeenCalled()
        expect(views.screensOn()).toBe(false)
        app.calls.length = 0
        expect(views.press(5, 'composer')).toBe(false)
        views.hide({}, [{ name: 'composer' }])
        expect(app.calls).toEqual([])
    })

    it('keeps one failing watcher from the others', async () => {
        const views = await load()
        const other = vi.fn()
        views.watch({
            names: ['composer'],
            changed() {
                throw new Error('broken')
            },
        })
        views.watch({ names: ['composer'], changed: other })

        views.receiveViews([['+', 5, 'composer']])

        expect(other).toHaveBeenCalledWith(5, 'composer', true)
    })
})

describe('hidden views', () => {
    it('hides what any owner names, each rule once', async () => {
        const views = await load()
        const a = {}
        const b = {}
        views.hide(a, [{ name: 'composer.gift' }])
        views.hide(b, [
            { name: 'composer.gift' },
            { name: 'alert-scroll:*', reach: 'window', holdMs: 1500 },
        ])
        views.hide(a, [])

        expect(calls('views.hide')).toEqual([
            [[{ n: 'composer.gift', r: 'wrappers' }]],
            [
                [
                    { n: 'composer.gift', r: 'wrappers' },
                    { n: 'alert-scroll:*', r: 'window', h: 1500 },
                ],
            ],
        ])
    })

    it('asks the app again only when the rules differ', async () => {
        const views = await load()
        const owner = {}
        views.hide(owner, [{ name: 'composer.gift' }])
        views.hide(owner, [{ name: 'composer.gift' }])
        views.hide(owner, [])
        views.hide(owner, [])

        expect(calls('views.hide')).toEqual([
            [[{ n: 'composer.gift', r: 'wrappers' }]],
            [[]],
        ])
    })
})

describe('events', () => {
    it('asks for the kinds of every listener and hands each its kinds', async () => {
        const views = await load()
        const typed = vi.fn()
        const pressed = vi.fn()
        views.listen([{ kind: 'changeText' }], typed)
        const end = views.listen(
            [{ kind: 'press', names: ['message.actions.delete'] }],
            pressed,
        )

        views.receiveViews([
            ['e', 'changeText', 5, 'composer', { text: 'hi' }],
            ['e', 'press', 9, 'message.actions.delete', null],
        ])
        end()

        expect(typed).toHaveBeenCalledExactlyOnceWith({
            kind: 'changeText',
            id: 5,
            name: 'composer',
            data: { text: 'hi' },
        })
        expect(pressed).toHaveBeenCalledExactlyOnceWith({
            kind: 'press',
            id: 9,
            name: 'message.actions.delete',
            data: {},
        })
        expect(calls('views.listen')).toEqual([
            [[{ e: 'changeText' }]],
            [
                [
                    { e: 'changeText' },
                    { e: 'press', n: ['message.actions.delete'] },
                ],
            ],
            [[{ e: 'changeText' }]],
        ])
    })
})

describe('listeners of one kind of event', () => {
    it('each hear the views that they named', async () => {
        const views = await load()
        const rows = vi.fn()
        const remove = vi.fn()
        const all = vi.fn()
        views.listen(
            [{ kind: 'press', names: ['navigation.channel:*', 'dm.row:*'] }],
            rows,
        )
        views.listen(
            [{ kind: 'press', names: ['message.actions.delete'] }],
            remove,
        )
        views.listen([{ kind: 'press' }], all)

        views.receiveViews([
            ['e', 'press', 1, 'navigation.channel:5', null],
            ['e', 'press', 2, 'message.actions.delete', null],
            ['e', 'press', 3, 'dm.row:6', null],
            ['e', 'press', 4, null, null],
            ['e', 'longPress', 5, 'dm.row:6', null],
        ])

        expect(rows.mock.calls.map(([event]) => event.id)).toEqual([1, 3])
        expect(remove.mock.calls.map(([event]) => event.id)).toEqual([2])
        expect(all.mock.calls.map(([event]) => event.id)).toEqual([1, 2, 3, 4])
    })
})

describe('what is asked of one view', () => {
    it('reads the views around one as the app describes them', async () => {
        const views = await load()
        expect(views.above(7, 3)).toEqual([
            {
                id: 7,
                kind: 'view',
                parent: 1,
                name: 'send',
                hidden: false,
                windowed: false,
                children: [4, 5],
            },
        ])
        expect(calls('views.path')).toEqual([[7, 3]])
    })

    it('presses and decides through the app', async () => {
        const views = await load()
        expect(views.press(7, 'alert-action:delete')).toBe(true)
        expect(views.decide(7, false)).toBe(true)
        expect(calls('views.send')).toEqual([
            [7, 'alert-action:delete', 'press'],
        ])
        expect(calls('views.decide')).toEqual([[7, false]])
    })
})

describe('an app without the screens', () => {
    it('asks the app once and nothing after that', async () => {
        app.on = false
        const views = await load()
        const changed = vi.fn()

        views.watch({ names: ['composer'], changed })
        views.listen([{ kind: 'changeText' }], vi.fn())
        views.hide({}, [{ name: 'composer.gift' }])
        expect(views.above(1, 2)).toEqual([])
        expect(views.textOf(1)).toBeUndefined()
        expect(views.note(1, 'composer')).toBe(false)
        views.receiveViews([['+', 5, 'composer']])

        expect(app.calls).toEqual([['views.state']])
        expect(changed).not.toHaveBeenCalled()
    })
})
