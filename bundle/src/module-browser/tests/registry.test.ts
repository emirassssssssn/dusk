import { describe, expect, test, vi } from 'vitest'
import { fakeSources } from './fakes'

// The tests have no `~` paths
vi.mock('~/console/text', () => import('../../console/text'))
vi.mock('~/inspector/fiber', () => import('../../inspector/fiber'))

const { createModuleRegistry } = await import('../registry')

function Button() {}
function Avatar() {}
function Card() {}

function setup() {
    const fake = fakeSources(
        [
            {
                id: 10,
                path: 'modules/chat/Composer.tsx',
                exports: { default: Button, helper: 1 },
                imports: [20, 30, 30, null, 10],
            },
            { id: 20, state: 'waiting', imports: [30] },
            {
                id: 30,
                path: 'design/Components.tsx',
                state: 'failed',
                error: new Error('broke'),
            },
            { id: 40, state: 'loading', imports: [10] },
            { id: 5, exports: Avatar },
            { id: 6, exports: { default: { Card } } },
        ],
        [6],
    )
    return { ...fake, registry: createModuleRegistry(fake.sources) }
}

describe('the module registry', () => {
    test('reads the state of each module', () => {
        const { registry } = setup()
        expect([10, 20, 30, 40].map(id => registry.stateOf(id))).toEqual([
            'loaded',
            'waiting',
            'failed',
            'loading',
        ])
        expect(registry.info(10)).toEqual({
            id: 10,
            path: 'modules/chat/Composer.tsx',
            state: 'loaded',
        })
        expect(registry.info(99)).toBeUndefined()
    })

    test("lists Discord's own files by path first, then the rest by ID", () => {
        const { registry } = setup()
        expect(registry.list().map(({ id }) => id)).toEqual([
            30, 10, 5, 6, 20, 40,
        ])
    })

    test('counts the modules of each state', () => {
        expect(setup().registry.counts()).toEqual({
            all: 6,
            loaded: 3,
            loading: 1,
            failed: 1,
            waiting: 1,
        })
    })

    test('lists imports once each, without holes or the module itself', () => {
        const { registry } = setup()
        expect(registry.dependenciesOf(10)).toEqual([20, 30])
        expect(registry.dependenciesOf(99)).toEqual([])
    })

    test('lists what uses a module, and follows the table as it grows', () => {
        const { registry, dependencies, modules } = setup()
        expect(registry.dependentsOf(30)).toEqual([10, 20])
        expect(registry.dependentsOf(10)).toEqual([40])

        modules.set(50, { flags: 0 })
        dependencies.set(50, [30])
        expect(registry.dependentsOf(30)).toEqual([10, 20, 50])
    })

    test('follows paths that come in later', () => {
        const { registry, paths } = setup()
        expect(registry.pathOf(5)).toBeUndefined()
        paths.set('modules/avatars/Avatar.tsx', 5)
        expect(registry.pathOf(5)).toBe('modules/avatars/Avatar.tsx')
    })

    test('gives the exports of loaded modules only, and errors of failed ones', () => {
        const { registry } = setup()
        expect(registry.exportsOf(5)).toBe(Avatar)
        expect(registry.exportsOf(20)).toBeUndefined()
        expect(registry.exportsOf(30)).toBeUndefined()
        expect(String(registry.errorOf(30))).toBe('Error: broke')
    })

    test('knows which modules the finders skip', () => {
        const { registry } = setup()
        expect(registry.isSkipped(6)).toBe(true)
        expect(registry.isSkipped(5)).toBe(false)
        expect([...registry.loadedIds()]).toEqual([10, 5])
    })
})

describe('findOwner', () => {
    test('finds the module that exports a value, and the member that holds it', () => {
        const { registry } = setup()
        expect(registry.findOwner(Button)).toEqual({
            id: 10,
            path: 'modules/chat/Composer.tsx',
            key: 'default',
        })
        expect(registry.findOwner(Avatar)).toEqual({
            id: 5,
            path: undefined,
            key: '',
        })
    })

    test('looks into the default export, but not in skipped modules', () => {
        const fake = fakeSources([{ id: 1, exports: { default: { Card } } }])
        expect(createModuleRegistry(fake.sources).findOwner(Card)).toEqual({
            id: 1,
            path: undefined,
            key: 'default.Card',
        })
        expect(setup().registry.findOwner(Card)).toBeUndefined()
    })

    test('finds nothing for plain values and unknown parts', () => {
        const { registry } = setup()
        expect(registry.findOwner('RCTView')).toBeUndefined()
        expect(registry.findOwner(null)).toBeUndefined()
        expect(registry.findOwner(function Unknown() {})).toBeUndefined()
    })

    test('runs no getter, and remembers what it found', () => {
        const read = vi.fn(() => Card)
        const exports = {}
        Object.defineProperty(exports, 'Card', { enumerable: true, get: read })
        const fake = fakeSources([
            { id: 1, exports },
            { id: 2, exports: { Button } },
        ])
        const registry = createModuleRegistry(fake.sources)

        expect(registry.findOwner(Card)).toBeUndefined()
        expect(read).not.toHaveBeenCalled()

        expect(registry.findOwner(Button)?.id).toBe(2)
        fake.loaded.delete(2)
        expect(registry.findOwner(Button)?.id).toBe(2)
    })
})
