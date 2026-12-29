import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createPluginWatcher, DebounceMs } from './watch'
import type { ComputerMessage } from './protocol'
import type { BuiltDevPlugin, WatchEvent } from './watch'

const manifestOf = (id: string, name = 'My Plugin') => ({
    format: 1,
    id,
    name,
    version: '1.0.0',
    dependencies: { 'duskcord.api': { version: '>=1.4' }, discord: {} },
})

function setup() {
    const sent: ComputerMessage[] = []
    const events: WatchEvent[] = []
    const watchers = new Map<
        string,
        { onChange(file: string | null): void; close: ReturnType<typeof vi.fn> }
    >()
    /** What the next build of each folder gives, by its last part. */
    const builds = new Map<string, () => Promise<BuiltDevPlugin>>()
    let script = 0

    const build = vi.fn((dir: string) => {
        const name = dir.split(/[\\/]/).at(-1)!
        const next = builds.get(name)
        if (next) return next()
        return Promise.resolve({
            manifest: manifestOf(`dev.${name}`),
            script: `({ default: { start() {} } }) // ${++script}`,
        })
    })
    const send = vi.fn((message: ComputerMessage) => {
        sent.push(message)
        return true
    })
    const watcher = createPluginWatcher({
        send,
        report: event => events.push(event),
        build,
        watch: (dir, onChange) => {
            const entry = { onChange, close: vi.fn() }
            watchers.set(dir, entry)
            return entry
        },
    })
    return { watcher, sent, events, watchers, builds, build, send }
}

/** Lets builds that resolved at once finish. */
const settle = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
    vi.useFakeTimers()
})

afterEach(() => {
    vi.useRealTimers()
})

describe('watching a folder', () => {
    test('builds the plugin and sends it to a linked phone', async () => {
        const app = setup()
        app.watcher.linked()
        app.watcher.add('plugins/my-plugin')
        await settle()

        const dir = resolve('plugins/my-plugin')
        expect(app.build).toHaveBeenCalledWith(dir)
        expect(app.sent).toEqual([
            {
                type: 'plugin',
                manifest: manifestOf('dev.my-plugin'),
                script: '({ default: { start() {} } }) // 1',
            },
        ])
        expect(app.events).toEqual([
            { type: 'building', dir },
            {
                type: 'sent',
                id: 'dev.my-plugin',
                name: 'My Plugin',
                bytes: Buffer.byteLength('({ default: { start() {} } }) // 1'),
            },
        ])
        expect(app.watcher.list()).toEqual([{ dir, id: 'dev.my-plugin' }])
    })

    test('builds again after changes, once for changes close together', async () => {
        const app = setup()
        app.watcher.linked()
        app.watcher.add('plugins/my-plugin')
        await settle()

        const { onChange } = app.watchers.get(resolve('plugins/my-plugin'))!
        onChange('index.tsx')
        await vi.advanceTimersByTimeAsync(DebounceMs - 50)
        onChange('settings.tsx')
        await vi.advanceTimersByTimeAsync(DebounceMs - 50)
        expect(app.build).toHaveBeenCalledOnce()

        await vi.advanceTimersByTimeAsync(60)
        expect(app.build).toHaveBeenCalledTimes(2)
        expect(app.sent).toHaveLength(2)
    })

    test('leaves out changes of git, editors and packages', async () => {
        const app = setup()
        app.watcher.linked()
        app.watcher.add('plugins/my-plugin')
        await settle()

        const { onChange } = app.watchers.get(resolve('plugins/my-plugin'))!
        for (const file of [
            '.git/index',
            'node_modules/a/b.js',
            'index.tsx~',
            '.index.tsx.swp',
        ])
            onChange(file)
        await vi.advanceTimersByTimeAsync(DebounceMs * 2)
        expect(app.build).toHaveBeenCalledOnce()

        // A watcher that can't name the file still counts
        onChange(null)
        await vi.advanceTimersByTimeAsync(DebounceMs)
        expect(app.build).toHaveBeenCalledTimes(2)
    })

    test('builds again after a build when a change came during it', async () => {
        const app = setup()
        let finish!: () => void
        app.builds.set(
            'slow',
            () =>
                new Promise(done => {
                    finish = () =>
                        done({
                            manifest: manifestOf('dev.slow'),
                            script: 'one',
                        })
                }),
        )
        app.watcher.linked()
        app.watcher.add('plugins/slow')
        await settle()

        app.watchers.get(resolve('plugins/slow'))!.onChange('index.ts')
        await vi.advanceTimersByTimeAsync(DebounceMs)
        expect(app.build).toHaveBeenCalledOnce()

        app.builds.delete('slow')
        finish()
        await settle()
        expect(app.build).toHaveBeenCalledTimes(2)
    })

    test('a folder watched again builds at once', async () => {
        const app = setup()
        app.watcher.linked()
        app.watcher.add('plugins/my-plugin')
        await settle()
        app.watcher.add(resolve('plugins/my-plugin'))
        await settle()
        expect(app.build).toHaveBeenCalledTimes(2)
        expect(app.watchers.size).toBe(1)
    })

    test('says why a build failed, and keeps watching', async () => {
        const app = setup()
        app.builds.set('broken', () =>
            Promise.reject(new Error('"version" must look like "1.2.0"')),
        )
        app.watcher.linked()
        app.watcher.add('plugins/broken')
        await settle()

        expect(app.events.at(-1)).toEqual({
            type: 'build-failed',
            dir: resolve('plugins/broken'),
            text: '"version" must look like "1.2.0"',
        })
        expect(app.sent).toEqual([])
        expect(app.watcher.list()).toHaveLength(1)
    })

    test('says so when the folder can not be watched', () => {
        const app = setup()
        const watcher = createPluginWatcher({
            send: app.send,
            report: event => app.events.push(event),
            build: app.build,
            watch: () => {
                throw new Error('no such folder')
            },
        })
        watcher.add('plugins/missing')
        expect(app.events).toEqual([
            {
                type: 'build-failed',
                dir: resolve('plugins/missing'),
                text: "Couldn't watch the folder: no such folder",
            },
        ])
        expect(watcher.list()).toEqual([])
    })

    test('refuses two folders with one ID', async () => {
        const app = setup()
        app.builds.set('copy', () =>
            Promise.resolve({
                manifest: manifestOf('dev.my-plugin'),
                script: 'copy',
            }),
        )
        app.watcher.linked()
        app.watcher.add('plugins/my-plugin')
        await settle()
        app.watcher.add('plugins/copy')
        await settle()

        expect(app.events.at(-1)).toMatchObject({
            type: 'build-failed',
            text: expect.stringContaining('with the same ID "dev.my-plugin"'),
        })
        expect(app.sent).toHaveLength(1)
    })

    test('stops the plugin of the old ID when the ID changes', async () => {
        const app = setup()
        app.watcher.linked()
        app.watcher.add('plugins/my-plugin')
        await settle()

        app.builds.set('my-plugin', () =>
            Promise.resolve({
                manifest: manifestOf('dev.renamed'),
                script: 'new',
            }),
        )
        app.watchers
            .get(resolve('plugins/my-plugin'))!
            .onChange('manifest.json')
        await vi.advanceTimersByTimeAsync(DebounceMs)

        expect(app.sent.slice(1)).toEqual([
            { type: 'plugin-stop', id: 'dev.my-plugin' },
            {
                type: 'plugin',
                manifest: manifestOf('dev.renamed'),
                script: 'new',
            },
        ])
    })

    test('says so when it can not send', async () => {
        const app = setup()
        app.send.mockReturnValue(false)
        app.watcher.linked()
        app.watcher.add('plugins/my-plugin')
        await settle()
        expect(app.events.at(-1)).toMatchObject({
            type: 'build-failed',
            text: "Couldn't send it to the phone.",
        })
    })
})

describe('the link', () => {
    test('a plugin built without a phone goes once one links', async () => {
        const app = setup()
        app.watcher.add('plugins/my-plugin')
        await settle()
        expect(app.sent).toEqual([])
        expect(app.events.at(-1)).toEqual({
            type: 'waiting',
            id: 'dev.my-plugin',
            name: 'My Plugin',
        })

        app.watcher.linked()
        await settle()
        expect(app.sent.map(message => message.type)).toEqual(['plugin'])
    })

    test('every watched plugin goes again with the next link', async () => {
        const app = setup()
        app.watcher.linked()
        app.watcher.add('plugins/one')
        app.watcher.add('plugins/two')
        await settle()
        app.watcher.unlinked()
        app.watcher.linked()
        await settle()
        expect(
            app.sent.map(
                message =>
                    (message as { manifest: { id: string } }).manifest.id,
            ),
        ).toEqual(['dev.one', 'dev.two', 'dev.one', 'dev.two'])
    })
})

describe('what the phone says', () => {
    test('tells whether the plugin started', async () => {
        const app = setup()
        app.watcher.handle({
            type: 'plugin-state',
            id: 'a',
            state: 'started',
            text: 'Started.',
        })
        app.watcher.handle({
            type: 'plugin-state',
            id: 'a',
            state: 'failed',
            text: 'TypeError: x',
        })
        expect(app.events).toEqual([
            { type: 'started', id: 'a', text: 'Started.' },
            { type: 'failed', id: 'a', text: 'TypeError: x' },
        ])
    })

    test('tells who stopped it', async () => {
        const app = setup()
        app.watcher.linked()
        app.watcher.add('plugins/my-plugin')
        await settle()

        app.watcher.handle({
            type: 'plugin-state',
            id: 'dev.my-plugin',
            state: 'stopped',
            text: 'It was turned off on the phone.',
        })
        expect(app.events.at(-1)).toEqual({
            type: 'stopped',
            id: 'dev.my-plugin',
            by: 'phone',
            text: 'It was turned off on the phone.',
        })
    })

    test('leaves out the answer to a stop of a plugin that is not watched anymore', async () => {
        const app = setup()
        app.watcher.linked()
        app.watcher.add('plugins/my-plugin')
        await settle()
        app.watcher.remove('my-plugin')
        const count = app.events.length

        app.watcher.handle({
            type: 'plugin-state',
            id: 'dev.my-plugin',
            state: 'stopped',
            text: 'Stopped.',
        })
        expect(app.events).toHaveLength(count)
    })

    test('leaves out other messages and broken ones', () => {
        const app = setup()
        app.watcher.handle({ type: 'logs', lines: [] })
        app.watcher.handle({
            type: 'plugin-state',
            id: 3,
            state: 'started',
            text: '',
        } as never)
        expect(app.events).toEqual([])
    })
})

describe('stopping', () => {
    test('stops watching a folder by its ID, name or path, and the plugin on the phone', async () => {
        const app = setup()
        app.watcher.linked()
        for (const name of ['one', 'two', 'three'])
            app.watcher.add(`plugins/${name}`)
        await settle()

        expect(app.watcher.remove('dev.one')).toBe(1)
        expect(app.watcher.remove('two')).toBe(1)
        expect(app.watcher.remove(resolve('plugins/three'))).toBe(1)
        expect(app.watcher.remove('nothing')).toBe(0)

        expect(
            app.sent.filter(message => message.type === 'plugin-stop'),
        ).toEqual([
            { type: 'plugin-stop', id: 'dev.one' },
            { type: 'plugin-stop', id: 'dev.two' },
            { type: 'plugin-stop', id: 'dev.three' },
        ])
        for (const entry of app.watchers.values())
            expect(entry.close).toHaveBeenCalled()
        expect(
            app.events.filter(event => event.type === 'unwatched'),
        ).toHaveLength(3)
    })

    test('stops every folder without a name', async () => {
        const app = setup()
        app.watcher.linked()
        app.watcher.add('plugins/one')
        app.watcher.add('plugins/two')
        await settle()
        expect(app.watcher.remove()).toBe(2)
        expect(app.watcher.list()).toEqual([])
    })

    test('drops a build that ends after its folder was left', async () => {
        const app = setup()
        let finish!: () => void
        app.builds.set(
            'slow',
            () =>
                new Promise(done => {
                    finish = () =>
                        done({ manifest: manifestOf('dev.slow'), script: 's' })
                }),
        )
        app.watcher.linked()
        app.watcher.add('plugins/slow')
        await settle()
        app.watcher.remove('slow')
        finish()
        await settle()
        expect(app.sent).toEqual([])
    })

    test('sends no stop while no phone is linked', async () => {
        const app = setup()
        app.watcher.linked()
        app.watcher.add('plugins/my-plugin')
        await settle()
        app.watcher.unlinked()
        app.send.mockClear()

        expect(app.watcher.remove('dev.my-plugin')).toBe(1)
        expect(app.send).not.toHaveBeenCalled()
    })

    test('closes everything without a word to the phone at the end', async () => {
        const app = setup()
        app.watcher.linked()
        app.watcher.add('plugins/one')
        await settle()
        app.watcher.close()
        expect(
            app.watchers.get(resolve('plugins/one'))!.close,
        ).toHaveBeenCalled()
        expect(app.sent.map(message => message.type)).toEqual(['plugin'])
        expect(app.watcher.list()).toEqual([])
    })
})
