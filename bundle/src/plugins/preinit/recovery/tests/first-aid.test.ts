import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { AidWindowMs, MaxAids } from '../../../../crashes/analysis'
import type { Suspect } from '../../../../crashes/analysis'

interface FakePlugin {
    manifest: {
        id: string
        name: string
        dependencies?: Record<string, { version: string; optional?: boolean }>
    }
    enabled: boolean
    started: boolean
    requiredByUser: boolean
    internal?: boolean
    essential?: boolean
    /** IDs of the plugins that it uses and took up when it started. */
    linked: Set<string>
    /** Stays on, but only starts with the app. */
    failsToRun?: boolean
    /** Its start throws, so the plugin system turns it off. `early` stands for a throw before the start itself. */
    failsToStart?: boolean | 'early'
    /** As if the plugin system left it on when what it needs goes off. */
    staysOn?: boolean
}

interface FakeNotice {
    id: string
    kind: string
    title: string
    body: string
    duration: number
    buttons?: { text: string; onPress?(): void }[]
}

const state = vi.hoisted(() => ({
    plugins: new Map<string, FakePlugin>(),
    notices: [] as FakeNotice[],
    toasts: [] as { text: string; kind?: string }[],
    calls: [] as string[],
    disableError: undefined as Error | undefined,
    /** Lets the turn off fail after the plugins stopped. */
    disableFailsLate: false,
    enableError: undefined as Error | undefined,
    /** Lets the plugin system fail to tell which plugins can take a plugin up. */
    relinkError: undefined as Error | undefined,
    /** Holds every turn off and turn on until it settles. */
    gate: undefined as Promise<void> | undefined,
    /** Holds every start of a plugin until it settles. */
    startGate: undefined as Promise<void> | undefined,
    preferences: {
        isLoaded: true,
        loading: Promise.resolve(),
        turnOffBrokenPlugins: true,
    },
}))

vi.mock('@duskcord/plugins/_', () => {
    const all = () => [...state.plugins.values()]
    const needs = (plugin: FakePlugin, id: string) => {
        const spec = plugin.manifest.dependencies?.[id]
        return spec !== undefined && !spec.optional
    }

    /** Stops a plugin, with the plugins that need it and those that took it up. */
    const stop = (plugin: FakePlugin) => {
        if (!plugin.started) return

        const { id } = plugin.manifest
        plugin.started = false
        plugin.linked.clear()

        for (const other of all())
            if (needs(other, id) || other.linked.has(id)) stop(other)
    }

    const turnOff = (plugin: FakePlugin) => {
        // First, so that plugins that need each other in a circle come to an end
        plugin.enabled = false

        for (const other of all())
            if (
                other.enabled &&
                !other.staysOn &&
                needs(other, plugin.manifest.id)
            )
                turnOff(other)

        stop(plugin)
    }

    const turnOn = async (plugin: FakePlugin, byUser: boolean) => {
        const { id } = plugin.manifest
        if (plugin.enabled) throw new Error(`Plugin "${id}" is already enabled`)

        state.calls.push(`enable ${id} ${byUser}`)
        await state.gate
        if (state.enableError) throw state.enableError

        // What it needs goes on with it, but not as a wish of the user
        for (const other of all())
            if (!other.enabled && needs(plugin, other.manifest.id))
                await turnOn(other, false)

        plugin.enabled = true
        plugin.requiredByUser = byUser
    }

    return {
        pList: state.plugins,
        getInternalPluginMeta: (plugin: FakePlugin) => plugin,
        isPluginInternal: (plugin: FakePlugin) => Boolean(plugin.internal),
        isPluginEssential: (plugin: FakePlugin) => Boolean(plugin.essential),
        isPluginEnabledInActiveSlot: (plugin: FakePlugin) => plugin.enabled,
        isPluginRequiredByUserInActiveSlot: (plugin: FakePlugin) =>
            plugin.requiredByUser,
        isPluginStarted: (plugin: FakePlugin) => plugin.started,
        getPluginDependents: (plugin: FakePlugin) =>
            all().filter(other => needs(other, plugin.manifest.id)),
        getRelinkableDependents: (plugin: FakePlugin) => {
            if (state.relinkError) throw state.relinkError

            return all().filter(
                other =>
                    other.manifest.dependencies?.[plugin.manifest.id]
                        ?.optional &&
                    other.started &&
                    !other.linked.has(plugin.manifest.id),
            )
        },
        async disablePluginInActiveSlot(plugin: FakePlugin) {
            state.calls.push(`disable ${plugin.manifest.id}`)
            await state.gate
            if (state.disableError && !state.disableFailsLate)
                throw state.disableError

            if (state.disableError) {
                stop(plugin)
                throw state.disableError
            }

            turnOff(plugin)
        },
        enablePluginInActiveSlot: turnOn,
        async runPluginLate(plugin: FakePlugin) {
            const { id, dependencies } = plugin.manifest

            state.calls.push(`run ${id}`)
            await state.startGate
            if (plugin.started)
                throw new Error(`Plugin "${id}" is already started`)
            if (plugin.failsToRun) throw new Error('needs a reload')

            if (plugin.failsToStart) {
                plugin.enabled = false
                if (plugin.failsToStart === 'early')
                    throw new Error(`Plugin "${id}" is not enabled`)
                return
            }

            plugin.started = true
            plugin.linked = new Set(
                Object.keys(dependencies ?? {}).filter(
                    other =>
                        dependencies![other]!.optional &&
                        state.plugins.get(other)?.started,
                ),
            )
        },
        async stopPlugin(plugin: FakePlugin) {
            const { id } = plugin.manifest

            state.calls.push(`stop ${id}`)
            if (!plugin.started)
                throw new Error(`Plugin "${id}" is not running`)

            stop(plugin)
        },
    }
})

// The tests have no `~` paths, so the real module comes in by its place
vi.mock('~/crashes/analysis', () => import('../../../../crashes/analysis'))

vi.mock('~/preferences', () => ({
    preferences: {
        get isLoaded() {
            return state.preferences.isLoaded
        },
        whenLoaded: () => state.preferences.loading,
        get: (key: 'turnOffBrokenPlugins') => state.preferences[key],
    },
}))

vi.mock('@duskcord/ui', () => ({
    showNotice(notice: FakeNotice) {
        state.notices.push(notice)
    },
    showToast(toast: { text: string; kind?: string }) {
        state.toasts.push(toast)
    },
}))

interface FakeChanges extends Partial<Omit<FakePlugin, 'manifest' | 'linked'>> {
    /** IDs of the plugins that it can not run without. */
    needs?: string[]
    /** IDs of the plugins that it takes up if they run. */
    uses?: string[]
}

const add = (id: string, { needs, uses, ...changes }: FakeChanges = {}) => {
    const dependencies: NonNullable<FakePlugin['manifest']['dependencies']> = {}
    for (const other of needs ?? []) dependencies[other] = { version: '*' }
    for (const other of uses ?? [])
        dependencies[other] = { version: '*', optional: true }

    const plugin: FakePlugin = {
        manifest: { id, name: id.toUpperCase(), dependencies },
        enabled: true,
        started: true,
        requiredByUser: true,
        linked: new Set(uses),
        ...changes,
    }
    if (!plugin.enabled) plugin.started = false
    if (!plugin.started) plugin.linked.clear()

    state.plugins.set(id, plugin)
    return plugin
}

const threw = (plugin: string): Suspect => ({ plugin, reason: 'threw' })

/** A fresh copy, as the module keeps what it did in this run of the app. */
const load = async () => {
    vi.resetModules()
    return await import('../first-aid')
}

/** Holds every turn off and turn on. Returns what lets them go on. */
function hold() {
    let release!: () => void
    state.gate = new Promise<void>(done => {
        release = done
    })

    return () => {
        state.gate = undefined
        release()
    }
}

/** Starts the app over with switches that are not read yet. Returns what reads them. */
function unreadPreferences() {
    let finish!: () => void
    state.preferences.isLoaded = false
    state.preferences.loading = new Promise<void>(done => {
        finish = () => {
            state.preferences.isLoaded = true
            done()
        }
    })

    return finish
}

beforeEach(() => {
    state.plugins.clear()
    state.notices.length = 0
    state.toasts.length = 0
    state.calls.length = 0
    state.disableError = undefined
    state.disableFailsLate = false
    state.enableError = undefined
    state.relinkError = undefined
    state.gate = undefined
    state.startGate = undefined
    state.preferences.isLoaded = true
    state.preferences.loading = Promise.resolve()
    state.preferences.turnOffBrokenPlugins = true
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
})

afterEach(() => {
    vi.useRealTimers()
})

describe('findStoppablePlugin', () => {
    test('finds a plugin of the user that is on', async () => {
        const { findStoppablePlugin } = await load()
        const notes = add('notes')

        expect(findStoppablePlugin('notes')).toBe(notes)
    })

    test('leaves alone what is not there, off, or part of Duskcord', async () => {
        const { findStoppablePlugin } = await load()
        add('off', { enabled: false })
        add('internal', { internal: true })
        add('essential', { essential: true })

        expect(findStoppablePlugin('missing')).toBeUndefined()
        expect(findStoppablePlugin('off')).toBeUndefined()
        expect(findStoppablePlugin('internal')).toBeUndefined()
        expect(findStoppablePlugin('essential')).toBeUndefined()
    })
})

describe('turnOffPlugin', () => {
    test('turns the plugin off and tells what went off', async () => {
        const { turnOffPlugin } = await load()
        const notes = add('notes')
        add('other')

        const aid = await turnOffPlugin(notes as never, false)

        expect(notes.enabled).toBe(false)
        expect(state.plugins.get('other')!.enabled).toBe(true)
        expect(aid).toEqual({
            time: 1_000_000,
            id: 'notes',
            name: 'NOTES',
            turnedOff: [{ id: 'notes', requiredByUser: true }],
            restarted: [],
            automatic: false,
        })
    })

    test('lists the plugins that went off with it, the cause first', async () => {
        const { turnOffPlugin } = await load()
        add('addon-a', { requiredByUser: false, needs: ['base'] })
        const base = add('base')
        add('addon-b', { needs: ['base'] })
        add('was-off', { enabled: false, needs: ['base'] })
        add('other')

        const aid = await turnOffPlugin(base as never, false)

        expect(aid.turnedOff).toEqual([
            { id: 'base', requiredByUser: true },
            { id: 'addon-a', requiredByUser: false },
            { id: 'addon-b', requiredByUser: true },
        ])
    })

    test('says nothing if the user asked for it', async () => {
        const { turnOffPlugin } = await load()

        await turnOffPlugin(add('notes') as never, false)
        expect(state.notices).toEqual([])
        expect(state.toasts).toEqual([])
    })

    test('tells the user if nobody was asked, with a way back', async () => {
        const { turnOffPlugin } = await load()
        const notes = add('notes')

        expect(await turnOffPlugin(notes as never, true)).toMatchObject({
            automatic: true,
        })

        expect(state.notices).toHaveLength(1)
        const [notice] = state.notices
        expect(notice).toMatchObject({
            id: 'duskcord-first-aid',
            kind: 'warning',
            title: 'NOTES was turned off',
            body: 'It broke the page that you were on.',
        })
        expect(notice!.buttons!.map(button => button.text)).toEqual([
            'Turn on again',
            'Got it',
        ])

        notice!.buttons![0]!.onPress!()
        await vi.runAllTimersAsync()

        expect(notes.enabled).toBe(true)
        expect(state.calls).toEqual([
            'disable notes',
            'enable notes true',
            'run notes',
        ])
        expect(state.toasts).toEqual([])
    })

    test('tells from the notice if a plugin only runs after the next start', async () => {
        const { turnOffPlugin } = await load()

        await turnOffPlugin(add('notes', { failsToRun: true }) as never, true)
        state.notices[0]!.buttons![0]!.onPress!()
        await vi.runAllTimersAsync()

        expect(state.toasts).toEqual([
            {
                text: 'On again, and runs when the app starts the next time: NOTES',
            },
        ])
    })

    test('tells from the notice if the plugin does not turn on', async () => {
        const { turnOffPlugin } = await load()

        await turnOffPlugin(add('notes') as never, true)
        state.enableError = new Error('native said no')
        state.notices[0]!.buttons![0]!.onPress!()
        await vi.runAllTimersAsync()

        expect(state.toasts).toEqual([
            {
                text: "Couldn't turn the plugin on. native said no",
                kind: 'danger',
            },
        ])
    })

    test('counts the plugins that went off with it in the notice', async () => {
        const { turnOffPlugin } = await load()
        add('addon', { needs: ['base'] })
        const base = add('base')

        await turnOffPlugin(base as never, true)
        expect(state.notices[0]!.body).toBe(
            'It broke the page that you were on. One plugin that needs it is off too.',
        )
    })

    test('hands on an error of the plugin system', async () => {
        const { turnOffPlugin, recentAid } = await load()
        state.disableError = new Error('native said no')

        await expect(
            turnOffPlugin(add('notes') as never, true),
        ).rejects.toThrow('native said no')
        expect(state.notices).toEqual([])
        expect(recentAid()).toBeUndefined()
    })

    test('shares the work of two calls at once', async () => {
        const { turnOffPlugin } = await load()
        const notes = add('notes')
        const release = hold()

        const first = turnOffPlugin(notes as never, true)
        const second = turnOffPlugin(notes as never, false)
        release()

        expect(await second).toBe(await first)
        expect(state.calls).toEqual(['disable notes'])
        expect(state.notices).toHaveLength(1)
    })

    test('starts over for a plugin that went off before', async () => {
        const { turnOffPlugin } = await load()
        const notes = add('notes')

        const first = await turnOffPlugin(notes as never, false)
        notes.enabled = true
        vi.advanceTimersByTime(5)
        const second = await turnOffPlugin(notes as never, false)

        expect(second).not.toBe(first)
        expect(second.time).toBe(1_000_005)
    })
})

describe('turnOnAgain', () => {
    test('turns on what went off, as it was on before', async () => {
        const { turnOffPlugin, turnOnAgain } = await load()
        add('addon', { requiredByUser: false, needs: ['base'] })
        const base = add('base')

        const aid = await turnOffPlugin(base as never, false)
        state.calls.length = 0

        expect(await turnOnAgain(aid)).toEqual([])
        expect(state.calls).toEqual([
            'enable base true',
            'run base',
            'enable addon false',
            'run addon',
        ])
        expect(base.enabled).toBe(true)
        expect(state.plugins.get('addon')!.enabled).toBe(true)
    })

    test('names the plugins that only run after the next start', async () => {
        const { turnOffPlugin, turnOnAgain } = await load()
        add('addon', { needs: ['base'] })
        const base = add('base', { failsToRun: true })

        const aid = await turnOffPlugin(base as never, false)

        expect(await turnOnAgain(aid)).toEqual(['BASE'])
        expect(base.enabled).toBe(true)
        expect(state.plugins.get('addon')!.started).toBe(true)
    })

    test('goes on if a plugin is gone', async () => {
        const { turnOffPlugin, turnOnAgain } = await load()
        add('addon', { needs: ['base'] })
        const base = add('base')

        const aid = await turnOffPlugin(base as never, false)
        state.plugins.delete('addon')
        state.calls.length = 0

        expect(await turnOnAgain(aid)).toEqual([])
        expect(state.calls).toEqual(['enable base true', 'run base'])
    })

    test('does not turn on twice what the user already turned on', async () => {
        const { turnOffPlugin, turnOnAgain } = await load()
        const notes = add('notes')

        const aid = await turnOffPlugin(notes as never, false)
        notes.enabled = true
        state.calls.length = 0
        await turnOnAgain(aid)

        expect(state.calls).toEqual(['run notes'])
    })

    test('shares the work of two calls at once', async () => {
        const { turnOffPlugin, turnOnAgain } = await load()

        const aid = await turnOffPlugin(add('notes') as never, false)
        state.calls.length = 0
        const release = hold()

        const first = turnOnAgain(aid)
        const second = turnOnAgain(aid)
        release()

        expect(await second).toBe(await first)
        expect(state.calls).toEqual(['enable notes true', 'run notes'])
    })

    test('keeps the first aid in mind if the plugin does not turn on', async () => {
        const { turnOffPlugin, turnOnAgain, recentAid } = await load()

        const aid = await turnOffPlugin(add('notes') as never, true)
        state.enableError = new Error('native said no')

        await expect(turnOnAgain(aid)).rejects.toThrow('native said no')
        expect(recentAid()).toBe(aid)
    })
})

describe('recentAid', () => {
    test('remembers the last first aid for a moment', async () => {
        const { turnOffPlugin, recentAid } = await load()
        expect(recentAid()).toBeUndefined()

        const aid = await turnOffPlugin(add('notes') as never, true)
        expect(recentAid()).toBe(aid)

        vi.advanceTimersByTime(AidWindowMs)
        expect(recentAid()).toBe(aid)

        vi.advanceTimersByTime(1)
        expect(recentAid()).toBeUndefined()
    })

    test('forgets a plugin that is on again', async () => {
        const { turnOffPlugin, turnOnAgain, recentAid } = await load()
        const notes = add('notes')

        const aid = await turnOffPlugin(notes as never, true)
        await turnOnAgain(aid)
        expect(recentAid()).toBeUndefined()

        // Off again from the list of the plugins, which is no first aid
        notes.enabled = false
        expect(recentAid()).toBeUndefined()
    })

    test('forgets a plugin that the user turned on by hand', async () => {
        const { turnOffPlugin, recentAid } = await load()
        const notes = add('notes')

        await turnOffPlugin(notes as never, true)
        notes.enabled = true

        expect(recentAid()).toBeUndefined()
    })
})

describe('recentAidFor', () => {
    test('gives the first aid to the page that drew again after it', async () => {
        const { turnOffPlugin, recentAidFor } = await load()
        const page = {}

        const aid = await turnOffPlugin(add('notes') as never, false, page)

        expect(recentAidFor(page)).toBe(aid)
        // Another page that breaks in that moment has nothing to do with it
        expect(recentAidFor({})).toBeUndefined()
        expect(recentAidFor(undefined)).toBeUndefined()
    })

    test('gives it to every page that waited for the same turn off', async () => {
        const { turnOffPlugin, attemptFirstAid, recentAidFor } = await load()
        const notes = add('notes')
        const pages = [{}, {}]
        const release = hold()

        const asked = turnOffPlugin(notes as never, false, pages[0])
        const joined = attemptFirstAid(threw('notes'), pages[1])
        release()
        const aid = await asked
        await joined

        expect(pages.map(recentAidFor)).toEqual([aid, aid])
    })

    test('forgets it after a moment, or once the plugin is on again', async () => {
        const { turnOffPlugin, turnOnAgain, recentAidFor } = await load()
        const page = {}

        const first = await turnOffPlugin(add('notes') as never, true, page)
        vi.advanceTimersByTime(AidWindowMs + 1)
        expect(recentAidFor(page)).toBeUndefined()

        const second = await turnOffPlugin(add('other') as never, true, page)
        expect(recentAidFor(page)).toBe(second)
        expect(second).not.toBe(first)

        await turnOnAgain(second)
        expect(recentAidFor(page)).toBeUndefined()
    })

    test('gives only the last first aid', async () => {
        const { turnOffPlugin, recentAidFor } = await load()
        const pages = [{}, {}]

        await turnOffPlugin(add('notes') as never, false, pages[0])
        const last = await turnOffPlugin(add('other') as never, false, pages[1])

        expect(pages.map(recentAidFor)).toEqual([undefined, last])
    })
})

describe('planFirstAid', () => {
    test('plans to turn off a plugin that is the sure cause', async () => {
        const { planFirstAid } = await load()
        add('notes')

        expect(planFirstAid(threw('notes'))).toBe('turn-off')
        expect(planFirstAid({ plugin: 'notes', reason: 'rendered' })).toBe(
            'turn-off',
        )
    })

    test('plans nothing for a cause that is not sure', async () => {
        const { planFirstAid } = await load()
        add('notes')

        expect(
            planFirstAid({ plugin: 'notes', reason: 'called' }),
        ).toBeUndefined()
        expect(
            planFirstAid({ plugin: 'notes', reason: 'around' }),
        ).toBeUndefined()
    })

    test('plans nothing if the user turned first aid off', async () => {
        const { planFirstAid } = await load()
        add('notes')
        state.preferences.turnOffBrokenPlugins = false

        expect(planFirstAid(threw('notes'))).toBeUndefined()
    })

    test('plans to look first while the switches of the user are not read', async () => {
        const { planFirstAid } = await load()
        add('notes')
        unreadPreferences()

        expect(planFirstAid(threw('notes'))).toBe('check')
    })

    test('plans nothing for what is not there, off, or part of Duskcord', async () => {
        const { planFirstAid } = await load()
        add('off', { enabled: false })
        add('internal', { internal: true })
        add('essential', { essential: true })

        for (const id of ['missing', 'off', 'internal', 'essential'])
            expect(planFirstAid(threw(id))).toBeUndefined()
    })

    test('plans nothing while the try of this moment is used', async () => {
        const { planFirstAid, attemptFirstAid } = await load()
        add('notes')
        add('other')

        await attemptFirstAid(threw('notes'))
        expect(planFirstAid(threw('other'))).toBeUndefined()

        vi.advanceTimersByTime(AidWindowMs)
        expect(planFirstAid(threw('other'))).toBe('turn-off')
    })

    test('joins a turn off that is under way', async () => {
        const { planFirstAid, attemptFirstAid } = await load()
        add('notes')
        const release = hold()

        const attempt = attemptFirstAid(threw('notes'))
        await vi.advanceTimersByTimeAsync(0)

        // The try of this moment is used, but for this very plugin
        expect(planFirstAid(threw('notes'))).toBe('turn-off')

        release()
        await attempt
    })

    test('changes nothing', async () => {
        const { planFirstAid, attemptFirstAid } = await load()
        const notes = add('notes')

        for (let i = 0; i < MaxAids * 3; i++)
            expect(planFirstAid(threw('notes'), {})).toBe('turn-off')

        expect(state.calls).toEqual([])
        expect(notes.enabled).toBe(true)
        expect((await attemptFirstAid(threw('notes'))).kind).toBe('turned-off')
    })

    test('plans to take first aid back for a page that broke again', async () => {
        const { planFirstAid, attemptFirstAid } = await load()
        add('notes')
        const page = {}

        await attemptFirstAid(threw('notes'), page)

        expect(planFirstAid(threw('notes'), page)).toBe('undo')
        expect(planFirstAid(threw('notes'), {})).toBeUndefined()
        expect(planFirstAid(threw('notes'))).toBeUndefined()
    })

    test('gives nothing if something in it throws', async () => {
        const { planFirstAid } = await load()

        expect(planFirstAid(undefined as never)).toBeUndefined()
    })
})

describe('attemptFirstAid', () => {
    test('turns off the plugin and tells the user', async () => {
        const { attemptFirstAid } = await load()
        const notes = add('notes')

        const outcome = await attemptFirstAid(threw('notes'))

        expect(outcome).toMatchObject({
            kind: 'turned-off',
            aid: { id: 'notes', automatic: true },
        })
        expect(notes.enabled).toBe(false)
        expect(state.notices.map(notice => notice.title)).toEqual([
            'NOTES was turned off',
        ])
    })

    test('does nothing for a cause that is not sure', async () => {
        const { attemptFirstAid } = await load()
        const notes = add('notes')

        for (const reason of ['called', 'around'] as const)
            expect(await attemptFirstAid({ plugin: 'notes', reason })).toEqual({
                kind: 'none',
            })

        expect(notes.enabled).toBe(true)
        expect(state.calls).toEqual([])
    })

    test('does nothing if the user turned first aid off', async () => {
        const { attemptFirstAid } = await load()
        const notes = add('notes')
        state.preferences.turnOffBrokenPlugins = false

        expect(await attemptFirstAid(threw('notes'))).toEqual({ kind: 'none' })
        expect(notes.enabled).toBe(true)
    })

    test('does nothing for what is not there, off, or part of Duskcord', async () => {
        const { attemptFirstAid } = await load()
        add('off', { enabled: false })
        add('internal', { internal: true })
        add('essential', { essential: true })

        for (const id of ['missing', 'off', 'internal', 'essential'])
            expect(await attemptFirstAid(threw(id))).toEqual({ kind: 'none' })

        expect(state.calls).toEqual([])
        // Nothing of that took the try of this moment
        add('notes')
        expect((await attemptFirstAid(threw('notes'))).kind).toBe('turned-off')
    })

    test('waits for the switches of the user, which say no', async () => {
        const { attemptFirstAid } = await load()
        const notes = add('notes')
        const finish = unreadPreferences()

        const attempt = attemptFirstAid(threw('notes'))
        await vi.advanceTimersByTimeAsync(500)
        expect(state.calls).toEqual([])

        // The file says that the user turned this off. Until now the value was its default.
        state.preferences.turnOffBrokenPlugins = false
        finish()

        expect(await attempt).toEqual({ kind: 'none' })
        expect(notes.enabled).toBe(true)
        expect(state.calls).toEqual([])
    })

    test('waits for the switches of the user, which say yes', async () => {
        const { attemptFirstAid } = await load()
        const notes = add('notes')
        const finish = unreadPreferences()

        const attempt = attemptFirstAid(threw('notes'))
        await vi.advanceTimersByTimeAsync(500)
        expect(notes.enabled).toBe(true)

        finish()

        expect((await attempt).kind).toBe('turned-off')
        expect(notes.enabled).toBe(false)
    })

    test('does nothing if the switches never come', async () => {
        const { attemptFirstAid, PreferencesPatienceMs } = await load()
        const notes = add('notes')
        unreadPreferences()

        let outcome: unknown
        attemptFirstAid(threw('notes')).then(result => {
            outcome = result
        })

        await vi.advanceTimersByTimeAsync(PreferencesPatienceMs - 1)
        expect(outcome).toBeUndefined()

        await vi.advanceTimersByTimeAsync(1)
        expect(outcome).toEqual({ kind: 'none' })
        expect(notes.enabled).toBe(true)
        expect(state.calls).toEqual([])
    })

    test('gives pages that break together one turn off between them', async () => {
        const { attemptFirstAid } = await load()
        add('notes')

        const [first, second, third] = await Promise.all([
            attemptFirstAid(threw('notes'), {}),
            attemptFirstAid(threw('notes'), {}),
            attemptFirstAid({ plugin: 'notes', reason: 'rendered' }, {}),
        ])

        expect(first.kind).toBe('turned-off')
        expect(second).toEqual(first)
        expect(third).toEqual(first)
        expect(state.calls).toEqual(['disable notes'])
        expect(state.notices).toHaveLength(1)
    })

    test('joins a turn off that the user asked for', async () => {
        const { attemptFirstAid, turnOffPlugin } = await load()
        const notes = add('notes')
        const release = hold()

        const asked = turnOffPlugin(notes as never, false)
        const attempt = attemptFirstAid(threw('notes'))
        release()

        expect(await attempt).toEqual({ kind: 'turned-off', aid: await asked })
        expect(state.calls).toEqual(['disable notes'])
        expect(state.notices).toEqual([])
    })

    test('turns off one plugin at a moment', async () => {
        const { attemptFirstAid } = await load()
        const notes = add('notes')
        const other = add('other')

        const [first, second] = await Promise.all([
            attemptFirstAid(threw('notes')),
            attemptFirstAid(threw('other')),
        ])

        expect(first.kind).toBe('turned-off')
        expect(second).toEqual({ kind: 'none' })
        expect(notes.enabled).toBe(false)
        expect(other.enabled).toBe(true)

        vi.advanceTimersByTime(AidWindowMs)
        expect((await attemptFirstAid(threw('other'))).kind).toBe('turned-off')
    })

    test('stops for good after the most tries of one run', async () => {
        const { attemptFirstAid } = await load()

        for (let i = 0; i < MaxAids; i++) {
            add(`plugin-${i}`)
            expect((await attemptFirstAid(threw(`plugin-${i}`))).kind).toBe(
                'turned-off',
            )
            vi.advanceTimersByTime(AidWindowMs)
        }

        const last = add('last')
        vi.advanceTimersByTime(AidWindowMs * 100)

        expect(await attemptFirstAid(threw('last'))).toEqual({ kind: 'none' })
        expect(last.enabled).toBe(true)
    })

    test('never rejects', async () => {
        const { attemptFirstAid } = await load()
        const notes = add('notes')
        state.disableError = new Error('native said no')

        expect(await attemptFirstAid(threw('notes'))).toEqual({ kind: 'none' })
        expect(await attemptFirstAid(undefined as never)).toEqual({
            kind: 'none',
        })
        expect(notes.enabled).toBe(true)
        expect(state.notices).toEqual([])
    })
})

describe('first aid that did not help', () => {
    test('is taken back for a page that breaks again in the code of the plugin', async () => {
        const { attemptFirstAid, recentAid } = await load()
        const notes = add('notes')
        const page = {}

        const first = await attemptFirstAid(threw('notes'), page)
        expect(notes.enabled).toBe(false)

        vi.advanceTimersByTime(300)
        const second = await attemptFirstAid(
            { plugin: 'notes', reason: 'rendered' },
            page,
        )

        expect(second).toEqual({
            kind: 'undone',
            aid: (first as { aid: unknown }).aid,
            waiting: [],
        })
        expect(notes.enabled).toBe(true)
        expect(notes.started).toBe(true)
        expect(state.calls).toEqual([
            'disable notes',
            'enable notes true',
            'run notes',
        ])
        expect(recentAid()).toBeUndefined()

        // In place of the notice that told about the turn off
        expect(state.notices).toHaveLength(2)
        expect(state.notices[1]).toEqual({
            id: state.notices[0]!.id,
            kind: 'info',
            title: 'NOTES is on again',
            body: 'Turning it off did not help with the page that broke.',
            duration: 8_000,
        })
    })

    test('turns on again the plugins that went off with the cause', async () => {
        const { attemptFirstAid } = await load()
        add('addon', { requiredByUser: false, needs: ['base'] })
        add('base')
        const page = {}

        await attemptFirstAid(threw('base'), page)
        await attemptFirstAid(threw('base'), page)

        expect(state.plugins.get('base')).toMatchObject({
            enabled: true,
            requiredByUser: true,
        })
        expect(state.plugins.get('addon')).toMatchObject({
            enabled: true,
            requiredByUser: false,
        })
    })

    test('names the plugins that only run after the next start', async () => {
        const { attemptFirstAid } = await load()
        add('notes', { failsToRun: true })
        const page = {}

        await attemptFirstAid(threw('notes'), page)

        expect(await attemptFirstAid(threw('notes'), page)).toMatchObject({
            kind: 'undone',
            waiting: ['NOTES'],
        })
    })

    test('leaves the plugin alone from then on', async () => {
        const { attemptFirstAid, planFirstAid } = await load()
        const notes = add('notes')
        const page = {}

        await attemptFirstAid(threw('notes'), page)
        await attemptFirstAid(threw('notes'), page)
        state.calls.length = 0

        vi.advanceTimersByTime(AidWindowMs * 10)

        for (const where of [page, {}, undefined]) {
            expect(planFirstAid(threw('notes'), where)).toBeUndefined()
            expect(await attemptFirstAid(threw('notes'), where)).toEqual({
                kind: 'none',
            })
        }

        expect(notes.enabled).toBe(true)
        expect(state.calls).toEqual([])
    })

    test('still turns off another plugin after that', async () => {
        const { attemptFirstAid } = await load()
        add('notes')
        const other = add('other')
        const page = {}

        await attemptFirstAid(threw('notes'), page)
        await attemptFirstAid(threw('notes'), page)
        vi.advanceTimersByTime(AidWindowMs)

        expect((await attemptFirstAid(threw('other'), page)).kind).toBe(
            'turned-off',
        )
        expect(other.enabled).toBe(false)
    })

    test('is not taken back for another page', async () => {
        const { attemptFirstAid } = await load()
        const notes = add('notes')

        await attemptFirstAid(threw('notes'), {})
        state.calls.length = 0

        expect(await attemptFirstAid(threw('notes'), {})).toEqual({
            kind: 'none',
        })
        expect(await attemptFirstAid(threw('notes'))).toEqual({ kind: 'none' })
        expect(notes.enabled).toBe(false)
        expect(state.calls).toEqual([])
    })

    test('is not taken back for an error that only may be of the plugin', async () => {
        const { attemptFirstAid, planFirstAid } = await load()
        const notes = add('notes')
        const page = {}

        await attemptFirstAid(threw('notes'), page)

        for (const reason of ['called', 'around'] as const) {
            expect(
                planFirstAid({ plugin: 'notes', reason }, page),
            ).toBeUndefined()
            expect(
                await attemptFirstAid({ plugin: 'notes', reason }, page),
            ).toEqual({ kind: 'none' })
        }

        expect(notes.enabled).toBe(false)
    })

    test('is not taken back for an error of another plugin', async () => {
        const { attemptFirstAid } = await load()
        const notes = add('notes')
        const other = add('other')
        const page = {}

        await attemptFirstAid(threw('notes'), page)

        // The try of this moment is used, so the other plugin stays on too
        expect(await attemptFirstAid(threw('other'), page)).toEqual({
            kind: 'none',
        })
        expect(notes.enabled).toBe(false)
        expect(other.enabled).toBe(true)
    })

    test('is not taken back after the moment is over', async () => {
        const { attemptFirstAid, planFirstAid } = await load()
        const notes = add('notes')
        const page = {}

        await attemptFirstAid(threw('notes'), page)
        vi.advanceTimersByTime(AidWindowMs + 1)

        expect(planFirstAid(threw('notes'), page)).toBeUndefined()
        expect(await attemptFirstAid(threw('notes'), page)).toEqual({
            kind: 'none',
        })
        expect(notes.enabled).toBe(false)
    })

    test('is not taken back if the user asked for the turn off', async () => {
        const { attemptFirstAid, turnOffPlugin } = await load()
        const notes = add('notes')
        const page = {}
        const release = hold()

        const asked = turnOffPlugin(notes as never, false)
        const attempt = attemptFirstAid(threw('notes'), page)
        release()
        await asked
        await attempt

        expect(await attemptFirstAid(threw('notes'), page)).toEqual({
            kind: 'none',
        })
        expect(notes.enabled).toBe(false)
    })

    test('is left alone if the user turned the plugin on already', async () => {
        const { attemptFirstAid } = await load()
        const notes = add('notes')
        const page = {}

        await attemptFirstAid(threw('notes'), page)
        notes.enabled = true
        state.calls.length = 0

        // The plugin stays as the user set it, in this moment and after it
        for (const wait of [0, AidWindowMs * 2]) {
            vi.advanceTimersByTime(wait)
            expect(await attemptFirstAid(threw('notes'), page)).toEqual({
                kind: 'none',
            })
        }

        expect(notes.enabled).toBe(true)
        expect(state.calls).toEqual([])
    })

    test('stays if the user asked for the turn off too while it was under way', async () => {
        const { attemptFirstAid, turnOffPlugin } = await load()
        const notes = add('notes')
        const page = {}
        const release = hold()

        const attempt = attemptFirstAid(threw('notes'), page)
        await vi.advanceTimersByTimeAsync(0)
        const asked = turnOffPlugin(notes as never, false, page)
        release()

        const aid = await asked
        expect(await attempt).toEqual({ kind: 'turned-off', aid })
        expect(aid.automatic).toBe(false)
        // It started by itself, so the user is told
        expect(state.notices).toHaveLength(1)
        state.calls.length = 0

        expect(await attemptFirstAid(threw('notes'), page)).toEqual({
            kind: 'none',
        })
        expect(notes.enabled).toBe(false)
        expect(state.calls).toEqual([])
    })

    test('is taken back once for pages that broke together', async () => {
        const { attemptFirstAid, planFirstAid } = await load()
        const notes = add('notes')
        const pages = [{}, {}, {}]

        await Promise.all(
            pages.map(page => attemptFirstAid(threw('notes'), page)),
        )
        state.calls.length = 0
        const release = hold()

        const attempts = pages.map(page =>
            attemptFirstAid(threw('notes'), page),
        )
        await vi.advanceTimersByTimeAsync(0)
        // A page that draws now still sees what goes on
        expect(planFirstAid(threw('notes'), pages[2])).toBe('undo')
        release()

        const outcomes = await Promise.all(attempts)

        expect(outcomes.map(outcome => outcome.kind)).toEqual([
            'undone',
            'undone',
            'undone',
        ])
        expect(state.calls).toEqual(['enable notes true', 'run notes'])
        expect(notes.enabled).toBe(true)
        expect(state.notices.map(notice => notice.title)).toEqual([
            'NOTES was turned off',
            'NOTES is on again',
        ])
    })

    test('is still seen while the plugin starts again', async () => {
        const { attemptFirstAid, planFirstAid } = await load()
        const notes = add('notes')
        const pages = [{}, {}]

        await Promise.all(
            pages.map(page => attemptFirstAid(threw('notes'), page)),
        )

        let release!: () => void
        state.startGate = new Promise<void>(done => {
            release = done
        })

        const first = attemptFirstAid(threw('notes'), pages[0])
        await vi.advanceTimersByTimeAsync(0)
        // On again, but its start is not over
        expect(notes.enabled).toBe(true)
        expect(notes.started).toBe(false)

        expect(planFirstAid(threw('notes'), pages[1])).toBe('undo')
        const second = attemptFirstAid(threw('notes'), pages[1])
        release()

        expect((await first).kind).toBe('undone')
        expect(await second).toEqual(await first)
        expect(state.calls).toEqual([
            'disable notes',
            'enable notes true',
            'run notes',
        ])
    })

    test('tells if the plugin does not turn on again', async () => {
        const { attemptFirstAid, recentAid } = await load()
        const notes = add('notes')
        const page = {}

        const first = await attemptFirstAid(threw('notes'), page)
        state.enableError = new Error('native said no')

        expect(await attemptFirstAid(threw('notes'), page)).toEqual({
            kind: 'none',
        })
        expect(notes.enabled).toBe(false)
        expect(state.toasts).toEqual([
            {
                text: "Couldn't turn the plugin on. native said no",
                kind: 'danger',
            },
        ])
        expect(state.notices).toHaveLength(1)
        // The page still offers to turn the plugin on again
        expect(recentAid()).toBe((first as { aid: unknown }).aid)
    })
})

describe('watchFirstAid', () => {
    /** A page that writes down what it is told to show. */
    const watcher = (changes: { isActing?: boolean; fails?: boolean } = {}) => {
        const shown: unknown[] = []
        return {
            shown,
            redraw() {
                shown.push('redraw')
                if (changes.fails) throw new Error('a page that is gone')
            },
            showWayOut: () => void shown.push('way out'),
            showPage: (outcome?: { kind: string }) =>
                void shown.push(outcome ? `page ${outcome.kind}` : 'page'),
            isActing: () => Boolean(changes.isActing),
        }
    }

    test('draws the page again after its plugin went off', async () => {
        const { watchFirstAid, planFirstAid } = await load()
        const notes = add('notes')
        const page = watcher()

        watchFirstAid(threw('notes'), {}, planFirstAid(threw('notes')), page)
        await vi.advanceTimersByTimeAsync(0)

        expect(notes.enabled).toBe(false)
        // Once, and not once more for the turn off that it waited for
        expect(page.shown).toEqual(['redraw'])
    })

    test('shows the whole page if first aid did nothing', async () => {
        const { watchFirstAid } = await load()
        add('notes')
        state.preferences.turnOffBrokenPlugins = false
        unreadPreferences()()
        const page = watcher()

        // Planned before the switches of the user were read
        watchFirstAid(threw('notes'), {}, 'check', page)
        await vi.advanceTimersByTimeAsync(0)

        expect(page.shown).toEqual(['page none'])
    })

    test('tells the page about first aid that it took back', async () => {
        const { watchFirstAid, attemptFirstAid } = await load()
        const notes = add('notes')
        const where = {}
        const page = watcher()

        await attemptFirstAid(threw('notes'), where)
        watchFirstAid(threw('notes'), where, 'undo', page)
        await vi.advanceTimersByTimeAsync(0)

        expect(notes.enabled).toBe(true)
        expect(page.shown).toEqual(['page undone'])
    })

    test('stops its clocks once first aid is over', async () => {
        const { watchFirstAid, AidPatienceMs } = await load()
        add('notes')
        const page = watcher()

        watchFirstAid(threw('notes'), {}, 'turn-off', page)
        await vi.advanceTimersByTimeAsync(AidPatienceMs * 2)

        expect(page.shown).toEqual(['redraw'])
        expect(vi.getTimerCount()).toBe(0)
    })

    test('leads out of first aid that takes long', async () => {
        const { watchFirstAid, WayOutAfterMs, AidPatienceMs } = await load()
        const notes = add('notes')
        const page = watcher()
        const release = hold()

        watchFirstAid(threw('notes'), {}, 'turn-off', page)

        await vi.advanceTimersByTimeAsync(WayOutAfterMs - 1)
        expect(page.shown).toEqual([])

        await vi.advanceTimersByTimeAsync(1)
        expect(page.shown).toEqual(['way out'])

        await vi.advanceTimersByTimeAsync(AidPatienceMs - WayOutAfterMs)
        expect(page.shown).toEqual(['way out', 'page'])

        // First aid went on meanwhile, and still draws the page again
        release()
        await vi.advanceTimersByTimeAsync(0)
        expect(notes.enabled).toBe(false)
        expect(page.shown).toEqual(['way out', 'page', 'redraw'])
    })

    test('says nothing to a page that is gone', async () => {
        const { watchFirstAid, turnOffPlugin, AidPatienceMs } = await load()
        const notes = add('notes')
        const page = watcher()
        const release = hold()

        const stop = watchFirstAid(threw('notes'), {}, 'turn-off', page)
        stop()
        expect(vi.getTimerCount()).toBe(0)

        release()
        await vi.advanceTimersByTimeAsync(AidPatienceMs)
        // First aid itself went on
        expect(notes.enabled).toBe(false)

        notes.enabled = true
        await turnOffPlugin(notes as never, false)
        expect(page.shown).toEqual([])
    })

    test('draws a page again whose likely cause another page turned off', async () => {
        const { watchFirstAid, turnOffPlugin } = await load()
        add('addon', { needs: ['base'] })
        const base = add('base')
        const other = add('other')
        const pages = [watcher(), watcher(), watcher()]

        // Not sure enough for first aid by itself, so each page shows its button
        watchFirstAid(
            { plugin: 'base', reason: 'called' },
            {},
            undefined,
            pages[0]!,
        )
        watchFirstAid(
            { plugin: 'addon', reason: 'around' },
            {},
            undefined,
            pages[1]!,
        )
        watchFirstAid(
            { plugin: 'other', reason: 'called' },
            {},
            undefined,
            pages[2]!,
        )
        await vi.advanceTimersByTimeAsync(0)
        expect(pages.map(page => page.shown)).toEqual([[], [], []])
        expect(vi.getTimerCount()).toBe(0)

        await turnOffPlugin(base as never, false)
        // The plugin that needs the cause went off with it
        expect(pages.map(page => page.shown)).toEqual([
            ['redraw'],
            ['redraw'],
            [],
        ])

        await turnOffPlugin(other as never, true)
        expect(pages[2]!.shown).toEqual(['redraw'])
    })

    test('leaves the drawing to a button of the page that is at work', async () => {
        const { watchFirstAid, turnOffPlugin } = await load()
        const notes = add('notes')
        const page = watcher({ isActing: true })

        watchFirstAid(
            { plugin: 'notes', reason: 'called' },
            {},
            undefined,
            page,
        )
        await turnOffPlugin(notes as never, false)

        expect(page.shown).toEqual([])
    })

    test('goes on if a page fails to draw again', async () => {
        const { watchFirstAid, turnOffPlugin } = await load()
        const notes = add('notes')
        const broken = watcher({ fails: true })
        const page = watcher()

        watchFirstAid(
            { plugin: 'notes', reason: 'called' },
            {},
            undefined,
            broken,
        )
        watchFirstAid(
            { plugin: 'notes', reason: 'called' },
            {},
            undefined,
            page,
        )

        await expect(
            turnOffPlugin(notes as never, false),
        ).resolves.toMatchObject({ id: 'notes' })
        expect(broken.shown).toEqual(['redraw'])
        expect(page.shown).toEqual(['redraw'])
    })

    test('draws a page again whose plugin went off between its drawing and its first aid', async () => {
        const { watchFirstAid, planFirstAid, attemptFirstAid, recentAidFor } =
            await load()
        const notes = add('notes')
        const where = {}
        const page = watcher()
        const release = hold()

        const first = attemptFirstAid(threw('notes'), {})
        await vi.advanceTimersByTimeAsync(0)
        // Drawn while another page turns the plugin off
        const plan = planFirstAid(threw('notes'), where)
        expect(plan).toBe('turn-off')

        release()
        const outcome = await first
        expect(notes.enabled).toBe(false)

        // Too late to wait for that turn off, and too late to hear of it
        watchFirstAid(threw('notes'), where, plan, page)
        await vi.advanceTimersByTimeAsync(0)

        expect(page.shown).toEqual(['redraw'])
        expect(recentAidFor(where)).toBe((outcome as { aid: unknown }).aid)
        expect(state.calls).toEqual(['disable notes'])
    })

    test('draws a page again whose plugin went off with the cause of another page meanwhile', async () => {
        const { watchFirstAid, planFirstAid, attemptFirstAid } = await load()
        const addon = add('addon', { needs: ['base'] })
        add('base')
        const page = watcher()

        // Drawn with the plugin on, and a try to turn it off
        const plan = planFirstAid(threw('addon'), {})
        expect(plan).toBe('turn-off')

        // Another page was first, with what the plugin needs as its cause
        await attemptFirstAid(threw('base'), {})
        expect(addon.enabled).toBe(false)

        watchFirstAid(threw('addon'), {}, plan, page)
        await vi.advanceTimersByTimeAsync(0)

        expect(page.shown).toEqual(['redraw'])
    })

    test('shows the page if first aid can not be taken back', async () => {
        const { watchFirstAid, attemptFirstAid } = await load()
        const notes = add('notes')
        const where = {}
        const page = watcher()

        await attemptFirstAid(threw('notes'), where)
        state.enableError = new Error('native said no')
        watchFirstAid(threw('notes'), where, 'undo', page)
        await vi.advanceTimersByTimeAsync(0)

        // The plugin is still off, but the page would only break again
        expect(notes.enabled).toBe(false)
        expect(page.shown).toEqual(['page none'])
    })

    test('shows the page if another plugin went off meanwhile', async () => {
        const { watchFirstAid, attemptFirstAid } = await load()
        add('notes')
        add('other')
        const page = watcher()

        // The try of this moment went to another plugin after this page drew
        await attemptFirstAid(threw('other'), {})
        watchFirstAid(threw('notes'), {}, 'turn-off', page)
        await vi.advanceTimersByTimeAsync(0)

        expect(page.shown).toEqual(['page none'])
    })
})

describe('tellWhoWaits', () => {
    test('names the plugins that wait for the next start', async () => {
        const { tellWhoWaits } = await load()

        tellWhoWaits([])
        expect(state.toasts).toEqual([])

        tellWhoWaits(['NOTES', 'BASE'])
        expect(state.toasts).toEqual([
            {
                text: 'On again, and runs when the app starts the next time: NOTES, BASE',
            },
        ])
    })
})

describe('plugins that first aid leaves alone', () => {
    test('turns a plugin off by itself once in a run of the app', async () => {
        const { attemptFirstAid, planFirstAid } = await load()
        const notes = add('notes')

        expect((await attemptFirstAid(threw('notes'), {})).kind).toBe(
            'turned-off',
        )
        // On again from the list of the plugins, so first aid heard nothing of it
        notes.enabled = true
        notes.started = true
        state.calls.length = 0
        vi.advanceTimersByTime(AidWindowMs * 3)

        expect(planFirstAid(threw('notes'), {})).toBeUndefined()
        expect(await attemptFirstAid(threw('notes'), {})).toEqual({
            kind: 'none',
        })
        expect(notes.enabled).toBe(true)
        expect(state.calls).toEqual([])
    })

    test('leaves a plugin alone that the user turned on again from the notice', async () => {
        const { attemptFirstAid } = await load()
        const notes = add('notes')

        await attemptFirstAid(threw('notes'), {})
        state.notices[0]!.buttons![0]!.onPress!()
        await vi.runAllTimersAsync()
        expect(notes.enabled).toBe(true)
        state.calls.length = 0
        vi.advanceTimersByTime(AidWindowMs * 3)

        expect(await attemptFirstAid(threw('notes'), {})).toEqual({
            kind: 'none',
        })
        expect(notes.enabled).toBe(true)
        expect(state.calls).toEqual([])
    })

    test('leaves a plugin alone that the user turned off and on again from the error page', async () => {
        const { attemptFirstAid, planFirstAid, turnOffPlugin, turnOnAgain } =
            await load()
        const notes = add('notes')

        await turnOnAgain(await turnOffPlugin(notes as never, false))
        state.calls.length = 0
        vi.advanceTimersByTime(AidWindowMs * 3)

        expect(planFirstAid(threw('notes'), {})).toBeUndefined()
        expect(await attemptFirstAid(threw('notes'), {})).toEqual({
            kind: 'none',
        })
        expect(notes.enabled).toBe(true)
        expect(state.calls).toEqual([])
    })

    test('still helps once with a plugin that only the user turned off before', async () => {
        const { attemptFirstAid, turnOffPlugin } = await load()
        const notes = add('notes')

        await turnOffPlugin(notes as never, false)
        // On again from the list of the plugins
        notes.enabled = true
        notes.started = true

        expect((await attemptFirstAid(threw('notes'), {})).kind).toBe(
            'turned-off',
        )
        expect(notes.enabled).toBe(false)
    })

    test('still joins a turn off of such a plugin that the user asked for', async () => {
        const { attemptFirstAid, planFirstAid, turnOffPlugin } = await load()
        const notes = add('notes')

        await attemptFirstAid(threw('notes'), {})
        notes.enabled = true
        notes.started = true
        vi.advanceTimersByTime(AidWindowMs)
        const release = hold()

        const asked = turnOffPlugin(notes as never, false)
        await vi.advanceTimersByTimeAsync(0)
        expect(planFirstAid(threw('notes'), {})).toBe('turn-off')
        const attempt = attemptFirstAid(threw('notes'), {})
        release()

        expect(await attempt).toEqual({ kind: 'turned-off', aid: await asked })
        expect(notes.enabled).toBe(false)
    })
})

describe('a plugin that fails to start again', () => {
    const FailedText = 'Failed to start, so it stays off: NOTES'

    test('is not called on again', async () => {
        for (const failsToStart of [true, 'early'] as const) {
            const { turnOffPlugin, turnOnAgain, recentAid } = await load()
            const notes = add('notes')

            const aid = await turnOffPlugin(notes as never, true)
            notes.failsToStart = failsToStart

            await expect(turnOnAgain(aid)).rejects.toThrow(FailedText)
            expect(notes.enabled).toBe(false)
            // Still off, so the first aid stands
            expect(recentAid()).toBe(aid)
        }
    })

    test('is told from the notice', async () => {
        const { turnOffPlugin } = await load()
        const notes = add('notes')

        await turnOffPlugin(notes as never, true)
        notes.failsToStart = true
        state.notices[0]!.buttons![0]!.onPress!()
        await vi.runAllTimersAsync()

        expect(state.toasts).toEqual([
            {
                text: `Couldn't turn the plugin on. ${FailedText}`,
                kind: 'danger',
            },
        ])
    })

    test('is told to a page that broke again', async () => {
        const { attemptFirstAid, recentAid } = await load()
        const notes = add('notes')
        const page = {}

        const first = await attemptFirstAid(threw('notes'), page)
        notes.failsToStart = true

        expect(await attemptFirstAid(threw('notes'), page)).toEqual({
            kind: 'none',
        })
        expect(state.toasts).toEqual([
            {
                text: `Couldn't turn the plugin on. ${FailedText}`,
                kind: 'danger',
            },
        ])
        // No word that the plugin is on again
        expect(state.notices).toHaveLength(1)
        expect(recentAid()).toBe((first as { aid: unknown }).aid)
    })

    test('keeps the plugins off that need it', async () => {
        const { turnOffPlugin, turnOnAgain } = await load()
        const addon = add('addon', { needs: ['notes'] })
        const far = add('far', { needs: ['addon'] })
        const notes = add('notes')

        const aid = await turnOffPlugin(notes as never, true)
        notes.failsToStart = true
        state.calls.length = 0

        await expect(turnOnAgain(aid)).rejects.toThrow(
            `${FailedText}, ADDON, FAR`,
        )
        // Turning them on would turn the plugin on with them
        expect(state.calls).toEqual(['enable notes true', 'run notes'])
        expect([notes, addon, far].map(plugin => plugin.enabled)).toEqual([
            false,
            false,
            false,
        ])
    })

    test('is told if it is not the cause, which is on again', async () => {
        const { turnOffPlugin, turnOnAgain, recentAid } = await load()
        const addon = add('addon', { needs: ['notes'] })
        const user = add('user', { uses: ['addon'], needs: ['notes'] })
        const notes = add('notes')

        const aid = await turnOffPlugin(notes as never, true)
        addon.failsToStart = true

        expect(await turnOnAgain(aid)).toEqual([])
        expect(state.toasts).toEqual([
            { text: 'Failed to start, so it stays off: ADDON', kind: 'danger' },
        ])
        // What only uses the plugin that failed runs without it
        expect([notes, addon, user].map(plugin => plugin.enabled)).toEqual([
            true,
            false,
            true,
        ])
        expect(recentAid()).toBeUndefined()
    })
})

describe('plugins that need or use each other', () => {
    test('turns them on again each after what it needs', async () => {
        const { turnOffPlugin, turnOnAgain } = await load()
        add('top', { needs: ['middle'] })
        const middle = add('middle', { needs: ['base'] })
        const base = add('base')

        const aid = await turnOffPlugin(base as never, false)
        expect(aid.turnedOff.map(entry => entry.id)).toEqual([
            'base',
            'middle',
            'top',
        ])
        state.calls.length = 0

        await turnOnAgain(aid)

        // None goes on as what another one needs, which would lose how the user had it
        expect(state.calls).toEqual([
            'enable base true',
            'run base',
            'enable middle true',
            'run middle',
            'enable top true',
            'run top',
        ])
        expect(middle.requiredByUser).toBe(true)
    })

    test('puts a plugin after everything that it needs', async () => {
        const { turnOffPlugin } = await load()
        add('both', { needs: ['left', 'right'] })
        add('left', { needs: ['base'] })
        add('right', { needs: ['base'] })
        const base = add('base')

        const aid = await turnOffPlugin(base as never, false)

        expect(aid.turnedOff.map(entry => entry.id)).toEqual([
            'base',
            'left',
            'right',
            'both',
        ])
    })

    test('ends for plugins that need each other in a circle', async () => {
        const { turnOffPlugin } = await load()
        add('one', { needs: ['two', 'base'] })
        add('two', { needs: ['one'] })
        const base = add('base')

        const aid = await turnOffPlugin(base as never, false)

        expect(aid.turnedOff.map(entry => entry.id)).toEqual([
            'base',
            'one',
            'two',
        ])
    })

    test('does not list a plugin that went off by itself meanwhile', async () => {
        const { turnOffPlugin } = await load()
        const notes = add('notes')
        const other = add('other')
        const release = hold()

        const work = turnOffPlugin(notes as never, false)
        await vi.advanceTimersByTimeAsync(0)
        other.enabled = false
        other.started = false
        release()

        expect((await work).turnedOff).toEqual([
            { id: 'notes', requiredByUser: true },
        ])
    })

    test('does not list a plugin that is gone or stayed on', async () => {
        const { turnOffPlugin } = await load()
        add('gone', { needs: ['base'] })
        add('stays', { needs: ['base'], staysOn: true })
        add('addon', { needs: ['base'] })
        const base = add('base')
        const release = hold()

        const work = turnOffPlugin(base as never, false)
        await vi.advanceTimersByTimeAsync(0)
        state.plugins.delete('gone')
        release()

        expect((await work).turnedOff.map(entry => entry.id)).toEqual([
            'base',
            'addon',
        ])
    })

    test('tells the user if more went off than they asked for', async () => {
        const { turnOffPlugin } = await load()
        add('addon', { needs: ['base'] })
        const base = add('base')

        await turnOffPlugin(base as never, false)
        expect(state.notices).toEqual([])
        expect(state.toasts).toEqual([
            { text: 'One plugin that needs it is off too.' },
        ])

        add('addon-a', { needs: ['notes'] })
        add('addon-b', { needs: ['notes'] })
        await turnOffPlugin(add('notes') as never, false)
        expect(state.toasts[1]).toEqual({
            text: '2 plugins that need it are off too.',
        })
    })

    test('starts again the plugins that only use what went off', async () => {
        const { turnOffPlugin } = await load()
        const helper = add('helper', { uses: ['base'] })
        const base = add('base')

        const aid = await turnOffPlugin(base as never, false)

        // The plugin system stops them with the plugin, but leaves them on
        expect(state.calls).toEqual(['disable base', 'run helper'])
        expect(helper).toMatchObject({ enabled: true, started: true })
        expect([...helper.linked]).toEqual([])
        expect(aid.turnedOff).toEqual([{ id: 'base', requiredByUser: true }])
        expect(aid.restarted).toEqual(['helper'])
    })

    test('starts again what needs a plugin that stopped that way', async () => {
        const { turnOffPlugin } = await load()
        const panel = add('panel', { needs: ['helper'] })
        const helper = add('helper', { uses: ['base'] })
        const base = add('base')

        const aid = await turnOffPlugin(base as never, false)

        expect([panel, helper].map(plugin => plugin.started)).toEqual([
            true,
            true,
        ])
        expect([panel, helper].map(plugin => plugin.enabled)).toEqual([
            true,
            true,
        ])
        expect([...aid.restarted].sort()).toEqual(['helper', 'panel'])
    })

    test('does not count a plugin that only starts again with the app', async () => {
        const { turnOffPlugin, turnOnAgain } = await load()
        const helper = add('helper', { uses: ['base'], failsToRun: true })
        const base = add('base')

        const aid = await turnOffPlugin(base as never, false)

        expect(helper).toMatchObject({ enabled: true, started: false })
        expect(aid.restarted).toEqual([])

        state.calls.length = 0
        await turnOnAgain(aid)
        expect(state.calls).toEqual(['enable base true', 'run base'])
    })

    test('does not start a plugin again that is gone', async () => {
        const { turnOffPlugin } = await load()
        const gone = add('gone', { uses: ['base'] })
        const base = add('base')
        const release = hold()

        const work = turnOffPlugin(base as never, false)
        await vi.advanceTimersByTimeAsync(0)
        // Removed by the user meanwhile, which stops it
        gone.started = false
        state.plugins.delete('gone')
        release()

        expect((await work).restarted).toEqual([])
        expect(state.calls).toEqual(['disable base'])
    })

    test('does not start them over for a plugin that only waits for the next start', async () => {
        const { turnOffPlugin, turnOnAgain } = await load()
        const helper = add('helper', { uses: ['base'] })
        const base = add('base')

        const aid = await turnOffPlugin(base as never, false)
        expect(aid.restarted).toEqual(['helper'])
        base.failsToRun = true
        state.calls.length = 0

        expect(await turnOnAgain(aid)).toEqual(['BASE'])
        // Nothing to take up yet
        expect(state.calls).toEqual(['enable base true', 'run base'])
        expect(helper.started).toBe(true)
    })

    test('counts the plugin as on again if the others can not take it up', async () => {
        const { turnOffPlugin, turnOnAgain, recentAid } = await load()
        add('helper', { uses: ['base'] })
        const base = add('base')

        const aid = await turnOffPlugin(base as never, false)
        state.relinkError = new Error('No metadata')

        expect(await turnOnAgain(aid)).toEqual([])
        expect(base).toMatchObject({ enabled: true, started: true })
        expect(recentAid()).toBeUndefined()
    })

    test('lets them take the plugin up again when it is on again', async () => {
        const { turnOffPlugin, turnOnAgain } = await load()
        const helper = add('helper', { uses: ['base'] })
        const base = add('base')

        const aid = await turnOffPlugin(base as never, false)
        state.calls.length = 0

        expect(await turnOnAgain(aid)).toEqual([])
        expect(state.calls).toEqual([
            'enable base true',
            'run base',
            'stop helper',
            'run helper',
        ])
        expect(helper.started).toBe(true)
        expect([...helper.linked]).toEqual(['base'])
    })

    test('leaves a plugin alone that ran without the plugin before', async () => {
        const { turnOffPlugin, turnOnAgain } = await load()
        const helper = add('helper', { uses: ['base'] })
        const base = add('base')
        // Started while the plugin was off, so it never took it up
        helper.linked.clear()

        const aid = await turnOffPlugin(base as never, false)
        expect(aid.restarted).toEqual([])
        state.calls.length = 0

        await turnOnAgain(aid)
        expect(state.calls).toEqual(['enable base true', 'run base'])
    })

    test('starts everything again if the turn off fails halfway', async () => {
        const { turnOffPlugin, recentAid } = await load()
        const helper = add('helper', { uses: ['base'] })
        const base = add('base')
        state.disableError = new Error('native said no')
        state.disableFailsLate = true

        await expect(turnOffPlugin(base as never, false)).rejects.toThrow(
            'native said no',
        )

        expect(state.calls).toEqual(['disable base', 'run helper', 'run base'])
        expect(base).toMatchObject({ enabled: true, started: true })
        expect(helper).toMatchObject({ enabled: true, started: true })
        expect(recentAid()).toBeUndefined()
    })
})
