import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { foreignProps } from '../../../phoenix/native/foreign'
import type { MessageRow, RowInput } from '../chat'

const files = new Map<string, string>()
const stores = new Map<string, (store: unknown) => void>()
const chatModules: ((exports: object) => void)[] = []
const fabric = {
    state: 'waiting' as string,
    interceptor: undefined as unknown,
}
const nativeCalls: { name: string; args: unknown[] }[] = []
const world = globalThis as Record<string, unknown>

vi.mock('~/inspector/fiber', () => import('../../inspector/fiber'))
vi.mock('@duskcord/modules/native', () => ({
    callNativeMethod: async (name: string, args: unknown[]) => {
        nativeCalls.push({ name, args })
        return 1
    },
}))
vi.mock('@duskcord/modules/native/fs', () => ({
    getConstants: () => ({ files: '/files' }),
    existsSync: (path: string) => files.has(path),
    readFileSync: (path: string) => files.get(path),
    writeFile: async (path: string, text: string) => void files.set(path, text),
}))
vi.mock('@duskcord/discord/common/tokens', () => ({
    Tokens: {
        default: {
            colors: { TEXT_BRAND: 'brand' },
            internal: {
                resolveSemanticColor: (theme: unknown, token: string) =>
                    token === 'brand'
                        ? theme === 'light'
                            ? '#0000ff'
                            : '#00ff00'
                        : undefined,
            },
        },
    },
}))
vi.mock('@duskcord/discord/flux', () => ({
    getStore: (name: string, callback: (store: unknown) => void) => {
        stores.set(name, callback)
        return () => {}
    },
}))
vi.mock('@duskcord/modules/finders', () => ({
    getModules: (_: unknown, callback: (exports: object) => void) => {
        chatModules.push(callback)
        return () => {}
    },
    lookupModule: () => [undefined],
}))
vi.mock('@duskcord/modules/finders/filters', () => ({
    withProps: (...props: string[]) => ({ props }),
}))
vi.mock('react-native', () => ({
    I18nManager: { isRTL: false },
    /** `#rrggbbaa` as `0xaarrggbb` */
    processColor: (hex: string) =>
        Number.parseInt(`${hex.slice(7, 9)}${hex.slice(1, 7)}`, 16),
}))
vi.mock('../fabric', () => ({
    getFabricHookState: () => fabric.state,
    isFabricHookUsed: () => false,
    getFabricCalls: () => null,
    setFabricInterceptor: (next: unknown) => {
        fabric.interceptor = next
    },
}))

const Me = '100'

function fakeStore<T extends object>(extra: T) {
    const listeners = new Set<() => void>()
    return {
        ...extra,
        addChangeListener: (listener: () => void) =>
            void listeners.add(listener),
        emitChange: vi.fn(() => {
            for (const listener of listeners) listener()
        }),
    }
}

async function start(sheet = '') {
    vi.resetModules()
    const store = await import('../store')
    const runtime = await import('../runtime')
    const { StyleEngine } = await import('../engine')
    const refresh = vi.spyOn(StyleEngine.prototype, 'refresh')

    store.setStyles({ sheet })
    runtime.startStyleEngine()

    const themeStore = fakeStore({ theme: 'dark' })
    const userStore = fakeStore({ getCurrentUser: () => ({ id: Me }) })

    /** Discord's row maker, patched */
    const chat = {
        generateMessageRowData: (input: RowInput): MessageRow => ({
            type: 1,
            message: {
                authorId: (input.message?.author?.id as string) ?? '200',
            },
        }),
    }

    return {
        store,
        runtime,
        refresh,
        chat,
        themeStore,
        userStore,
        findStores() {
            stores.get('ThemeStore')!(themeStore)
            stores.get('UserStore')!(userStore)
        },
        findChat() {
            for (const callback of chatModules) callback(chat)
        },
    }
}

beforeEach(() => {
    files.clear()
    stores.clear()
    chatModules.length = 0
    fabric.state = 'waiting'
    fabric.interceptor = undefined
    nativeCalls.length = 0
    world.__DUSKCORD_PHOENIX_STYLE__ = undefined
    vi.useFakeTimers()
})

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('starting', () => {
    test('takes React Native calls while the hook can get them', async () => {
        const { runtime } = await start()
        expect(fabric.interceptor).toBeDefined()
        expect(runtime.getStylesStatus()).toMatchObject({
            hook: 'waiting',
            running: true,
            internals: false,
            chatPatched: false,
        })
    })

    test('leaves React Native alone without the hook', async () => {
        fabric.state = 'missing'
        await start()
        expect(fabric.interceptor).toBeUndefined()
    })

    test('once', async () => {
        const { runtime } = await start()
        const first = fabric.interceptor
        runtime.startStyleEngine()
        expect(fabric.interceptor).toBe(first)
        expect(chatModules).toHaveLength(1)
    })
})

describe('the host of the engine', () => {
    test('waits as long as the engine asks', async () => {
        const { refresh } = await start('View { opacity: 0.5 }')
        const engine = refresh.mock.contexts[0] as {
            host: { schedule(run: () => void, ms?: number): void }
        }
        const run = vi.fn()

        engine.host.schedule(run, 100)
        vi.advanceTimersByTime(99)
        expect(run).not.toHaveBeenCalled()
        vi.advanceTimersByTime(1)
        expect(run).toHaveBeenCalledOnce()

        engine.host.schedule(run)
        vi.advanceTimersByTime(0)
        expect(run).toHaveBeenCalledTimes(2)
    })
})

describe('message rules in the chat', () => {
    test('rows of matched messages get the style', async () => {
        const { chat, findChat, findStores, runtime } = await start(
            'message:self { name-color: red } message:bot { color: blue }',
        )
        findStores()
        findChat()

        const own = chat.generateMessageRowData({
            message: { author: { id: Me } },
        })
        expect(own.message).toMatchObject({
            usernameColor: 0xffff0000,
            roleColor: 0xffff0000,
            colorString: 0xffff0000,
            roleColors: null,
        })

        const other = chat.generateMessageRowData({
            message: { author: { id: '300' } },
        })
        expect(other.message).toStrictEqual({ authorId: '300' })
        expect(runtime.getStylesStatus()).toMatchObject({
            chatPatched: true,
            chatStyled: 1,
        })
    })

    test('theme colors of the shown theme', async () => {
        const { chat, findChat, findStores, themeStore } = await start(
            'message { color: theme(TEXT_BRAND) }',
        )
        findStores()
        findChat()

        expect(chat.generateMessageRowData({}).message!.textColor).toBe(
            0xff00ff00,
        )
        themeStore.theme = 'light'
        expect(chat.generateMessageRowData({}).message!.textColor).toBe(
            0xff0000ff,
        )
    })

    test('rows stay as they are without message rules, and nothing is read for them', async () => {
        const { chat, findChat, findStores, userStore } =
            await start('View { margin: 4 }')
        findStores()
        const getCurrentUser = vi.spyOn(userStore, 'getCurrentUser')
        findChat()
        const row = chat.generateMessageRowData({})
        expect(row).toStrictEqual({ type: 1, message: { authorId: '200' } })
        expect(getCurrentUser).not.toHaveBeenCalled()
    })

    test('a broken row is counted and passed on', async () => {
        const { chat, findChat, runtime } = await start(
            'message { color: red }',
        )
        findChat()
        const broken = { type: 1 }
        Object.defineProperty(broken, 'message', {
            get() {
                throw new Error('broken')
            },
        })
        chat.generateMessageRowData = () => broken as MessageRow
        // The patch keeps the original it wrapped, so wrap the broken one again
        findChat()

        expect(chat.generateMessageRowData({})).toBe(broken)
        expect(runtime.getStylesStatus().chatErrors).toBe(1)
    })

    test('the chat draws again when message rules change, and only then', async () => {
        const { findStores, store, themeStore } = await start(
            'message { color: red }',
        )
        findStores()
        expect(themeStore.emitChange).not.toHaveBeenCalled()

        store.setStyles({ sheet: 'message { color: red } View { margin: 4 }' })
        expect(themeStore.emitChange).not.toHaveBeenCalled()

        store.setStyles({ sheet: 'message { color: blue } View { margin: 4 }' })
        expect(themeStore.emitChange).toHaveBeenCalledOnce()

        store.setStyles({ enabled: false })
        expect(themeStore.emitChange).toHaveBeenCalledTimes(2)
    })
})

describe('rules for parts', () => {
    test('only they go to the engine', async () => {
        const { runtime } = await start(
            'message { color: red } View { margin: 4 }',
        )
        expect(runtime.getStylesStatus().engine?.rules).toBe(1)
    })

    test("plugins' sheets apply as they come and go", async () => {
        const { runtime, store } = await start('')
        const { remove } = store.addStyleSheet(
            'plugin/',
            'Plugin',
            'View { margin: 4 } Text { opacity: 0.5 }',
        )
        expect(runtime.getStylesStatus().engine?.rules).toBe(2)

        remove()
        expect(runtime.getStylesStatus().engine?.rules).toBe(0)
    })

    test("the theme's sheet applies as it comes and goes", async () => {
        const { runtime, store } = await start('Text { opacity: 0.5 }')
        const { compileSheet } = await import('../sheet/compile')
        store.setThemeSheet({
            id: 'theme',
            name: 'Theme',
            compiled: compileSheet('View { margin: 4 } Image { opacity: 1 }'),
        })
        expect(runtime.getStylesStatus().engine?.rules).toBe(3)

        store.setThemeSheet(null)
        expect(runtime.getStylesStatus().engine?.rules).toBe(1)
    })
})

describe('refreshing rules for parts', () => {
    test('after the theme changes, for rules with theme colors', async () => {
        const plain = await start('View { margin: 4 }')
        plain.findStores()
        plain.refresh.mockClear()
        plain.themeStore.emitChange()
        expect(plain.refresh).not.toHaveBeenCalled()

        const themed = await start('View { background: theme(TEXT_BRAND) }')
        themed.refresh.mockClear()
        themed.findStores()
        expect(themed.refresh).toHaveBeenCalledOnce()
        themed.themeStore.emitChange()
        expect(themed.refresh).toHaveBeenCalledTimes(2)
    })

    test('after the account changes, for rules about the user', async () => {
        const personal = await start('View[user.id=@me] { margin: 4 }')
        personal.refresh.mockClear()
        personal.findStores()
        expect(personal.refresh).toHaveBeenCalledOnce()

        personal.userStore.emitChange()
        expect(personal.refresh).toHaveBeenCalledOnce()

        personal.userStore.getCurrentUser = () => ({ id: '999' })
        personal.userStore.emitChange()
        expect(personal.refresh).toHaveBeenCalledTimes(2)
    })

    test('`@me` inside `:not` counts', async () => {
        const personal = await start('View:not([user.id=@me]) { margin: 4 }')
        personal.refresh.mockClear()
        personal.findStores()
        expect(personal.refresh).toHaveBeenCalledOnce()
    })

    test('with every change of the sheet', async () => {
        const { refresh, store } = await start('View { margin: 4 }')
        refresh.mockClear()
        store.setStyles({ sheet: 'View { margin: 8 }' })
        expect(refresh).toHaveBeenCalledOnce()

        // Nothing that matters changed
        store.stylesStore.setState({ revertAt: 5 })
        expect(refresh).toHaveBeenCalledOnce()
    })
})

describe("rules for Discord's Phoenix client", () => {
    const sent = () =>
        (nativeCalls.at(-1)!.args[0] as { rules: { box: object }[] }).rules

    test('stay in the bundle in the other client', async () => {
        const { runtime, store } = await start(
            '[testID="composer.gift"] { display: none }',
        )
        store.setStyles({ sheet: 'View { margin: 8 }' })

        expect(nativeCalls).toEqual([])
        expect(runtime.getStylesStatus().phoenix).toBeUndefined()
    })

    test('go to the app, with every change of the sheet and of the theme', async () => {
        world.__DUSKCORD_PHOENIX_STYLE__ = foreignProps
        const { runtime, store, themeStore, findStores } = await start(
            '[testID="composer.gift"] { background: theme(TEXT_BRAND) } Avatar { margin: 4 }',
        )

        expect(nativeCalls.map(call => call.name)).toEqual([
            'duskcord.phoenix.styles.set',
        ])
        expect(sent().map(rule => rule.box)).toEqual([
            { background: 0xff00ff00 },
        ])
        expect(runtime.getStylesStatus().phoenix).toMatchObject({
            rules: 1,
            leftOut: 1,
        })

        // The same theme gives the same rules, which the app already has
        findStores()
        expect(nativeCalls).toHaveLength(1)

        themeStore.theme = 'light'
        themeStore.emitChange()
        expect(nativeCalls).toHaveLength(2)
        expect(sent().map(rule => rule.box)).toEqual([
            { background: 0xff0000ff },
        ])

        store.setStyles({ enabled: false })
        expect(nativeCalls).toHaveLength(3)
        expect(sent()).toEqual([])
    })
})
