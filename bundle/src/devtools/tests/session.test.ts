import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { HookKey, installHook, resetHook } from '../hook'

// The tests have no `~` paths
vi.mock('~/console/text', () => import('../../console/text'))
vi.mock('~/inspector/details', () => import('../../inspector/details'))
vi.mock('~/inspector/fiber', () => import('../../inspector/fiber'))

const {
    createDevTools,
    HookSettings,
    isDevToolsRunning,
    resetDevTools,
    subscribeDevTools,
    TypedLookMs,
} = await import('../session')

type Scope = Record<string, unknown>

/**
 * A backend of React DevTools with the parts that the session uses, as the computer sends it: a module that installs
 * its hook only where none is, and that can't be taken away again.
 */
const FakeBackend = `
var fake = self.__fake = { initialized: 0, connections: [] };
module.exports = {
    initialize: function (settings, profiling, profilingSettings, filters) {
        fake.initialized++;
        fake.settings = settings;
        fake.filters = filters;
        if (Object.prototype.hasOwnProperty.call(self, '__REACT_DEVTOOLS_GLOBAL_HOOK__')) return;
        var nextId = 100;
        var roots = new Map();
        var agentListeners = {};
        var hook = {
            renderers: new Map(),
            rendererInterfaces: new Map(),
            commits: [],
            inject: function (renderer) {
                if (renderer.refused) throw new Error('refused');
                var id = ++nextId;
                hook.renderers.set(id, renderer);
                hook.rendererInterfaces.set(id, {});
                return id;
            },
            getFiberRoots: function (id) {
                if (!roots.has(id)) roots.set(id, new Set());
                return roots.get(id);
            },
            onCommitFiberRoot: function (id, root) { hook.commits.push([id, root]); },
            onCommitFiberUnmount: function () {},
            onPostCommitFiberRoot: function () {},
            setStrictMode: function () {},
            reactDevtoolsAgent: {
                addListener: function (event, listener) {
                    (agentListeners[event] = agentListeners[event] || []).push(listener);
                },
                removeListener: function (event, listener) {
                    agentListeners[event] = (agentListeners[event] || []).filter(function (other) {
                        return other !== listener;
                    });
                },
                emit: function (event, value) {
                    (agentListeners[event] || []).slice().forEach(function (listener) { listener(value); });
                },
                count: function (event) { return (agentListeners[event] || []).length; },
            },
        };
        Object.defineProperty(self, '__REACT_DEVTOOLS_GLOBAL_HOOK__', { value: hook, configurable: false });
    },
    connectWithCustomMessagingProtocol: function (options) {
        var connection = { options: options, received: [], unsubscribed: false };
        var listener = function (message) {
            connection.received.push(message);
            if (message.event === 'shutdown') options.onUnsubscribe(listener);
        };
        options.onSubscribe(listener);
        fake.connections.push(connection);
        options.onMessage('backendVersion', '8.0.1');
        return function () { connection.unsubscribed = true; };
    },
};
`

interface FakeConnection {
    options: {
        onMessage(event: string, payload: unknown): void
        isProfiling?: boolean
    }
    received: { event: string; payload?: unknown }[]
    unsubscribed: boolean
}

interface FakeHook {
    renderers: Map<number, unknown>
    rendererInterfaces: Map<number, unknown>
    commits: [number, unknown][]
    getFiberRoots(id: number): Set<unknown>
    reactDevtoolsAgent: {
        emit(event: string, value?: unknown): void
        count(event: string): number
    }
}

interface StandIn {
    inject(renderer: object): number
    onCommitFiberRoot(id: number, root: unknown): void
    onCommitFiberUnmount?: unknown
}

// Made from pieces, so no secret scanner takes it for a real one
const userToken = [`MTA${'x'.repeat(21)}`, 'GaBcDe', 'z'.repeat(38)].join('.')

const rootWith = (element: unknown) => ({
    current: { memoizedState: { element } },
})

function setup({
    renderers = [{ name: 'Fabric' }] as object[],
    install = true,
}: {
    renderers?: object[]
    install?: boolean
} = {}) {
    const scope: Scope = {}
    if (install) installHook(scope)
    const standIn = scope[HookKey] as StandIn | undefined
    const ids = renderers.map(renderer => standIn!.inject(renderer))
    const root = rootWith({})
    if (ids.length) standIn!.onCommitFiberRoot(ids[0]!, root)

    const sent: { type: string; [key: string]: unknown }[] = []
    const send = vi.fn((message: (typeof sent)[number]) => {
        sent.push(message)
        return true
    })
    const highlight = { show: vi.fn(), hide: vi.fn() }
    const devtools = createDevTools({
        send: send as never,
        highlight,
        scope,
    })

    return {
        scope,
        standIn: standIn!,
        ids,
        root,
        sent,
        send,
        highlight,
        devtools,
        start(backend = FakeBackend, filters?: unknown[]) {
            devtools.handle({ type: 'devtools-start', backend, filters })
        },
        fake: () =>
            scope.__fake as {
                initialized: number
                connections: FakeConnection[]
                settings: unknown
                filters: unknown
            },
        hook: () => scope[HookKey] as FakeHook,
        states: () => sent.filter(message => message.type === 'devtools-state'),
        messages: () =>
            sent
                .filter(message => message.type === 'devtools')
                .flatMap(message => message.messages as unknown[]),
    }
}

beforeEach(() => {
    vi.useFakeTimers()
})

afterEach(() => {
    vi.useRealTimers()
    resetDevTools()
    resetHook()
})

describe('starting', () => {
    test('runs the backend with the settings of Duskcord and the filters of the window', () => {
        const app = setup()
        app.start(FakeBackend, [{ type: 1, value: 7, isEnabled: true }])

        expect(app.states()).toEqual([
            { type: 'devtools-state', state: 'started' },
        ])
        expect(app.fake().initialized).toBe(1)
        expect(app.fake().settings).toEqual(HookSettings)
        expect(app.fake().filters).toEqual([
            { type: 1, value: 7, isEnabled: true },
        ])
        expect(app.fake().connections[0]!.options.isProfiling).toBe(false)
        expect(isDevToolsRunning()).toBe(true)
    })

    test('gives the real hook the renderers and the roots on screen', () => {
        const app = setup()
        app.start()

        const hook = app.hook()
        const [[realId, renderer]] = [...hook.renderers]
        expect(renderer).toEqual({ name: 'Fabric' })
        expect([...hook.getFiberRoots(realId!)]).toEqual([app.root])

        // React's calls now reach it, with its own ID for the renderer
        const next = rootWith({})
        app.standIn.onCommitFiberRoot(app.ids[0]!, next)
        expect(hook.commits).toEqual([[realId, next]])
    })

    test('leaves out a renderer that the real hook refuses', () => {
        const app = setup({
            renderers: [{ refused: true }, { name: 'Fabric' }],
        })
        app.start()
        expect(app.states().at(-1)).toEqual({
            type: 'devtools-state',
            state: 'started',
        })
        expect([...app.hook().renderers.values()]).toEqual([{ name: 'Fabric' }])
    })

    test.each([
        [
            'without the stand-in',
            { install: false, renderers: [] },
            FakeBackend,
            'Restart Discord',
        ],
        [
            'before React gave its calls',
            { renderers: [] },
            FakeBackend,
            "React hasn't",
        ],
        [
            'with a backend that is too old',
            {},
            'module.exports = {}',
            'too old',
        ],
        [
            'when the backend breaks',
            {},
            'module.exports = { initialize: function () { throw new Error("broken") }, connectWithCustomMessagingProtocol: function () {} }',
            "didn't start: broken",
        ],
        [
            'when the backend installs no hook',
            {},
            'module.exports = { initialize: function () {}, connectWithCustomMessagingProtocol: function () {} }',
            "didn't install its hook",
        ],
        [
            'when every renderer is refused',
            { renderers: [{ refused: true }] },
            FakeBackend,
            "React hasn't",
        ],
    ])('says why it stops %s', (_, options, backend, text) => {
        const app = setup(options)
        app.start(backend)

        const [state] = app.states()
        expect(state).toMatchObject({
            type: 'devtools-state',
            state: 'stopped',
        })
        expect(state!.text).toContain(text)
        expect(isDevToolsRunning()).toBe(false)
    })

    test('stays out when the app had a hook already', () => {
        const scope: Scope = { [HookKey]: { supportsFiber: true } }
        installHook(scope)
        const send = vi.fn(() => true)
        createDevTools({ send, scope }).handle({
            type: 'devtools-start',
            backend: FakeBackend,
        })
        expect(send).toHaveBeenCalledWith(
            expect.objectContaining({
                state: 'stopped',
                text: expect.stringContaining('already has a hook'),
            }),
        )
    })

    test('puts the stand-in back when the backend failed', () => {
        const app = setup()
        const standIn = app.scope[HookKey]
        app.start(
            'module.exports = { initialize: function () { throw new Error("broken") }, connectWithCustomMessagingProtocol: function () {} }',
        )
        expect(app.scope[HookKey]).toBe(standIn)
    })

    test('keeps the backend for this run of the app, and refuses another version', () => {
        const app = setup()
        app.start()
        app.devtools.handle({ type: 'devtools-stop' })
        app.start()
        expect(app.fake().initialized).toBe(1)
        expect(app.states().at(-1)).toMatchObject({ state: 'started' })

        app.devtools.handle({ type: 'devtools-stop' })
        app.start(`${FakeBackend}\n// another version`)
        expect(app.states().at(-1)!.text).toContain('Another version')
    })
})

describe('messages', () => {
    test('go to the computer together, through the filter, after the start', async () => {
        const app = setup()
        app.start()
        const { options } = app.fake().connections[0]!
        options.onMessage('saveToClipboard', `copy ${userToken}`)
        expect(app.messages()).toEqual([])

        await vi.advanceTimersByTimeAsync(16)
        expect(app.sent.map(message => message.type)).toEqual([
            'devtools-state',
            'devtools',
        ])
        expect(app.messages()).toEqual([
            { event: 'backendVersion', payload: '8.0.1' },
            { event: 'saveToClipboard', payload: 'copy [token]' },
        ])
    })

    test('from the computer reach the backend', () => {
        const app = setup()
        app.start()
        app.devtools.handle({
            type: 'devtools',
            messages: [{ event: 'inspectElement', payload: { id: 1 } }],
        })
        expect(app.fake().connections[0]!.received).toEqual([
            { event: 'inspectElement', payload: { id: 1 } },
        ])
    })

    test('from the computer that would write parts to the console of the app never reach the backend', () => {
        const app = setup()
        app.start()
        app.devtools.handle({
            type: 'devtools',
            messages: [
                {
                    event: 'logElementToConsole',
                    payload: { id: 1, rendererID: 1 },
                },
                {
                    event: 'storeAsGlobal',
                    payload: {
                        id: 1,
                        path: ['props'],
                        count: 0,
                        rendererID: 1,
                    },
                },
                { event: 'inspectElement', payload: { id: 2 } },
            ],
        })
        expect(app.fake().connections[0]!.received).toEqual([
            { event: 'inspectElement', payload: { id: 2 } },
        ])
    })

    test('that the filter can not check stop DevTools, and never go', async () => {
        const app = setup()
        app.start()
        app.fake().connections[0]!.options.onMessage('operations', [1, 2])
        app.fake().connections[0]!.options.onMessage('later', 'not sent')
        await vi.advanceTimersByTimeAsync(20)

        expect(JSON.stringify(app.messages())).not.toContain('later')
        expect(app.states().at(-1)).toMatchObject({
            state: 'stopped',
            text: expect.stringContaining("couldn't check"),
        })
        expect(isDevToolsRunning()).toBe(false)
    })

    test('that can not go stop DevTools', async () => {
        const app = setup()
        app.start()
        app.send.mockImplementation(message => {
            app.sent.push(message)
            return message.type !== 'devtools'
        })
        await vi.advanceTimersByTimeAsync(20)
        expect(app.states().at(-1)).toMatchObject({
            state: 'stopped',
            text: expect.stringContaining("couldn't keep up"),
        })
    })
})

describe('what was typed in a password field', () => {
    test('is hidden in the values of the part that keeps it', async () => {
        const typed = ['hunter', '2', 'secret'].join('')
        const app = setup()
        // The tree of the root on screen: a page that keeps the text, and the field that it draws
        const field = {
            tag: 5,
            memoizedProps: { secureTextEntry: true, text: typed },
            child: null,
            sibling: null,
        }
        app.root.current = {
            tag: 3,
            child: { tag: 0, memoizedProps: {}, child: field, sibling: null },
            sibling: null,
        } as never
        app.start()

        app.fake().connections[0]!.options.onMessage('inspectedElement', {
            type: 'full-data',
            id: 7,
            value: {
                hooks: {
                    data: [{ id: 0, name: 'State', value: typed }],
                    cleaned: [],
                    unserializable: [],
                },
            },
        })
        app.fake().connections[0]!.options.onMessage('saveToClipboard', {
            value: JSON.stringify(typed),
        })
        await vi.advanceTimersByTimeAsync(20)

        expect(
            app.messages().map(message => (message as { event: string }).event),
        ).toEqual(['backendVersion', 'inspectedElement', 'saveToClipboard'])
        expect(JSON.stringify(app.messages())).not.toContain(typed)
    })

    test('stays hidden after the field went away', async () => {
        const typed = ['hunter', '2', 'secret'].join('')
        const app = setup()
        const page = {
            tag: 0,
            memoizedProps: {},
            child: {
                tag: 5,
                memoizedProps: { secureTextEntry: true, text: typed },
                child: null,
                sibling: null,
            },
            sibling: null,
        }
        app.root.current = { tag: 3, child: page, sibling: null } as never
        app.start()
        const { options } = app.fake().connections[0]!
        const inspected = (id: number) =>
            options.onMessage('inspectedElement', {
                type: 'full-data',
                id,
                value: { props: { data: { draft: typed }, cleaned: [] } },
            })
        inspected(1)

        // The login screen closed, and a part still keeps the text
        page.child = null as never
        inspected(2)
        await vi.advanceTimersByTimeAsync(20)

        expect(
            app.messages().map(message => (message as { event: string }).event),
        ).toEqual(['backendVersion', 'inspectedElement', 'inspectedElement'])
        expect(JSON.stringify(app.messages())).not.toContain(typed)
    })
})

describe('what was typed, as the screen changes', () => {
    const typed = ['hunter', '2', 'secret'].join('')

    interface FakeFiber {
        tag: number
        memoizedProps: Record<string, unknown>
        child: FakeFiber | null
        sibling: null
    }

    const fieldWith = (text: string): FakeFiber => ({
        tag: 5,
        memoizedProps: { secureTextEntry: true, text },
        child: null,
        sibling: null,
    })

    /** A page on screen, whose child can change. */
    function pageOn(app: ReturnType<typeof setup>, child: FakeFiber | null) {
        const page: FakeFiber = {
            tag: 0,
            memoizedProps: {},
            child,
            sibling: null,
        }
        app.root.current = {
            tag: 3,
            memoizedState: { element: {} },
            child: page,
            sibling: null,
        } as never
        return page
    }

    const commit = (app: ReturnType<typeof setup>) =>
        app.standIn.onCommitFiberRoot(app.ids[0]!, app.root)

    /** What DevTools shows of a part that holds these texts. */
    async function shown(app: ReturnType<typeof setup>, ...texts: string[]) {
        app.fake().connections[0]!.options.onMessage('inspectedElement', {
            type: 'full-data',
            id: 1,
            value: {
                props: { data: { texts }, cleaned: [], unserializable: [] },
            },
        })
        await vi.advanceTimersByTimeAsync(20)
        return JSON.stringify(app.messages())
    }

    test('stays hidden after its field went away, also when DevTools showed no part meanwhile', async () => {
        const app = setup()
        app.start()
        const page = pageOn(app, null)
        await vi.advanceTimersByTimeAsync(TypedLookMs)

        page.child = fieldWith(typed)
        commit(app)
        page.child = null
        commit(app)
        await vi.advanceTimersByTimeAsync(TypedLookMs)

        const text = await shown(app, typed, 'fine')
        expect(text).not.toContain(typed)
        expect(text).toContain('fine')
        // The backend still gets each change
        expect(app.hook().commits).toHaveLength(2)
    })

    test('is found in the fields on screen as DevTools starts', async () => {
        const app = setup()
        const page = pageOn(app, fieldWith(typed))
        app.start()

        page.child = null
        commit(app)
        await vi.advanceTimersByTimeAsync(TypedLookMs)
        expect(await shown(app, typed)).not.toContain(typed)
    })

    test('is found in changes that come fast, at the end of the wait', async () => {
        const [first, second] = ['first', 'second'].map(
            word => `${word}${typed}`,
        )
        const app = setup()
        app.start()
        const page = pageOn(app, fieldWith(first))
        await vi.advanceTimersByTimeAsync(TypedLookMs)

        commit(app)
        page.child = fieldWith(second)
        commit(app)
        await vi.advanceTimersByTimeAsync(TypedLookMs - 1)
        page.child = fieldWith(`${second}!`)
        commit(app)
        await vi.advanceTimersByTimeAsync(1)
        page.child = null
        commit(app)
        await vi.advanceTimersByTimeAsync(TypedLookMs)

        const text = await shown(app, first, `${second}!`)
        expect(text).not.toContain(first)
        expect(text).not.toContain(second)
    })

    test('is no longer looked for once DevTools stops', async () => {
        const app = setup()
        app.start()
        await vi.advanceTimersByTimeAsync(20)
        commit(app)
        expect(vi.getTimerCount()).toBe(1)

        app.devtools.handle({ type: 'devtools-stop' })
        expect(vi.getTimerCount()).toBe(0)
        commit(app)
        expect(vi.getTimerCount()).toBe(0)
    })
})

describe('stopping', () => {
    test('lets the backend go of everything, and stops passing React on', () => {
        const app = setup()
        app.start()
        const hook = app.hook()
        const connection = app.fake().connections[0]!

        app.devtools.handle({ type: 'devtools-stop' })

        expect(connection.received).toEqual([{ event: 'shutdown' }])
        expect(connection.unsubscribed).toBe(true)
        expect(hook.renderers.size).toBe(0)
        expect(hook.rendererInterfaces.size).toBe(0)
        expect(app.standIn.onCommitFiberUnmount).toBeUndefined()
        app.standIn.onCommitFiberRoot(app.ids[0]!, rootWith({}))
        expect(hook.commits).toEqual([])
        expect(app.highlight.hide).toHaveBeenCalled()
        expect(app.states().at(-1)).toEqual({
            type: 'devtools-state',
            state: 'stopped',
        })
        expect(isDevToolsRunning()).toBe(false)
    })

    test('says nothing when the link ended', () => {
        const app = setup()
        app.start()
        app.devtools.stop()
        expect(app.states()).toHaveLength(1)
        expect(isDevToolsRunning()).toBe(false)
    })

    test('drops messages that wait, and takes none after', async () => {
        const app = setup()
        app.start()
        const { options } = app.fake().connections[0]!
        app.devtools.handle({ type: 'devtools-stop' })
        options.onMessage('late', 1)
        app.devtools.handle({
            type: 'devtools',
            messages: [{ event: 'inspectElement' }],
        })
        await vi.advanceTimersByTimeAsync(20)
        expect(app.messages()).toEqual([])
    })

    test('a new start stops the last one first', () => {
        const app = setup()
        app.start()
        app.start()
        expect(app.fake().connections[0]!.unsubscribed).toBe(true)
        expect(app.fake().connections).toHaveLength(2)
        expect(app.states().map(state => state.state)).toEqual([
            'started',
            'started',
        ])
    })
})

describe('the highlight', () => {
    test('frames what DevTools points at, until it lets go', () => {
        const app = setup()
        app.start()
        const agent = app.hook().reactDevtoolsAgent
        const elements = [{ __internalInstanceHandle: {} }]

        agent.emit('showNativeHighlight', elements)
        expect(app.highlight.show).toHaveBeenCalledWith(elements)
        agent.emit('showNativeHighlight', 'no list')
        expect(app.highlight.show).toHaveBeenCalledOnce()
        agent.emit('hideNativeHighlight')
        expect(app.highlight.hide).toHaveBeenCalledOnce()

        app.devtools.handle({ type: 'devtools-stop' })
        expect(agent.count('showNativeHighlight')).toBe(0)
        expect(agent.count('hideNativeHighlight')).toBe(0)
    })
})

describe("the backend's own timers", () => {
    test('keep their errors, also after DevTools stopped', () => {
        const app = setup()
        app.start(`${FakeBackend}
self.__later = function (message) {
    setTimeout(function () { throw new Error(message); }, 1000);
};`)
        // As the real backend does a second after a part was picked
        const later = app.scope.__later as (message: string) => void
        later('Expected mounted root to have known pseudo key.')
        app.devtools.handle({ type: 'devtools-stop' })

        expect(() => vi.advanceTimersByTime(1000)).not.toThrow()
    })
})

test('tells its subscribers whether it runs', () => {
    const app = setup()
    const listener = vi.fn()
    const unsubscribe = subscribeDevTools(listener)
    app.start()
    app.devtools.handle({ type: 'devtools-stop' })
    expect(listener).toHaveBeenCalledTimes(2)
    unsubscribe()
    app.start()
    expect(listener).toHaveBeenCalledTimes(2)
})
