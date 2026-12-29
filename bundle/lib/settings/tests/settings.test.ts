import process from 'node:process'
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    expectTypeOf,
    test,
    vi,
} from 'vitest'
import { checkListItem, layoutOf, stepNumber } from '../src/layout'
import {
    coerceValue,
    defineSettings,
    field,
    getDefaults,
    getFields,
    readValues,
} from '../src/schema'
import { createSettingsStore, SaveDelayMs } from '../src/store'
import type { ChosenFile } from '../src/file'
import type { SettingsValues } from '../src/schema'
import type { SettingsBackend } from '../src/store'

const schema = defineSettings({
    general: field.section('General'),
    isLoud: field.toggle({ label: 'Loud', default: false }),
    name: field.text({ label: 'Name', default: 'me', maxLength: 5 }),
    count: field.number({ label: 'Count', default: 3, min: 0, max: 10 }),
    volume: field.slider({
        label: 'Volume',
        default: 50,
        min: 0,
        max: 100,
        step: 5,
    }),
    mode: field.select({
        label: 'Mode',
        default: 'a',
        options: [
            { value: 'a', label: 'A' },
            { value: 'b', label: 'B' },
        ],
    }),
    tags: field.multiSelect({
        label: 'Tags',
        default: ['x'],
        options: [
            { value: 'x', label: 'X' },
            { value: 'y', label: 'Y' },
            { value: 'z', label: 'Z' },
        ],
    }),
    color: field.color({ label: 'Color', default: '#5865f2' }),
    words: field.list({ label: 'Words', default: [], maxItems: 3 }),
    more: field.page({
        title: 'More',
        items: {
            isDeep: field.toggle({ label: 'Deep', default: true }),
            hint: field.note('Only a text'),
        },
    }),
    clear: field.button({ label: 'Clear', onPress() {} }),
})

const fields = getFields(schema)

describe('schema', () => {
    test('the values have the types of their settings', () => {
        type Values = SettingsValues<typeof schema>

        expectTypeOf<Values>().toEqualTypeOf<{
            isLoud: boolean
            name: string
            count: number
            volume: number
            mode: 'a' | 'b'
            tags: ('x' | 'y' | 'z')[]
            color: string
            words: string[]
            isDeep: boolean
        }>()
    })

    test('finds every setting with a value, also inside pages', () => {
        expect([...fields.keys()]).toEqual([
            'isLoud',
            'name',
            'count',
            'volume',
            'mode',
            'tags',
            'color',
            'words',
            'isDeep',
        ])
    })

    test('gives each call its own default lists', () => {
        const first = getDefaults(fields)
        const second = getDefaults(fields)

        expect(first).toEqual(second)
        expect(first.words).not.toBe(second.words)
        expect(first.tags).not.toBe(schema.tags.default)
    })

    test('refuses the same key twice', () => {
        expect(() =>
            defineSettings({
                isOn: field.toggle({ label: 'On', default: true }),
                page: field.page({
                    title: 'Page',
                    items: {
                        isOn: field.toggle({ label: 'Again', default: true }),
                    },
                }),
            }),
        ).toThrow('isOn')
    })

    test('refuses a default that the setting cannot hold', () => {
        expect(() =>
            defineSettings({
                volume: field.slider({
                    label: 'Volume',
                    default: 150,
                    min: 0,
                    max: 100,
                }),
            }),
        ).toThrow('volume')

        expect(() =>
            defineSettings({
                color: field.color({ label: 'Color', default: 'red' }),
            }),
        ).toThrow('color')
    })

    test.each([
        ['isLoud', true, true],
        ['isLoud', 'yes', undefined],
        ['name', 'abcdefgh', 'abcde'],
        ['name', 5, undefined],
        ['count', 99, 10],
        ['count', -1, 0],
        ['count', Number.NaN, undefined],
        ['count', '3', undefined],
        ['volume', 52, 50],
        ['volume', 53, 55],
        ['volume', 1000, 100],
        ['mode', 'b', 'b'],
        ['mode', 'c', undefined],
        ['tags', ['z', 'x', 'nope', 'x'], ['x', 'z']],
        ['tags', 'x', undefined],
        ['color', '#AABBCC', '#aabbcc'],
        ['color', '#aabbccdd', '#aabbccdd'],
        ['color', '#abc', undefined],
        ['words', [' a ', 'a', '', 5, 'b', 'c', 'd'], ['a', 'b', 'c']],
        ['words', 'a', undefined],
    ])('%s takes %j as %j', (key, given, expected) => {
        expect(coerceValue(fields.get(key)!, given)).toEqual(expected)
    })

    test('a slider keeps fractions clean', () => {
        const slider = field.slider({
            label: 'Speed',
            default: 1,
            min: 0.5,
            max: 2,
            step: 0.1,
        })

        expect(coerceValue(slider, 0.7000000001)).toBe(0.7)
        expect(coerceValue(slider, 1.26)).toBe(1.3)
    })

    test('reads saved values, and keeps the default where one is wrong', () => {
        const values = readValues(fields, {
            isLoud: true,
            count: 'three',
            mode: 'gone',
            words: ['a'],
            unknown: 1,
        })

        expect(values).toEqual({
            ...getDefaults(fields),
            isLoud: true,
            words: ['a'],
        })
        expect(readValues(fields, null)).toEqual(getDefaults(fields))
        expect(readValues(fields, 'text')).toEqual(getDefaults(fields))
    })
})

describe('store', () => {
    beforeEach(() => void vi.useFakeTimers())
    afterEach(() => void vi.useRealTimers())

    function backendWith(saved?: unknown) {
        const save = vi.fn()
        let finish!: () => void
        const loaded = new Promise<unknown>(resolve => {
            finish = () => resolve(saved)
        })
        const backend: SettingsBackend = { load: () => loaded, save }

        return { backend, save, finish }
    }

    test('starts with the defaults, then takes over what was saved', async () => {
        const { backend, finish } = backendWith({ count: 7 })
        const store = createSettingsStore(schema, backend)
        const listener = vi.fn()
        store.subscribe(listener)

        expect(store.isLoaded).toBe(false)
        expect(store.get('count')).toBe(3)

        finish()
        await store.whenLoaded()

        expect(store.isLoaded).toBe(true)
        expect(store.get('count')).toBe(7)
        expect(listener).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ count: 7 }),
            ['count'],
        )
    })

    test('a value changed before the read keeps its new value', async () => {
        const { backend, finish, save } = backendWith({
            count: 7,
            isLoud: true,
        })
        const store = createSettingsStore(schema, backend)

        store.set('count', 1)
        vi.advanceTimersByTime(SaveDelayMs)
        expect(save).not.toHaveBeenCalled()

        finish()
        await store.whenLoaded()
        await Promise.resolve()

        expect(store.get('count')).toBe(1)
        expect(store.get('isLoud')).toBe(true)
        expect(save).toHaveBeenCalledExactlyOnceWith({ count: 1, isLoud: true })
    })

    test('works without saved values when the read fails', async () => {
        const store = createSettingsStore(schema, {
            load: () => Promise.reject(new Error('no file')),
            save: vi.fn(),
        })

        await store.whenLoaded()
        expect(store.isLoaded).toBe(true)
        expect(store.get('name')).toBe('me')
    })

    test('saves once after changes that follow each other', async () => {
        const { backend, finish, save } = backendWith()
        const store = createSettingsStore(schema, backend)
        finish()
        await store.whenLoaded()

        store.set('volume', 10)
        store.set('volume', 20)
        store.set('isLoud', true)
        expect(save).not.toHaveBeenCalled()

        vi.advanceTimersByTime(SaveDelayMs)
        expect(save).toHaveBeenCalledExactlyOnceWith({
            volume: 20,
            isLoud: true,
        })
    })

    test('saves only what differs from the defaults', async () => {
        const { backend, finish, save } = backendWith({ count: 7 })
        const store = createSettingsStore(schema, backend)
        finish()
        await store.whenLoaded()

        store.set('count', 3)
        store.flush()

        expect(save).toHaveBeenCalledExactlyOnceWith({})
    })

    test('flush saves now, and only if something waits', async () => {
        const { backend, finish, save } = backendWith()
        const store = createSettingsStore(schema, backend)
        finish()
        await store.whenLoaded()

        store.flush()
        expect(save).not.toHaveBeenCalled()

        store.set('name', 'you')
        store.flush()
        vi.advanceTimersByTime(SaveDelayMs)
        expect(save).toHaveBeenCalledTimes(1)
    })

    test('keeps the same values object until something changes', () => {
        const store = createSettingsStore(schema)
        const before = store.getAll()

        store.set('count', 3)
        expect(store.getAll()).toBe(before)

        store.set('count', 4)
        expect(store.getAll()).not.toBe(before)
        expect(before.count).toBe(3)
    })

    test('puts a value into the form that its setting holds', () => {
        const store = createSettingsStore(schema)

        store.set('volume', 52)
        store.set('name', 'abcdefgh')
        store.set('color', '#FFFFFF')

        expect(store.getAll()).toMatchObject({
            volume: 50,
            name: 'abcde',
            color: '#ffffff',
        })
    })

    test('refuses unknown keys and wrong values', () => {
        const store = createSettingsStore(schema)

        expect(() => store.get('nope' as 'count')).toThrow('nope')
        expect(() => store.set('nope' as 'count', 1)).toThrow('nope')
        expect(() => store.set('count', 'x' as unknown as number)).toThrow(
            TypeError,
        )
        expect(() => store.set('mode', 'c' as 'a')).toThrow(TypeError)
        expect(store.get('count')).toBe(3)
    })

    test('setAll changes several values with one call of the listeners', () => {
        const store = createSettingsStore(schema)
        const listener = vi.fn()
        store.subscribe(listener)

        store.setAll({ count: 5, isLoud: true, name: 'me' })

        expect(listener).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ count: 5, isLoud: true }),
            ['count', 'isLoud'],
        )
    })

    test('setAll changes nothing if one value is wrong', () => {
        const store = createSettingsStore(schema)

        expect(() => store.setAll({ count: 5, mode: 'c' as 'a' })).toThrow(
            TypeError,
        )
        expect(store.get('count')).toBe(3)
    })

    test('onChange hears of its own value only', () => {
        const store = createSettingsStore(schema)
        const listener = vi.fn()
        const stop = store.onChange('count', listener)

        store.set('isLoud', true)
        expect(listener).not.toHaveBeenCalled()

        store.set('count', 9)
        expect(listener).toHaveBeenCalledExactlyOnceWith(
            9,
            expect.objectContaining({ count: 9 }),
        )

        stop()
        store.set('count', 8)
        expect(listener).toHaveBeenCalledTimes(1)
    })

    test('a listener that throws does not stop the others', () => {
        const store = createSettingsStore(schema)
        const listener = vi.fn()
        store.subscribe(() => {
            throw new Error('broken')
        })
        store.subscribe(listener)

        expect(() => store.set('count', 9)).not.toThrow()
        expect(listener).toHaveBeenCalledTimes(1)
    })

    test('reset puts one value or all of them back', () => {
        const store = createSettingsStore(schema)
        store.setAll({ count: 9, isLoud: true, words: ['a'] })

        store.reset('count')
        expect(store.getAll()).toMatchObject({ count: 3, isLoud: true })

        store.reset()
        expect(store.getAll()).toEqual(getDefaults(fields))
        expect(store.get('words')).not.toBe(schema.words.default)
    })

    test('hooks say what they wait for before React is there', () => {
        const store = createSettingsStore(schema)
        expect(() => store.use('count')).toThrow('init stage')
    })
})

describe('layout', () => {
    const defaults = getDefaults(fields)

    test('rows that follow each other make one group with the title of their section', () => {
        const blocks = layoutOf(
            {
                general: field.section('General', { description: 'About' }),
                isOn: field.toggle({ label: 'On', default: true }),
                count: field.number({ label: 'Count', default: 1 }),
                clear: field.button({ label: 'Clear', onPress() {} }),
            },
            {},
        )

        expect(blocks).toEqual([
            {
                type: 'rows',
                key: 'general',
                title: 'General',
                description: 'About',
                rows: [
                    ['isOn', expect.objectContaining({ kind: 'toggle' })],
                    ['count', expect.objectContaining({ kind: 'number' })],
                    ['clear', expect.objectContaining({ kind: 'button' })],
                ],
            },
        ])
    })

    test('a part that stands alone ends the group', () => {
        const blocks = layoutOf(schema, defaults)

        expect(blocks.map(block => [block.type, block.key])).toEqual([
            ['rows', 'general'],
            ['part', 'name'],
            ['rows', 'count'],
            ['part', 'volume'],
            ['part', 'mode'],
            ['part', 'tags'],
            ['part', 'color'],
            ['part', 'words'],
            ['rows', 'more'],
        ])
    })

    test('the title of a section shows as a heading above a part', () => {
        const blocks = layoutOf(
            {
                look: field.section('Look'),
                color: field.color({ label: 'Color', default: '#000000' }),
            },
            {},
        )

        expect(blocks.map(block => block.type)).toEqual(['heading', 'part'])
        expect(blocks[0]).toMatchObject({ key: 'look', title: 'Look' })
    })

    test('a section without visible parts shows nothing', () => {
        const blocks = layoutOf(
            {
                empty: field.section('Empty'),
                hidden: field.toggle({
                    label: 'Hidden',
                    default: true,
                    isVisible: () => false,
                }),
                next: field.section('Next'),
                isOn: field.toggle({ label: 'On', default: true }),
            },
            {},
        )

        expect(blocks).toHaveLength(1)
        expect(blocks[0]).toMatchObject({ key: 'next', title: 'Next' })
    })

    test('a setting shows or hides with the values', () => {
        const items = {
            isOn: field.toggle({ label: 'On', default: false }),
            volume: field.slider({
                label: 'Volume',
                default: 1,
                min: 0,
                max: 5,
                isVisible: (values: { isOn: boolean }) => values.isOn,
            }),
        }

        expect(layoutOf(items, { isOn: false })).toHaveLength(1)
        expect(layoutOf(items, { isOn: true })).toHaveLength(2)
    })

    test('texts can follow the language', () => {
        let language = 'en'
        const items = {
            general: field.section(() =>
                language === 'en' ? 'General' : 'Genel',
            ),
            isOn: field.toggle({ label: 'On', default: false }),
        }

        expect(layoutOf(items, {})[0]).toMatchObject({ title: 'General' })
        language = 'tr'
        expect(layoutOf(items, {})[0]).toMatchObject({ title: 'Genel' })
    })

    test('a long list of choices becomes a row that opens a page', () => {
        const options = [1, 2, 3, 4, 5, 6].map(value => ({
            value,
            label: String(value),
        }))
        const short = field.select({
            label: 'Short',
            default: 1,
            options: options.slice(0, 5),
        })
        const long = field.select({ label: 'Long', default: 1, options })

        expect(layoutOf({ short }, {})[0]!.type).toBe('part')
        expect(layoutOf({ long }, {})[0]!.type).toBe('rows')
    })

    test('a step keeps fractions clean and stays in the range', () => {
        expect(stepNumber(0.1, 0.2)).toBe(0.3)
        expect(stepNumber(9, 5, 0, 10)).toBe(10)
        expect(stepNumber(1, -5, 0, 10)).toBe(0)
    })

    test('a list says why it does not take an entry', () => {
        const texts = { full: (max: number) => `full ${max}`, hasItem: 'has' }
        const list = field.list({
            label: 'Words',
            default: [],
            maxItems: 2,
            validate: item => (item.includes(' ') ? 'one word' : undefined),
        })

        expect(checkListItem(list, ['a'], 'b', texts)).toBeUndefined()
        expect(checkListItem(list, ['a'], 'a', texts)).toBe('has')
        expect(checkListItem(list, ['a'], 'b c', texts)).toBe('one word')
        expect(checkListItem(list, ['a', 'b'], 'c', texts)).toBe('full 2')
    })
})

describe('file settings', () => {
    const First = '1b4e28ba-2fa1-11d2-883f-0016d3cca427'
    const Second = '9a0c58e1-5d2f-4c3b-8e7a-2b1d4f6c8e90'
    const fileOf = (id: string, name = 'a.png'): ChosenFile => ({
        uri: `file:///data/user/0/com.discord/files/${id}/${name}`,
        name,
        type: 'image/png',
        size: 10,
    })

    const files = defineSettings({
        picture: field.file({ label: 'Picture', types: ['image/*'] }),
        sound: field.file({ label: 'Sound', maxSize: 1024 }),
    })

    function storeOf(saved: unknown = {}, extra?: Partial<SettingsBackend>) {
        const release = vi.fn()
        let finish!: () => void
        const loaded = new Promise<unknown>(resolve => {
            finish = () => resolve(saved)
        })
        const store = createSettingsStore(files, {
            load: () => loaded,
            save: () => {},
            release,
            ...extra,
        })
        return { store, release, finish }
    }

    test('start without a file, and hold a file or nothing', () => {
        expect(getDefaults(getFields(files))).toStrictEqual({
            picture: null,
            sound: null,
        })
        expect(files.picture).toMatchObject({
            kind: 'file',
            default: null,
            types: ['image/*'],
        })
        expectTypeOf<
            SettingsValues<typeof files>['picture']
        >().toEqualTypeOf<ChosenFile | null>()
    })

    test('hold only copies of the file chooser', () => {
        const picture = getFields(files).get('picture')!
        expect(coerceValue(picture, fileOf(First))).toStrictEqual(fileOf(First))
        expect(coerceValue(picture, null)).toBeNull()
        expect(
            coerceValue(picture, {
                ...fileOf(First),
                uri: 'file:///data/user/0/com.discord/files/duskcord/a.png',
            }),
        ).toBeUndefined()
        // Size and kind count when the user chooses, so a plugin can take smaller files later
        expect(
            coerceValue(getFields(files).get('sound')!, {
                ...fileOf(First),
                size: 5000,
            }),
        ).toMatchObject({ size: 5000 })
    })

    test('a saved file comes back, and one that is wrong gives way to no file', () => {
        expect(
            readValues(getFields(files), {
                picture: fileOf(First),
                sound: { uri: 'file:///etc/hosts', size: 1 },
            }),
        ).toStrictEqual({ picture: fileOf(First), sound: null })
    })

    test('the same file with the same facts is no change', async () => {
        const { store, finish } = storeOf({ picture: fileOf(First) })
        finish()
        await store.whenLoaded()
        const listener = vi.fn()
        store.subscribe(listener)

        store.set('picture', { ...fileOf(First) })
        expect(listener).not.toHaveBeenCalled()
        store.set('picture', { ...fileOf(First), size: 11 })
        expect(listener).toHaveBeenCalledOnce()
    })

    test('a copy that no setting holds anymore is released', async () => {
        const { store, release, finish } = storeOf(
            { picture: fileOf(First) },
            { files: '/data/user/0/com.discord/files/p/files' },
        )
        finish()
        await store.whenLoaded()
        expect(store.fileDirectory).toBe(
            '/data/user/0/com.discord/files/p/files',
        )

        store.set('picture', fileOf(Second))
        expect(release).toHaveBeenCalledOnce()
        expect(release).toHaveBeenCalledWith(fileOf(First))

        store.reset()
        expect(release).toHaveBeenCalledTimes(2)
        expect(release).toHaveBeenLastCalledWith(fileOf(Second))
    })

    test('a copy that another setting still holds stays', async () => {
        const { store, release, finish } = storeOf()
        finish()
        await store.whenLoaded()

        store.setAll({ picture: fileOf(First), sound: fileOf(Second) })
        store.setAll({ picture: fileOf(Second), sound: fileOf(First) })
        expect(release).not.toHaveBeenCalled()

        store.set('picture', fileOf(First))
        expect(release).toHaveBeenCalledOnce()
        expect(release).toHaveBeenCalledWith(fileOf(Second))

        // Two settings held it, and it goes once
        store.reset()
        expect(release).toHaveBeenCalledTimes(2)
        expect(release).toHaveBeenLastCalledWith(fileOf(First))
    })

    test('a saved file that the user replaced before it was read is released', async () => {
        const { store, release, finish } = storeOf({ picture: fileOf(First) })
        store.set('picture', fileOf(Second))
        expect(release).not.toHaveBeenCalled()

        finish()
        await store.whenLoaded()
        expect(store.get('picture')).toStrictEqual(fileOf(Second))
        expect(release).toHaveBeenCalledOnce()
        expect(release).toHaveBeenCalledWith(fileOf(First))
    })

    test('a release that fails does not stop the change', async () => {
        const calls = { failing: 0, rejecting: 0 }
        const failing = () => {
            calls.failing++
            throw new Error('no')
        }
        // Not a mock, as a mock would catch what it returns
        const rejecting = () => {
            calls.rejecting++
            return Promise.reject(new Error('no'))
        }
        const unhandled = vi.fn()
        process.on('unhandledRejection', unhandled)

        try {
            for (const [name, release] of [
                ['failing', failing],
                ['rejecting', rejecting],
            ] as const) {
                const { store, finish } = storeOf({}, { release })
                finish()
                await store.whenLoaded()
                const listener = vi.fn()
                store.subscribe(listener)

                store.set('picture', fileOf(First))
                store.set('picture', null)
                expect(store.get('picture')).toBeNull()
                expect(listener).toHaveBeenCalledTimes(2)
                expect(calls[name]).toBe(1)
            }

            // A release that fails later is caught too
            await new Promise(resolve => setTimeout(resolve, 20))
            expect(unhandled).not.toHaveBeenCalled()
        } finally {
            process.off('unhandledRejection', unhandled)
        }
    })

    test('without a way to release, copies are left alone', async () => {
        const { store, finish } = storeOf({}, { release: undefined })
        finish()
        await store.whenLoaded()
        store.set('picture', fileOf(First))
        expect(() => store.set('picture', null)).not.toThrow()
        expect(store.fileDirectory).toBeUndefined()
        expect(createSettingsStore(files).fileDirectory).toBeUndefined()
    })

    test('a file is a part of its own on the page', () => {
        expect(layoutOf(files, getDefaults(getFields(files)))).toMatchObject([
            { type: 'part', key: 'picture' },
            { type: 'part', key: 'sound' },
        ])
    })
})
