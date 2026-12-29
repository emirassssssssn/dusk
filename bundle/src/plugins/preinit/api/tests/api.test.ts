import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { InitPluginApi } from '@duskcord/plugins/types'

// Only what talks to Discord or the phone is fake: the registries and the settings store are the real ones

// A constant that the build sets
Object.assign(globalThis, { __BUILD_FLAG_DEBUG_LAZY_VALUES__: false })

const pList = new Map<string, FakePlugin>()
vi.mock('@duskcord/plugins/_', () => ({ pList }))

const AppFiles = '/data/user/0/com.discord/files'
const Storage = `${AppFiles}/duskcord/plugins/storage/default`

const files = new Map<string, unknown>()
const writes: [path: string, value: unknown][] = []
vi.mock('@duskcord/json-storage', () => ({
    pluginStoragePathFor: (id: string, file: string) =>
        `${Storage}/${id}/${file}`,
    getJsonStorage: (path: string) => ({
        get: async () => files.get(path),
        async set(value: unknown, replace?: boolean) {
            if (!replace) throw new Error('Settings replace the whole file')
            files.set(path, value)
            writes.push([path, value])
        },
    }),
}))

const removed: string[] = []
vi.mock('@duskcord/modules/native/fs', () => ({
    getConstants: () => ({ data: '', files: AppFiles, cache: '' }),
    move: async () => false,
    async rm(path: string) {
        removed.push(path)
        return true
    },
}))

const PluginSettingsPage = () => null
vi.mock('../settings-page', () => ({
    PluginSettingsPage,
    schemas: new WeakMap(),
}))

const closedUis: string[] = []
vi.mock('@duskcord/ui/_', () => ({
    createPluginUi: (scope: string) => [{ scope }, () => closedUis.push(scope)],
}))

const handlers: {
    command?: (
        error: unknown,
        entry: { command: { name: string }; owner?: string },
    ) => void
    menuPatch?: (error: unknown, menu: string) => void
} = {}
vi.mock('@duskcord/commands/_', async () => ({
    registry: (await import('@duskcord/commands')).registry,
    setCommandErrorHandler(handler: typeof handlers.command) {
        handlers.command = handler
    },
}))

vi.mock('@duskcord/menus/_', async () => {
    const menus = await import('@duskcord/menus')
    return {
        createMenus: menus.createMenus,
        setMenuErrorHandler: menus.setMenuErrorHandler,
        setMenuPatchErrorHandler(handler: typeof handlers.menuPatch) {
            handlers.menuPatch = handler
        },
    }
})

const { registry: commandRegistry } = await import('@duskcord/commands')
const { registries: menuRegistries } = await import('@duskcord/menus')
const { defineSettings, field } = await import('@duskcord/settings')
const Commands = await import('../commands')
const Menus = await import('../menus')
const Settings = await import('../settings')
const Ui = await import('../ui')

interface FakePlugin {
    manifest: { id: string }
    api: Record<string, any> & { cleanup(...fns: (() => unknown)[]): void }
    errors: unknown[]
    reportError(error: unknown): void
    SettingsComponent?: unknown
    stop(): void
}

function createPlugin(id: string): FakePlugin {
    const cleanups: (() => unknown)[] = []
    const errors: unknown[] = []

    const plugin: FakePlugin = {
        manifest: { id },
        api: { cleanup: (...fns) => void cleanups.push(...fns) },
        errors,
        reportError: error => void errors.push(error),
        stop() {
            for (const cleanup of cleanups.splice(0)) cleanup()
        },
    }

    pList.set(id, plugin)
    return plugin
}

type Decorator = (plugin: FakePlugin, options: Record<string, unknown>) => void

/** Runs the init of one part of the API, and returns what it adds to every plugin. */
function decoratorOf(init: (api: InitPluginApi) => void): Decorator {
    let decorator: Decorator | undefined
    init({
        decorate(given: unknown) {
            decorator = given as Decorator
        },
    } as unknown as InitPluginApi)

    if (!decorator) throw new Error('The part decorates nothing')
    return decorator
}

const log = vi.fn()

beforeEach(() => {
    vi.stubGlobal('nativeLoggingHook', log)
})

afterEach(() => {
    for (const plugin of pList.values()) plugin.stop()
    pList.clear()
    files.clear()
    writes.length = 0
    removed.length = 0
    closedUis.length = 0
    log.mockClear()
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe('commands of a plugin', () => {
    const decorate = decoratorOf(Commands.init)
    const command = (name: string) => ({
        name,
        description: 'Test',
        execute() {},
    })

    test('belong to the plugin and go away when it stops', () => {
        const plugin = createPlugin('plugin.a')
        decorate(plugin, {})

        plugin.api.commands.register(command('one'))
        plugin.api.commands.register(command('two'))

        expect(commandRegistry.get('one')?.owner).toBe('plugin.a')
        expect(commandRegistry.get('two')?.owner).toBe('plugin.a')

        plugin.stop()
        expect(commandRegistry.getEntries()).toEqual([])
    })

    test('can go away earlier, and a second stop does no harm', () => {
        const plugin = createPlugin('plugin.a')
        decorate(plugin, {})

        const unregister = plugin.api.commands.register(command('one'))
        unregister()
        expect(commandRegistry.get('one')).toBeUndefined()

        // Another plugin takes the name, and the first plugin's cleanup leaves it alone
        const other = createPlugin('plugin.b')
        decorate(other, {})
        other.api.commands.register(command('one'))

        plugin.stop()
        expect(commandRegistry.get('one')?.owner).toBe('plugin.b')
    })

    test('an error goes to the plugin that the command belongs to', () => {
        const plugin = createPlugin('plugin.a')
        decorate(plugin, {})
        const error = new Error('broken')

        handlers.command!(error, { command: command('one'), owner: 'plugin.a' })

        expect(plugin.errors).toEqual([error])
        expect(log).not.toHaveBeenCalled()
    })

    test("an error of one of Duskcord's own commands is logged", () => {
        handlers.command!(new Error('broken'), { command: command('duskcord') })

        expect(log).toHaveBeenCalledExactlyOnceWith(
            expect.stringContaining('Command "duskcord" failed'),
            2,
        )
    })
})

describe('menu items of a plugin', () => {
    const decorate = decoratorOf(Menus.init)
    const context = { messageId: '1' } as never

    test('belong to the plugin and go away when it stops', () => {
        const plugin = createPlugin('plugin.a')
        decorate(plugin, {})

        plugin.api.menus.message.add({ id: 'a', label: 'A', onPress() {} })
        plugin.api.menus.guild.add({ id: 'a', label: 'A', onPress() {} })

        expect(menuRegistries.message.size).toBe(1)
        expect(menuRegistries.guild.size).toBe(1)

        plugin.stop()
        expect(menuRegistries.message.size).toBe(0)
        expect(menuRegistries.guild.size).toBe(0)
    })

    test('two plugins can use the same ID', () => {
        const a = createPlugin('plugin.a')
        const b = createPlugin('plugin.b')
        decorate(a, {})
        decorate(b, {})

        a.api.menus.message.add({ id: 'copy', label: 'A', onPress() {} })
        b.api.menus.message.add({ id: 'copy', label: 'B', onPress() {} })

        expect(
            menuRegistries.message.getItems(context).map(({ label }) => label),
        ).toEqual(['A', 'B'])
    })

    test('an error in an item goes to its plugin', () => {
        const plugin = createPlugin('plugin.a')
        decorate(plugin, {})
        const error = new Error('broken')

        plugin.api.menus.message.add({
            id: 'a',
            label: 'A',
            onPress() {
                throw error
            },
        })
        menuRegistries.message.getItems(context)[0]!.run()

        expect(plugin.errors).toEqual([error])
    })

    test('errors of the menus themselves are logged', () => {
        handlers.menuPatch!(new Error('broken'), 'guild')
        expect(log).toHaveBeenCalledExactlyOnceWith(
            expect.stringContaining('Could not add items to the guild menu'),
            2,
        )
    })
})

describe('UI of a plugin', () => {
    const decorate = decoratorOf(Ui.init)

    test('is made on first use, for the plugin, and closes when it stops', () => {
        const plugin = createPlugin('plugin.a')
        decorate(plugin, {})

        plugin.stop()
        // Never used, so there was nothing to close
        expect(closedUis).toEqual([])

        expect(plugin.api.ui).toEqual({ scope: 'plugin.a' })
        expect(plugin.api.ui).toBe(plugin.api.ui)

        plugin.stop()
        expect(closedUis).toEqual(['plugin.a'])
    })
})

describe('settings of a plugin', () => {
    const decorate = decoratorOf(Settings.init)
    const schema = defineSettings({
        isLoud: field.toggle({ label: 'Loud', default: false }),
        volume: field.slider({
            label: 'Volume',
            default: 50,
            min: 0,
            max: 100,
        }),
    })
    const File = `${Storage}/plugin.a/settings.json`

    test("reads the saved values from the plugin's own file", async () => {
        files.set(File, { volume: 80, gone: true })
        const plugin = createPlugin('plugin.a')
        decorate(plugin, { settings: schema })

        const { settings } = plugin.api
        expect(settings.get('volume')).toBe(50)

        await settings.whenLoaded()
        expect(settings.getAll()).toEqual({ isLoud: false, volume: 80 })
    })

    test('saves only what differs from the defaults, as the whole file', async () => {
        vi.useFakeTimers()
        const plugin = createPlugin('plugin.a')
        decorate(plugin, { settings: schema })
        await plugin.api.settings.whenLoaded()

        plugin.api.settings.set('isLoud', true)
        plugin.api.settings.set('volume', 60)
        plugin.api.settings.set('volume', 50)
        await vi.runAllTimersAsync()

        expect(writes).toEqual([[File, { isLoud: true }]])
    })

    test('saves what still waits when the plugin stops', async () => {
        vi.useFakeTimers()
        const plugin = createPlugin('plugin.a')
        decorate(plugin, { settings: schema })
        await plugin.api.settings.whenLoaded()

        plugin.api.settings.set('volume', 10)
        expect(writes).toEqual([])

        plugin.stop()
        expect(writes).toEqual([[File, { volume: 10 }]])
    })

    test('gives the plugin a settings page, unless it has its own', () => {
        const plain = createPlugin('plugin.a')
        decorate(plain, { settings: schema })
        expect(plain.SettingsComponent).toBe(PluginSettingsPage)

        const Own = () => null
        const withPage = createPlugin('plugin.b')
        withPage.SettingsComponent = Own
        decorate(withPage, { settings: schema })
        expect(withPage.SettingsComponent).toBe(Own)

        const without = createPlugin('plugin.c')
        decorate(without, {})
        expect(without.SettingsComponent).toBeUndefined()
    })

    test('a plugin without settings gets an empty store', () => {
        const plugin = createPlugin('plugin.a')
        decorate(plugin, {})

        expect(plugin.api.settings.getAll()).toEqual({})
        expect(() => plugin.api.settings.get('volume')).toThrow(
            'No setting has the key "volume"',
        )
        expect(files.size).toBe(0)
    })

    test('settings that are not valid are reported, and the plugin still starts', () => {
        const plugin = createPlugin('plugin.a')
        decorate(plugin, {
            settings: {
                page: {
                    kind: 'page',
                    title: 'Page',
                    items: { volume: schema.volume },
                },
                volume: schema.volume,
            },
        })

        expect(plugin.errors).toHaveLength(1)
        expect(String(plugin.errors[0])).toContain('volume')
        expect(plugin.api.settings.getAll()).toEqual({})
        expect(plugin.SettingsComponent).toBeUndefined()
    })

    test('keep the files that the user chose with the data of the plugin', async () => {
        const plugin = createPlugin('plugin.a')
        decorate(plugin, {
            settings: defineSettings({
                picture: field.file({ label: 'Picture' }),
            }),
        })
        const { settings } = plugin.api
        await settings.whenLoaded()

        const Own = `${Storage}/plugin.a/files`
        expect(settings.fileDirectory).toBe(Own)

        // A copy in the plugin's folder goes when the setting lets it go
        const Id = '1b4e28ba-2fa1-11d2-883f-0016d3cca427'
        settings.set('picture', {
            uri: `file://${Own}/${Id}/a.png`,
            name: 'a.png',
            type: 'image/png',
            size: 1,
        })
        settings.set('picture', null)
        await vi.waitFor(() => expect(removed).toStrictEqual([`${Own}/${Id}`]))
    })

    test('go back to their defaults when the data of the plugin is deleted', async () => {
        files.set(File, { volume: 80 })
        const plugin = createPlugin('plugin.a')
        decorate(plugin, { settings: schema })
        await plugin.api.settings.whenLoaded()

        Settings.resetSettingsForPlugin(plugin as never)
        expect(plugin.api.settings.get('volume')).toBe(50)

        // A plugin without settings, or one that never started, is left alone
        const other = createPlugin('plugin.b')
        expect(() =>
            Settings.resetSettingsForPlugin(other as never),
        ).not.toThrow()
        expect(() =>
            Settings.resetSettingsForPlugin({ api: undefined } as never),
        ).not.toThrow()
    })
})
