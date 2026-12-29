import { beforeEach, describe, expect, test, vi } from 'vitest'

// The tests have no `~` paths
vi.mock('~/console/text', () => import('../../console/text'))
vi.mock('~/inspector/fiber', () => import('../../inspector/fiber'))
vi.mock('~/module-browser/values', () => import('../../module-browser/values'))

/** The parts of the plugin system that run plugins from the computer, see `dev-plugins.ts` there. */
const system = vi.hoisted(() => {
    class DevPluginError extends Error {}
    const ended = new Set<(id: string, by: string) => void>()
    const end = (id: string, by: string) => {
        for (const listener of [...ended]) listener(id, by)
    }
    return {
        DevPluginError,
        ended,
        end,
        runDevPlugin: vi.fn(
            async (
                _manifest: Record<string, unknown>,
                _script: string,
            ): Promise<{ replaced: boolean; error?: unknown }> => ({
                replaced: false,
            }),
        ),
        endDevPlugin: vi.fn(async (id: string, by: string) => end(id, by)),
        endDevPlugins: vi.fn(async (_by: string) => {}),
    }
})

vi.mock('@duskcord/plugins/_', () => ({
    DevPluginError: system.DevPluginError,
    runDevPlugin: system.runDevPlugin,
    endDevPlugin: system.endDevPlugin,
    endDevPlugins: system.endDevPlugins,
    onDevPluginEnded(listener: (id: string, by: string) => void) {
        system.ended.add(listener)
        return () => void system.ended.delete(listener)
    },
}))

const { createLinkPlugins, getLinkPlugins, subscribeLinkPlugins } =
    await import('../plugins')

// Made from pieces, so no secret scanner takes it for a real one
const userToken = [`MTA${'x'.repeat(21)}`, 'GaBcDe', 'z'.repeat(38)].join('.')

const manifest = { id: 'dev.my-plugin', name: 'My Plugin' }

function setup() {
    const sent: unknown[] = []
    const send = vi.fn((message: unknown) => {
        sent.push(message)
        return true
    })
    const feature = createLinkPlugins(send as never)
    return {
        feature,
        sent,
        run(script = '({})', given: Record<string, unknown> = manifest) {
            feature.handle({ type: 'plugin', manifest: given, script })
        },
    }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

beforeEach(() => {
    vi.clearAllMocks()
    system.ended.clear()
})

describe('plugins from the computer', () => {
    test('run, and the computer hears that they started', async () => {
        const app = setup()
        app.run('({ default: {} })')
        await settle()

        expect(system.runDevPlugin).toHaveBeenCalledWith(
            manifest,
            '({ default: {} })',
        )
        expect(app.sent).toEqual([
            {
                type: 'plugin-state',
                id: 'dev.my-plugin',
                state: 'started',
                text: 'Started.',
            },
        ])
        expect([...getLinkPlugins()]).toEqual([['dev.my-plugin', 'My Plugin']])
        app.feature.stop()
    })

    test('say when they took the place of an installed plugin', async () => {
        system.runDevPlugin.mockResolvedValueOnce({ replaced: true })
        const app = setup()
        app.run()
        await settle()
        expect(app.sent).toEqual([
            {
                type: 'plugin-state',
                id: 'dev.my-plugin',
                state: 'started',
                text: expect.stringContaining(
                    'in the place of the installed plugin "dev.my-plugin"',
                ),
            },
        ])
        app.feature.stop()
    })

    test('say why they did not start, with the stack of the error', async () => {
        const error = new TypeError('settings is undefined')
        system.runDevPlugin.mockResolvedValueOnce({ replaced: false, error })
        const app = setup()
        app.run()
        await settle()

        const [state] = app.sent as { state: string; text: string }[]
        expect(state).toMatchObject({
            type: 'plugin-state',
            id: 'dev.my-plugin',
            state: 'failed',
        })
        expect(state!.text).toContain('TypeError: settings is undefined')
        expect(getLinkPlugins().size).toBe(0)
        app.feature.stop()
    })

    test('say why the phone can not run them', async () => {
        system.runDevPlugin.mockRejectedValueOnce(
            new system.DevPluginError(
                'It needs version >=2 of the plugin API, and Duskcord on the phone has 1.4.0.',
            ),
        )
        const app = setup()
        app.run()
        await settle()
        expect(app.sent).toEqual([
            {
                type: 'plugin-state',
                id: 'dev.my-plugin',
                state: 'failed',
                text: 'It needs version >=2 of the plugin API, and Duskcord on the phone has 1.4.0.',
            },
        ])
        app.feature.stop()
    })

    test('hide secrets in what goes to the computer', async () => {
        system.runDevPlugin.mockResolvedValueOnce({
            replaced: false,
            error: new Error(`login failed for ${userToken}`),
        })
        const app = setup()
        app.run()
        await settle()
        expect(JSON.stringify(app.sent)).not.toContain(userToken)
        expect(JSON.stringify(app.sent)).toContain('[token]')
        app.feature.stop()
    })

    test('name a plugin without a name by its ID, and one without an ID somehow', async () => {
        const app = setup()
        app.run('({})', { id: 'dev.nameless' })
        app.run('({})', { name: 7 })
        await settle()
        expect([...getLinkPlugins()]).toEqual([
            ['dev.nameless', 'dev.nameless'],
            ['?', '?'],
        ])
        app.feature.stop()
    })
})

describe('ending', () => {
    test('a plugin that the computer stops, which hears so', async () => {
        const app = setup()
        app.run()
        await settle()
        const count = app.sent.length
        app.feature.handle({ type: 'plugin-stop', id: 'dev.my-plugin' })
        await settle()

        expect(system.endDevPlugin).toHaveBeenCalledWith(
            'dev.my-plugin',
            'computer',
        )
        // Once, and not as if the phone had turned it off
        expect(app.sent.slice(count)).toEqual([
            {
                type: 'plugin-state',
                id: 'dev.my-plugin',
                state: 'stopped',
                text: 'Stopped.',
            },
        ])
        expect(getLinkPlugins().size).toBe(0)
        app.feature.stop()
    })

    test('a starting plugin that the computer stops, which hears of its start first', async () => {
        let finish!: (value: { replaced: boolean }) => void
        const started = new Promise<{ replaced: boolean }>(resolve => {
            finish = resolve
        })
        system.runDevPlugin.mockReturnValueOnce(started)
        // As on the phone, where the end waits for the task that runs for the plugin now
        system.endDevPlugin.mockImplementationOnce(async (id, by) => {
            await started
            system.end(id, by)
        })
        const app = setup()
        app.run()
        app.feature.handle({ type: 'plugin-stop', id: 'dev.my-plugin' })
        await settle()
        expect(app.sent).toEqual([])

        finish({ replaced: false })
        await settle()
        expect(app.sent).toEqual([
            {
                type: 'plugin-state',
                id: 'dev.my-plugin',
                state: 'started',
                text: 'Started.',
            },
            {
                type: 'plugin-state',
                id: 'dev.my-plugin',
                state: 'stopped',
                text: 'Stopped.',
            },
        ])
        expect(getLinkPlugins().size).toBe(0)
        app.feature.stop()
    })

    test('a plugin that the computer stops as the link ends, without a word', async () => {
        let finish!: () => void
        system.endDevPlugin.mockImplementationOnce(
            (id, by) =>
                new Promise<void>(resolve => {
                    finish = () => {
                        system.end(id, by)
                        resolve()
                    }
                }),
        )
        const app = setup()
        app.run()
        await settle()
        const count = app.sent.length

        app.feature.handle({ type: 'plugin-stop', id: 'dev.my-plugin' })
        app.feature.stop()
        finish()
        await settle()
        expect(app.sent).toHaveLength(count)
    })

    test('a plugin turned off on the phone, which the computer hears', async () => {
        const app = setup()
        app.run()
        await settle()
        system.end('dev.my-plugin', 'phone')

        expect(app.sent.at(-1)).toEqual({
            type: 'plugin-state',
            id: 'dev.my-plugin',
            state: 'stopped',
            text: 'It was turned off on the phone.',
        })
        expect(getLinkPlugins().size).toBe(0)
        app.feature.stop()
    })

    test('every plugin with the link, without a word to the computer', async () => {
        const app = setup()
        app.run()
        await settle()
        const count = app.sent.length

        app.feature.stop()
        expect(system.endDevPlugins).toHaveBeenCalledWith('link')
        expect(getLinkPlugins().size).toBe(0)

        // A later end isn't of this link anymore
        system.end('dev.my-plugin', 'phone')
        expect(app.sent).toHaveLength(count)
    })
})

test('forgets a plugin that started while the link ended', async () => {
    let finish!: (value: { replaced: boolean }) => void
    system.runDevPlugin.mockReturnValueOnce(
        new Promise(resolve => (finish = resolve)),
    )
    const app = setup()
    app.run()
    app.feature.stop()
    finish({ replaced: false })
    await settle()
    expect(getLinkPlugins().size).toBe(0)
    expect(app.sent).toEqual([])
})

test('says nothing about a plugin refused after the link ended', async () => {
    let refuse!: (error: unknown) => void
    system.runDevPlugin.mockReturnValueOnce(
        new Promise((_, reject) => (refuse = reject)),
    )
    const app = setup()
    app.run()
    app.feature.stop()
    refuse(new system.DevPluginError('No ID that a plugin can have'))
    await settle()
    expect(app.sent).toEqual([])
})

test('tells its subscribers which plugins run', async () => {
    const listener = vi.fn()
    const unsubscribe = subscribeLinkPlugins(listener)
    const app = setup()
    app.run()
    await settle()
    expect(listener).toHaveBeenCalledTimes(1)
    app.feature.stop()
    expect(listener).toHaveBeenCalledTimes(2)
    unsubscribe()
    app.run()
    await settle()
    expect(listener).toHaveBeenCalledTimes(2)
})
