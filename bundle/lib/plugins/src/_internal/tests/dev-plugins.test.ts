import { beforeEach, describe, expect, test, vi } from 'vitest'

// Only what talks to the phone and to Discord is fake: the registry, the flags and the lifecycles are the real ones

/** The native plugin system: what it was asked, and what it answers. */
const native = vi.hoisted(() => ({
    calls: [] as [string, unknown[]][],
    slots: { active: 'default', oneShot: undefined as string | undefined },
    constants: {
        storageRootPath: '/data/duskcord/plugins/storage',
        distRootPath: '/data/duskcord/plugins/dist',
        defaultsOnlySlot: 'defaults-only',
    },
}))

vi.mock('../native', () => ({
    callPluginSystemMethodSync(name: string, args: unknown[]) {
        native.calls.push([name, args])
        switch (name) {
            case 'duskcord.plugins.states.getSlots':
                return native.slots
            case 'duskcord.plugins.states.read':
                return {}
            case 'duskcord.plugins.getConstants':
                return native.constants
            case 'duskcord.plugins.states.update':
                return args[2]
        }
    },
    async callPluginSystemMethod(name: string, args: unknown[]) {
        native.calls.push([name, args])
        return name === 'duskcord.plugins.uninstall' ? { restored: null } : null
    },
}))

/** Methods that native calls in JS, by name. */
const jsMethods = vi.hoisted(
    () => new Map<string, (...args: never[]) => unknown>(),
)

vi.mock('@duskcord/modules/native', () => ({
    registerJSMethod(name: string, method: (...args: never[]) => unknown) {
        jsMethods.set(name, method)
    },
    callNativeMethod: async () => null,
    callNativeMethodSync: () => null,
}))

vi.mock('@duskcord/modules/native/fs', () => ({
    exists: async () => false,
    rm: async () => true,
}))

vi.mock('@duskcord/discord/common/utils', async () => {
    const { EventEmitter } = await import('node:events')
    class TypedEventEmitter {
        emitter = new EventEmitter()
        on(event: string, listener: (...args: unknown[]) => void) {
            this.emitter.on(event, listener)
        }
        off(event: string, listener: (...args: unknown[]) => void) {
            this.emitter.off(event, listener)
        }
        emit(event: string, ...args: unknown[]) {
            this.emitter.emit(event, ...args)
        }
    }
    return { TypedEventEmitter }
})

vi.mock('../../apis', () => ({ pUnscopedApi: {} }))

// Constants that the build sets
Object.assign(globalThis, {
    __BUILD_VERSION__: '1.17.0',
    nativeLoggingHook: () => {},
})

/** What the plugins of the tests did, in order. */
const runs: string[] = []
Object.assign(globalThis, { __devRuns: runs })

/** A script as the computer builds it, whose lifecycles write to {@link runs}. */
const scriptOf = (name: string, start = '') =>
    `({ default: {
        start() { globalThis.__devRuns.push('start ${name}'); ${start} },
        stop() { globalThis.__devRuns.push('stop ${name}') },
    } })`

const manifestOf = (
    id = 'dev.my-plugin',
    extra: Record<string, unknown> = {},
) => ({
    format: 1,
    id,
    name: 'My Plugin',
    description: 'Made on the computer',
    author: 'Someone',
    version: '1.0.0',
    dependencies: {
        'duskcord.api': { version: '>=1.4' },
        discord: { version: '*' },
    },
    ...extra,
})

/**
 * The plugin system, loaded again for each test, with the plugins of native that stand for the plugin API and for
 * Discord, as native lists them.
 */
async function load() {
    vi.resetModules()
    const system = await import('..')
    for (const [id, nums] of [
        ['duskcord.api', [1, 4, 0]],
        ['discord', [360, 9]],
    ] as const)
        system.registerExternalPlugin({
            manifest: {
                format: 1,
                id,
                name: id,
                description: '',
                author: '',
                contributors: [],
                dependencies: {},
                version: { nums: [...nums] },
            },
            internal: true,
            essential: true,
            enabledByDefault: false,
            api: true,
            hasStub: false,
        } as never)
    return system
}

type System = Awaited<ReturnType<typeof load>>

/** Calls of native that would write the slot store, or install and remove plugins, for this ID. */
const writesFor = (id: string) =>
    native.calls.filter(
        ([name, args]) =>
            [
                'duskcord.plugins.states.update',
                'duskcord.plugins.setEnabled',
                'duskcord.plugins.uninstall',
            ].includes(name) && args.includes(id),
    )

/** The result that native sends when it installed a plugin with this ID. */
async function sendInstall(id = 'dev.my-plugin') {
    const installResult = jsMethods.get(
        'duskcord.plugins.events.pluginInstallResult',
    ) as (result: unknown) => Promise<void>
    await installResult({
        error: false,
        plugin: {
            manifest: {
                ...manifestOf(id),
                contributors: [],
                version: { nums: [2, 0, 0] },
            },
            script: scriptOf('installed'),
            internal: false,
            essential: false,
            enabledByDefault: false,
            api: false,
            hasStub: false,
        },
    })
}

/** An installed plugin that needs the one with this ID, and runs. */
async function dependent(
    system: System,
    needs = 'dev.my-plugin',
    name = 'uses',
) {
    system.registerPlugin(
        {
            ...manifestOf(`dev.${name}`, {
                dependencies: {
                    'duskcord.api': { version: '>=1.4' },
                    discord: { version: '*' },
                    [needs]: { version: '*' },
                },
            }),
            version: { nums: [1, 0, 0] },
        } as never,
        () => ({
            start() {
                runs.push(`start ${name}`)
            },
            stop() {
                runs.push(`stop ${name}`)
            },
        }),
        system.PluginFlags.Enabled,
    )
    const plugin = system.pList.get(`dev.${name}`)!
    await system.runPluginLate(plugin)
    return plugin
}

/** An installed plugin, as native gives it, that runs. */
async function installed(system: System, id = 'dev.my-plugin') {
    system.registerPlugin(
        { ...manifestOf(id), version: { nums: [2, 0, 0] } } as never,
        () => ({
            start() {
                runs.push('start installed')
            },
            stop() {
                runs.push('stop installed')
            },
        }),
        system.PluginFlags.Enabled,
    )
    const plugin = system.pList.get(id)!
    await system.runPluginLate(plugin)
    return plugin
}

beforeEach(() => {
    runs.length = 0
    native.calls.length = 0
    native.slots.oneShot = undefined
})

describe('a plugin that the phone has not got', () => {
    test('runs from memory, and native never writes it down', async () => {
        const system = await load()
        const result = await system.runDevPlugin(manifestOf(), scriptOf('one'))

        expect(result).toEqual({ replaced: false })
        expect(runs).toEqual(['start one'])
        const plugin = system.pList.get('dev.my-plugin')!
        expect(plugin.manifest).toMatchObject({
            id: 'dev.my-plugin',
            name: 'My Plugin',
            version: { nums: [1, 0, 0] },
        })
        expect(system.isDevPlugin(plugin)).toBe(true)
        expect(system.getDevPluginIds()).toEqual(['dev.my-plugin'])
        expect(system.isPluginEnabledInActiveSlot(plugin)).toBe(true)
        expect(system.isPluginStarted(plugin)).toBe(true)
        expect(writesFor('dev.my-plugin')).toEqual([])
    })

    test('runs again with new code', async () => {
        const system = await load()
        await system.runDevPlugin(manifestOf(), scriptOf('one'))
        const plugin = system.pList.get('dev.my-plugin')!

        await system.runDevPlugin(manifestOf(), scriptOf('two'))
        expect(runs).toEqual(['start one', 'stop one', 'start two'])
        expect(system.pList.get('dev.my-plugin')).toBe(plugin)
    })

    test('takes runs that come together one after another, ending with the last code', async () => {
        const system = await load()
        await Promise.all([
            system.runDevPlugin(manifestOf(), scriptOf('one')),
            system.runDevPlugin(manifestOf(), scriptOf('two')),
            system.runDevPlugin(manifestOf(), scriptOf('three')),
        ])
        expect(runs).toEqual([
            'start one',
            'stop one',
            'start two',
            'stop two',
            'start three',
        ])
    })

    test('says why it failed, stays for the next code, and runs once that is fixed', async () => {
        const system = await load()
        const result = await system.runDevPlugin(
            manifestOf(),
            scriptOf('broken', "throw new TypeError('settings is undefined')"),
        )

        expect(result.error).toBeInstanceOf(TypeError)
        expect((result.error as Error).message).toBe('settings is undefined')
        const plugin = system.pList.get('dev.my-plugin')!
        expect(system.isPluginFailed(plugin)).toBe(true)
        expect(system.isPluginStopped(plugin)).toBe(true)
        // Still on, waiting for code that works
        expect(system.isPluginEnabledInActiveSlot(plugin)).toBe(true)
        expect(writesFor('dev.my-plugin')).toEqual([])

        expect(
            await system.runDevPlugin(manifestOf(), scriptOf('fixed')),
        ).toEqual({
            replaced: false,
        })
        expect(system.isPluginFailed(plugin)).toBe(false)
        expect(runs.at(-1)).toBe('start fixed')
    })

    test('says so for a script that gives no plugin', async () => {
        const system = await load()
        const result = await system.runDevPlugin(manifestOf(), '42')
        expect(String(result.error)).toContain('must be an object')
    })

    test('ends, leaving nothing of it in the registry', async () => {
        const system = await load()
        const ended = vi.fn()
        system.onDevPluginEnded(ended)
        await system.runDevPlugin(manifestOf(), scriptOf('one'))

        await system.endDevPlugin('dev.my-plugin', 'computer')
        expect(runs).toEqual(['start one', 'stop one'])
        expect(system.pList.has('dev.my-plugin')).toBe(false)
        expect(system.getDevPluginIds()).toEqual([])
        expect(ended).toHaveBeenCalledWith('dev.my-plugin', 'computer')
        expect(writesFor('dev.my-plugin')).toEqual([])

        // Ending again changes nothing
        await system.endDevPlugin('dev.my-plugin', 'computer')
        expect(ended).toHaveBeenCalledOnce()
    })

    test('ends when it is turned off on the phone', async () => {
        const system = await load()
        const ended = vi.fn()
        system.onDevPluginEnded(ended)
        await system.runDevPlugin(manifestOf(), scriptOf('one'))

        await system.pList.get('dev.my-plugin')!.disable()
        expect(system.pList.has('dev.my-plugin')).toBe(false)
        expect(ended).toHaveBeenCalledWith('dev.my-plugin', 'phone')
        expect(writesFor('dev.my-plugin')).toEqual([])
    })

    test('ends when it is uninstalled on the phone', async () => {
        const system = await load()
        await system.runDevPlugin(manifestOf(), scriptOf('one'))
        await system.uninstallExternalPlugin(system.pList.get('dev.my-plugin')!)
        expect(system.pList.has('dev.my-plugin')).toBe(false)
        expect(writesFor('dev.my-plugin')).toEqual([])
    })

    test('that turns itself off while it starts ends after its start', async () => {
        const system = await load()
        const ended = vi.fn()
        system.onDevPluginEnded(ended)
        await system.runDevPlugin(
            manifestOf(),
            scriptOf('one', 'void this.disable()'),
        )
        await vi.waitFor(() => expect(ended).toHaveBeenCalled())
        expect(system.pList.has('dev.my-plugin')).toBe(false)
    })

    test('that waits for its own turning off while it starts ends after its start', async () => {
        const system = await load()
        const ended = vi.fn()
        system.onDevPluginEnded(ended)
        const result = await system.runDevPlugin(
            manifestOf(),
            `({ default: { async start() {
                globalThis.__devRuns.push('start')
                await this.disable()
                globalThis.__devRuns.push('turned off')
            } } })`,
        )
        expect(result).toEqual({ replaced: false })
        await vi.waitFor(() => expect(ended).toHaveBeenCalled())
        expect(runs).toEqual(['start', 'turned off'])
        expect(system.pList.has('dev.my-plugin')).toBe(false)
    })

    test('runs nothing of the last code when the new code throws as it loads', async () => {
        const system = await load()
        await system.runDevPlugin(manifestOf(), scriptOf('one'))
        const result = await system.runDevPlugin(
            manifestOf(),
            "(() => { throw new Error('broken as it loads') })()",
        )
        expect(String(result.error)).toContain('broken as it loads')
        expect(runs).toEqual(['start one', 'stop one'])
    })

    test('stops at an error that it reports as critical, and native writes nothing', async () => {
        const system = await load()
        await system.runDevPlugin(manifestOf(), scriptOf('one'))
        const plugin = system.pList.get('dev.my-plugin')!

        await system
            .getInternalPluginMeta(plugin)
            .handleError(new Error('broken later'))
        expect(system.isPluginFailed(plugin)).toBe(true)
        expect(system.isPluginStopped(plugin)).toBe(true)
        expect(system.pList.has('dev.my-plugin')).toBe(true)
        expect(writesFor('dev.my-plugin')).toEqual([])
    })

    test('makes way for a plugin with its ID that is installed on the phone', async () => {
        const system = await load()
        system.registerExternalPlugins()
        const ended = vi.fn()
        system.onDevPluginEnded(ended)
        const installs = vi.fn()
        system.pEmitter.on('install', installs)
        await system.runDevPlugin(manifestOf(), scriptOf('one'))
        const dev = system.pList.get('dev.my-plugin')!

        await sendInstall()

        await vi.waitFor(() => expect(installs).toHaveBeenCalled())
        expect(installs).toHaveBeenCalledWith(
            expect.objectContaining({ error: false }),
        )
        expect(ended).toHaveBeenCalledWith('dev.my-plugin', 'phone')
        expect(runs).toEqual(['start one', 'stop one'])
        const plugin = system.pList.get('dev.my-plugin')!
        expect(plugin).not.toBe(dev)
        expect(plugin.manifest.version).toEqual({ nums: [2, 0, 0] })
        expect(system.isDevPlugin(plugin)).toBe(false)
        expect(system.getDevPluginIds()).toEqual([])
    })

    test('makes way for an installed plugin that comes while it starts, after its start', async () => {
        const system = await load()
        system.registerExternalPlugins()
        const installs = vi.fn()
        system.pEmitter.on('install', installs)
        let endStart!: () => void
        Object.assign(globalThis, {
            __devGate: new Promise<void>(resolve => {
                endStart = resolve
            }),
        })
        const running = system.runDevPlugin(
            manifestOf(),
            `({ default: {
                async start() { globalThis.__devRuns.push('start one'); await globalThis.__devGate },
                stop() { globalThis.__devRuns.push('stop one') },
            } })`,
        )
        await vi.waitFor(() => expect(runs).toEqual(['start one']))

        // Counts the calls, and breaks a loop of them
        const dev = system.getInternalPluginMeta(
            system.pList.get('dev.my-plugin')!,
        ).dev!
        const end = dev.end
        let ends = 0
        dev.end = waitForTask => {
            if (++ends > 5) throw new Error('ended again and again')
            return end(waitForTask)
        }

        await sendInstall()
        await new Promise(resolve => setTimeout(resolve, 20))
        expect(ends).toBe(1)
        expect(installs).not.toHaveBeenCalled()
        expect(system.isDevPlugin(system.pList.get('dev.my-plugin')!)).toBe(
            true,
        )

        endStart()
        expect(await running).toEqual({ replaced: false })
        await vi.waitFor(() => expect(installs).toHaveBeenCalled())
        expect(installs).toHaveBeenCalledWith(
            expect.objectContaining({ error: false }),
        )
        expect(ends).toBe(1)
        expect(runs).toEqual(['start one', 'stop one'])
        const plugin = system.pList.get('dev.my-plugin')!
        expect(system.isDevPlugin(plugin)).toBe(false)
        expect(plugin.manifest.version).toEqual({ nums: [2, 0, 0] })
        expect(writesFor('dev.my-plugin')).toEqual([])
    })

    test.each([
        ['asks for a reload', 'this.requireReload()'],
        ['throws', "throw new Error('broken stop')"],
    ])('whose stop %s ends, and native writes nothing', async (_, stop) => {
        const system = await load()
        const ended = vi.fn()
        system.onDevPluginEnded(ended)
        await system.runDevPlugin(
            manifestOf(),
            `({ default: {
                start() {},
                stop() { globalThis.__devRuns.push('stop'); ${stop} },
            } })`,
        )

        await system.endDevPlugin('dev.my-plugin', 'computer')
        expect(runs).toEqual(['stop'])
        expect(ended).toHaveBeenCalledWith('dev.my-plugin', 'computer')
        expect(system.pList.has('dev.my-plugin')).toBe(false)
        expect(writesFor('dev.my-plugin')).toEqual([])
    })

    test('whose start never ends is stopped, and its next code waits for a reload', async () => {
        const system = await load()
        vi.useFakeTimers()
        try {
            const ended = vi.fn()
            system.onDevPluginEnded(ended)
            const hanging = `({ default: {
                start() { globalThis.__devRuns.push('start'); return new Promise(() => {}) },
                stop() { globalThis.__devRuns.push('stop') },
            } })`
            const running = system.runDevPlugin(manifestOf(), hanging)

            await vi.advanceTimersByTimeAsync(system.MaxDevStartTime - 1)
            expect(runs).toEqual(['start'])
            await vi.advanceTimersByTimeAsync(1)
            // The stop waits for the start a while, as for any plugin
            await vi.advanceTimersByTimeAsync(system.MaxStopWaitTime)

            const result = await running
            expect(String(result.error)).toContain(
                "didn't end in 15 seconds, so it was stopped. Restart Discord",
            )
            // Stopped once, by itself
            expect(runs).toEqual(['start', 'stop'])
            const plugin = system.pList.get('dev.my-plugin')!
            expect(system.isPluginStopped(plugin)).toBe(true)

            // The queue goes on
            const next = await system.runDevPlugin(
                manifestOf(),
                scriptOf('fixed'),
            )
            expect(String(next.error)).toContain('requires a reload')
            expect(runs).toEqual(['start', 'stop'])
            await system.endDevPlugins()
            expect(ended).toHaveBeenCalledWith('dev.my-plugin', 'link')
            expect(system.pList.has('dev.my-plugin')).toBe(false)
            expect(writesFor('dev.my-plugin')).toEqual([])
        } finally {
            vi.useRealTimers()
        }
    })

    test('whose start ends in time keeps running', async () => {
        const system = await load()
        vi.useFakeTimers()
        try {
            const running = system.runDevPlugin(
                manifestOf(),
                `({ default: {
                    async start() {
                        await new Promise(resolve => setTimeout(resolve, ${14_000}))
                        globalThis.__devRuns.push('start')
                    },
                    stop() { globalThis.__devRuns.push('stop') },
                } })`,
            )
            await vi.advanceTimersByTimeAsync(14_000)
            expect(await running).toEqual({ replaced: false })
            // No wait for its start is left
            expect(vi.getTimerCount()).toBe(0)
            await vi.advanceTimersByTimeAsync(60_000)
            expect(runs).toEqual(['start'])
            expect(
                system.isPluginStarted(system.pList.get('dev.my-plugin')!),
            ).toBe(true)
        } finally {
            vi.useRealTimers()
        }
    })

    test('that starts as the link ends ends after its start', async () => {
        const system = await load()
        const running = system.runDevPlugin(manifestOf(), scriptOf('one'))
        await system.endDevPlugins()
        expect(await running).toEqual({ replaced: false })
        expect(runs).toEqual(['start one', 'stop one'])
        expect(system.pList.has('dev.my-plugin')).toBe(false)
    })

    test('ends with the others when the link ends', async () => {
        const system = await load()
        await system.runDevPlugin(manifestOf('dev.one'), scriptOf('one'))
        await system.runDevPlugin(manifestOf('dev.two'), scriptOf('two'))
        await system.endDevPlugins()
        expect(system.pList.has('dev.one')).toBe(false)
        expect(system.pList.has('dev.two')).toBe(false)
        expect(runs).toEqual(['start one', 'start two', 'stop one', 'stop two'])
    })
})

describe('a plugin that takes the place of an installed one', () => {
    test('runs in its place, and gives it back as it was', async () => {
        const system = await load()
        const plugin = await installed(system)
        const manifest = plugin.manifest

        const result = await system.runDevPlugin(manifestOf(), scriptOf('dev'))
        expect(result).toEqual({ replaced: true })
        expect(runs).toEqual(['start installed', 'stop installed', 'start dev'])
        expect(system.pList.get('dev.my-plugin')).toBe(plugin)
        expect(plugin.manifest.version.nums).toEqual([1, 0, 0])

        await system.endDevPlugin('dev.my-plugin', 'computer')
        expect(runs.slice(3)).toEqual(['stop dev', 'start installed'])
        expect(plugin.manifest).toBe(manifest)
        expect(system.isDevPlugin(plugin)).toBe(false)
        expect(system.pList.get('dev.my-plugin')).toBe(plugin)
    })

    test('gives it back stopped when the phone ended it, which turns it off as asked', async () => {
        const system = await load()
        const plugin = await installed(system)
        await system.runDevPlugin(manifestOf(), scriptOf('dev'))

        await plugin.disable()
        expect(runs.slice(3)).toEqual(['stop dev'])
        expect(system.isPluginStopped(plugin)).toBe(true)
        // The installed plugin is turned off as the phone asked, so native writes that
        expect(writesFor('dev.my-plugin').map(([name]) => name)).toEqual([
            'duskcord.plugins.setEnabled',
        ])
        expect(
            system.pList.get('dev.my-plugin')!.manifest.version.nums,
        ).toEqual([2, 0, 0])
    })

    test('keeps code of the installed plugin out of the next code', async () => {
        const system = await load()
        await installed(system)
        await system.runDevPlugin(manifestOf(), scriptOf('one'))
        await system.runDevPlugin(manifestOf(), scriptOf('two'))
        expect(runs).toEqual([
            'start installed',
            'stop installed',
            'start one',
            'stop one',
            'start two',
        ])
    })

    test('gives back a plugin that had failed, which stays failed until a reload', async () => {
        const system = await load()
        const plugin = await installed(system)
        await system.stopPlugin(plugin)
        const meta = system.getInternalPluginMeta(plugin)
        system.adoptSlotFlags(
            system.BootSlot,
            plugin.manifest.id,
            meta.flags | system.PluginFlags.Failed,
        )

        expect(
            await system.runDevPlugin(manifestOf(), scriptOf('dev')),
        ).toEqual({
            replaced: true,
        })
        expect(system.isPluginFailed(plugin)).toBe(false)

        await system.endDevPlugin('dev.my-plugin', 'computer')
        expect(system.isPluginFailed(plugin)).toBe(true)
        expect(system.isPluginStopped(plugin)).toBe(true)
    })

    test('says why it can not start in the place of a plugin that waits for a reload', async () => {
        const system = await load()
        const plugin = await installed(system)
        plugin.errors.push(new Error('an old error of the installed plugin'))
        const meta = system.getInternalPluginMeta(plugin)
        system.adoptSlotFlags(
            system.BootSlot,
            plugin.manifest.id,
            meta.flags | system.PluginFlags.PendingReload,
        )

        const result = await system.runDevPlugin(manifestOf(), scriptOf('dev'))
        expect(String(result.error)).toContain('requires a reload')
    })

    test('refuses the place of a plugin that is turned off', async () => {
        const system = await load()
        const plugin = await installed(system)
        await plugin.disable()
        await expect(
            system.runDevPlugin(manifestOf(), scriptOf('dev')),
        ).rejects.toThrow('turned off')
        expect(system.isDevPlugin(plugin)).toBe(false)
    })

    test('refuses the place of a plugin of Duskcord itself', async () => {
        const system = await load()
        system.registerInternalPlugin(
            {
                id: 'duskcord.part',
                name: 'Part',
                description: '',
                author: '',
            } as never,
            {},
            system.PluginFlags.Enabled,
        )
        await expect(
            system.runDevPlugin(manifestOf('duskcord.part'), scriptOf('dev')),
        ).rejects.toThrow('of Duskcord itself')
    })
})

describe('plugins that need it', () => {
    test('start again after each run, and after its end', async () => {
        const system = await load()
        await installed(system)
        const uses = await dependent(system)
        runs.length = 0

        await system.runDevPlugin(manifestOf(), scriptOf('one'))
        expect(runs).toEqual([
            'stop uses',
            'stop installed',
            'start one',
            'start uses',
        ])

        await system.runDevPlugin(manifestOf(), scriptOf('two'))
        expect(runs.slice(4)).toEqual([
            'stop uses',
            'stop one',
            'start two',
            'start uses',
        ])

        await system.endDevPlugin('dev.my-plugin', 'computer')
        expect(runs.slice(8)).toEqual([
            'stop uses',
            'stop two',
            'start installed',
            'start uses',
        ])
        expect(system.isPluginStarted(uses)).toBe(true)
    })

    test('start again with the plugins that need them in turn', async () => {
        const system = await load()
        await installed(system)
        await dependent(system)
        const last = await dependent(system, 'dev.uses', 'last')
        runs.length = 0

        await system.runDevPlugin(manifestOf(), scriptOf('one'))
        expect(runs).toEqual([
            'stop last',
            'stop uses',
            'stop installed',
            'start one',
            'start uses',
            'start last',
        ])
        expect(system.isPluginStarted(last)).toBe(true)
    })

    test('wait while its code fails, and start again once the code works', async () => {
        const system = await load()
        await installed(system)
        const uses = await dependent(system)
        runs.length = 0

        const broken = await system.runDevPlugin(
            manifestOf(),
            scriptOf('broken', "throw new Error('broken')"),
        )
        expect(broken.error).toBeDefined()
        expect(runs).not.toContain('start uses')
        expect(system.isPluginStopped(uses)).toBe(true)

        runs.length = 0
        await system.runDevPlugin(manifestOf(), scriptOf('fixed'))
        expect(runs).toEqual(['start fixed', 'start uses'])
        expect(system.isPluginStarted(uses)).toBe(true)
    })

    test('stay stopped when the phone turned it off', async () => {
        const system = await load()
        const plugin = await installed(system)
        const uses = await dependent(system)
        await system.runDevPlugin(manifestOf(), scriptOf('dev'))
        runs.length = 0

        await plugin.disable()
        expect(runs).toEqual(['stop uses', 'stop dev'])
        expect(system.isPluginStopped(plugin)).toBe(true)
        expect(system.isPluginStopped(uses)).toBe(true)
    })

    test('that were uninstalled meanwhile stay gone', async () => {
        const system = await load()
        await installed(system)
        const uses = await dependent(system)
        await system.runDevPlugin(
            manifestOf(),
            scriptOf('broken', "throw new Error('broken')"),
        )
        await system.uninstallExternalPlugin(uses)
        runs.length = 0

        await system.runDevPlugin(manifestOf(), scriptOf('fixed'))
        expect(runs).toEqual(['start fixed'])
        expect(system.pList.has('dev.uses')).toBe(false)
    })

    test('that were turned off meanwhile stay stopped', async () => {
        const system = await load()
        await installed(system)
        const uses = await dependent(system)
        await system.runDevPlugin(
            manifestOf(),
            scriptOf('broken', "throw new Error('broken')"),
        )
        await uses.disable()
        runs.length = 0

        await system.runDevPlugin(manifestOf(), scriptOf('fixed'))
        await system.endDevPlugin('dev.my-plugin', 'computer')
        expect(runs).toEqual(['start fixed', 'stop fixed', 'start installed'])
        expect(system.isPluginStopped(uses)).toBe(true)
    })
})

describe('a plugin whose start does not end', () => {
    test('is stopped once, when a stop waits for it no longer', async () => {
        const system = await load()
        vi.useFakeTimers()
        try {
            system.registerPlugin(
                {
                    ...manifestOf('dev.slow'),
                    version: { nums: [1, 0, 0] },
                } as never,
                () => ({
                    start() {
                        runs.push('start slow')
                        return new Promise(() => {})
                    },
                    stop() {
                        runs.push('stop slow')
                    },
                }),
                system.PluginFlags.Enabled,
            )
            const plugin = system.pList.get('dev.slow')!
            void system.runPluginLate(plugin)
            await vi.advanceTimersByTimeAsync(0)
            expect(runs).toEqual(['start slow'])

            const stopped = system.stopPlugin(plugin)
            await vi.advanceTimersByTimeAsync(system.MaxStopWaitTime)
            await stopped
            expect(runs).toEqual(['start slow', 'stop slow'])
            expect(system.isPluginStopped(plugin)).toBe(true)
            expect(system.isPluginPendingReload(plugin)).toBe(true)
        } finally {
            vi.useRealTimers()
        }
    })
})

describe('what the phone refuses', () => {
    test.each([
        ['another format', { format: 2 }, '"format" must be 1'],
        ['an ID with a leading dot', { id: '.dev' }, 'no ID'],
        ['an ID with two dots', { id: 'dev..plugin' }, 'no ID'],
        ['an ID of other letters', { id: 'dev plugin' }, 'no ID'],
        ['a reserved ID', { id: 'discord' }, 'no ID'],
        ['no name', { name: ' ' }, '"name" is missing'],
        ['a broken version', { version: 'one' }, '"version"'],
        ['a description that is no text', { description: 1 }, '"description"'],
        [
            'contributors that are no list',
            { contributors: 'me' },
            '"contributors"',
        ],
        ['an icon that is no text', { icon: {} }, '"icon"'],
        ['no dependencies', { dependencies: [] }, '"dependencies" is missing'],
        ['no API', { dependencies: { discord: {} } }, '"duskcord.api"'],
        [
            'a broken range',
            {
                dependencies: {
                    'duskcord.api': { version: 'newest' },
                    discord: {},
                },
            },
            'Dependency "duskcord.api"',
        ],
    ])('a manifest with %s', async (_, extra, text) => {
        const system = await load()
        await expect(
            system.runDevPlugin(
                manifestOf('dev.my-plugin', extra),
                scriptOf('x'),
            ),
        ).rejects.toThrow(text)
        expect(system.pList.has('dev.my-plugin')).toBe(false)
    })

    test('a plugin for a newer plugin API', async () => {
        const system = await load()
        await expect(
            system.runDevPlugin(
                manifestOf('dev.my-plugin', {
                    dependencies: {
                        'duskcord.api': { version: '>=2' },
                        discord: {},
                    },
                }),
                scriptOf('x'),
            ),
        ).rejects.toThrow('Duskcord on the phone has 1.4.0')
    })

    test('a plugin for another Discord', async () => {
        const system = await load()
        await expect(
            system.runDevPlugin(
                manifestOf('dev.my-plugin', {
                    dependencies: {
                        'duskcord.api': {},
                        discord: { version: '<300' },
                    },
                }),
                scriptOf('x'),
            ),
        ).rejects.toThrow('the phone has 360.9')
    })

    test('a plugin that needs one that the phone lacks, unless it is optional', async () => {
        const system = await load()
        await expect(
            system.runDevPlugin(
                manifestOf('dev.my-plugin', {
                    dependencies: {
                        'duskcord.api': {},
                        discord: {},
                        'dev.other': {},
                    },
                }),
                scriptOf('x'),
            ),
        ).rejects.toThrow('needs the plugin "dev.other"')

        expect(
            await system.runDevPlugin(
                manifestOf('dev.my-plugin', {
                    dependencies: {
                        'duskcord.api': {},
                        discord: {},
                        'dev.other': { optional: true },
                    },
                }),
                scriptOf('x'),
            ),
        ).toEqual({ replaced: false })
    })

    test('a plugin that needs one that is turned off on the phone', async () => {
        const system = await load()
        const other = await installed(system, 'dev.other')
        await other.disable()
        await expect(
            system.runDevPlugin(
                manifestOf('dev.my-plugin', {
                    dependencies: {
                        'duskcord.api': {},
                        discord: {},
                        'dev.other': {},
                    },
                }),
                scriptOf('x'),
            ),
        ).rejects.toThrow('needs the plugin "dev.other"')
    })

    test('a plugin that needs another version of one on the phone', async () => {
        const system = await load()
        await installed(system, 'dev.other')
        await expect(
            system.runDevPlugin(
                manifestOf('dev.my-plugin', {
                    dependencies: {
                        'duskcord.api': {},
                        discord: {},
                        'dev.other': { version: '>=3' },
                    },
                }),
                scriptOf('x'),
            ),
        ).rejects.toThrow('version >=3 of the plugin "dev.other"')
    })

    test('any plugin while the app runs with the default plugins only', async () => {
        native.slots.oneShot = 'defaults-only'
        const system = await load()
        await expect(
            system.runDevPlugin(manifestOf(), scriptOf('x')),
        ).rejects.toThrow('default plugins of Duskcord only')
    })
})
