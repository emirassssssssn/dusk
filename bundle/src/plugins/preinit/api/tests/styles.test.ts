import { afterEach, describe, expect, test, vi } from 'vitest'
import type { InitPluginApi } from '@duskcord/plugins/types'

vi.mock('@duskcord/modules/native/fs', () => ({
    getConstants: () => ({ files: '/files' }),
    existsSync: () => false,
    readFileSync: () => '',
    writeFile: async () => {},
}))
vi.mock('~/styles/store', () => import('../../../../styles/store'))
vi.mock('~/styles/labels', () => import('../../../../styles/labels'))

const { getActiveRules, setStyles, stylesStore } = await import(
    '../../../../styles/store'
)
const Styles = await import('../styles')

interface FakePlugin {
    manifest: { id: string; name: string }
    api: Record<string, any> & { cleanup(...fns: (() => unknown)[]): void }
    warnings: unknown[][]
    cleanups: (() => unknown)[]
    stop(): void
}

const plugins: FakePlugin[] = []

function createPlugin(id: string, name = id): FakePlugin {
    const cleanups: (() => unknown)[] = []
    const warnings: unknown[][] = []
    const plugin: FakePlugin = {
        manifest: { id, name },
        api: {
            cleanup: (...fns) => void cleanups.push(...fns),
            logger: { warn: (...args: unknown[]) => void warnings.push(args) },
        },
        warnings,
        cleanups,
        stop() {
            for (const cleanup of cleanups.splice(0)) cleanup()
        },
    }
    plugins.push(plugin)
    decorate(plugin)
    return plugin
}

let decorator: ((plugin: FakePlugin) => void) | undefined
Styles.init({
    decorate(given: unknown) {
        decorator = given as typeof decorator
    },
} as unknown as InitPluginApi)
const decorate = (plugin: FakePlugin) => decorator!(plugin)

const selectors = () => getActiveRules().map(rule => rule.selector.text)

afterEach(() => {
    for (const plugin of plugins.splice(0)) plugin.stop()
    stylesStore.setState({ extra: [] })
    setStyles({ sheet: '' })
})

describe('styles of a plugin', () => {
    test('apply under its name, and go away when it stops', () => {
        const plugin = createPlugin('plugin.a', 'Plugin A')
        plugin.api.styles.add('A { margin: 1 }')

        expect(stylesStore.getState().extra).toMatchObject([
            { id: 'plugin.a/', name: 'Plugin A' },
        ])
        expect(selectors()).toStrictEqual(['A'])

        plugin.stop()
        expect(stylesStore.getState().extra).toStrictEqual([])
    })

    test('a key keeps sheets apart, and the same key replaces', () => {
        const plugin = createPlugin('plugin.a')
        plugin.api.styles.add('A { margin: 1 }')
        plugin.api.styles.add('B { margin: 2 }', 'second')
        plugin.api.styles.add('C { margin: 3 }', 'second')

        expect(selectors()).toStrictEqual(['A', 'C'])

        plugin.api.styles.remove('second')
        expect(selectors()).toStrictEqual(['A'])
        plugin.api.styles.remove()
        expect(selectors()).toStrictEqual([])
    })

    test('the function that add returns removes only those rules', () => {
        const plugin = createPlugin('plugin.a')
        const removeOld = plugin.api.styles.add('A { margin: 1 }')
        const removeNew = plugin.api.styles.add('B { margin: 2 }')

        removeOld()
        expect(selectors()).toStrictEqual(['B'])
        removeNew()
        expect(selectors()).toStrictEqual([])
    })

    test('two plugins can use the same key', () => {
        const a = createPlugin('plugin.a')
        const b = createPlugin('plugin.b')
        a.api.styles.add('A { margin: 1 }', 'main')
        b.api.styles.add('B { margin: 2 }', 'main')

        expect(selectors()).toStrictEqual(['A', 'B'])
        a.stop()
        expect(selectors()).toStrictEqual(['B'])
    })

    test("the user's rules come last, so they win a tie", () => {
        const plugin = createPlugin('plugin.a')
        plugin.api.styles.add('A { margin: 1 }')
        setStyles({ sheet: 'A { margin: 2 }' })

        const own = stylesStore.getState().compiled.rules[0]!
        const rules = getActiveRules()
        expect(rules.map(rule => rule.order)).toStrictEqual([0, 1])
        expect(rules[1]!.declarations).toStrictEqual(own.declarations)
    })

    test('problems in the rules go to the plugin log', () => {
        const plugin = createPlugin('plugin.a')
        plugin.api.styles.add('A { colr: red; margin: 1 }', 'main')

        expect(plugin.warnings).toHaveLength(1)
        expect(String(plugin.warnings[0]![0])).toBe(
            'Problems in the styles "main":\nLine 1, column 5: There is no property colr. Did you mean color?',
        )
        // The rest of the rules still apply
        expect(selectors()).toStrictEqual(['A'])
    })

    test('no log without problems', () => {
        const plugin = createPlugin('plugin.a')
        plugin.api.styles.add('A { margin: 1 }')
        expect(plugin.warnings).toStrictEqual([])
    })

    test('one cleanup for all sheets, however often the plugin adds', () => {
        const plugin = createPlugin('plugin.a')
        for (let count = 0; count < 20; count++)
            plugin.api.styles.add(`A { margin: ${count} }`, `key${count % 3}`)

        expect(plugin.cleanups).toHaveLength(1)
        expect(stylesStore.getState().extra).toHaveLength(3)
        plugin.stop()
        expect(stylesStore.getState().extra).toStrictEqual([])
    })

    test('rules added after the plugin stopped stay out, and the log says so', () => {
        const plugin = createPlugin('plugin.a')
        const { styles } = plugin.api
        plugin.stop()

        const remove = styles.add('A { margin: 1 }', 'late')
        expect(stylesStore.getState().extra).toStrictEqual([])
        expect(String(plugin.warnings[0]![0])).toContain(
            'after the plugin stopped',
        )
        expect(() => remove()).not.toThrow()
    })

    test('stopping takes away only the sheets of the plugin itself', () => {
        const a = createPlugin('a')
        const ab = createPlugin('a/b')
        a.api.styles.add('A { margin: 1 }', 'x')
        ab.api.styles.add('B { margin: 2 }')

        a.stop()
        expect(
            stylesStore.getState().extra.map(sheet => sheet.id),
        ).toStrictEqual(['a/b/'])
    })
})
