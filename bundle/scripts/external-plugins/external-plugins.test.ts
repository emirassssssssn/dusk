import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    test,
    vi,
} from 'vitest'
import { crc32, inflateRawSync } from 'zlib'
import { define, reset } from '../../lib/modules/tests/harness'
import {
    buildPlugin,
    buildPlugins,
    createRepositoryIndex,
    MaxScreenshotSize,
} from '.'
import { validateManifest } from './manifest'
import { createZip } from './zip'
import type { PluginApi } from '@duskcord/plugins/types'

// Real libraries, with the same parts missing as before Discord started
vi.mock('../../lib/plugins/src/apis', async () => ({
    pUnscopedApi: {
        modules: {
            finders: {
                filters: await import('@duskcord/modules/finders/filters'),
            },
        },
        utils: {
            modules: { lazy: await import('@duskcord/utils/modules/lazy') },
        },
        react: {
            React: { useState: 'useState' },
            ReactNative: { View: 'View' },
            ReactJSXRuntime: { jsx: (type: unknown) => type },
        },
        get components() {
            if (!api.ready) throw new Error('Too early')
            return { Page: 'Page' }
        },
        get discord() {
            if (!api.ready) throw new Error('Too early')
            return { design: { Design: { Button: 'Button' } } }
        },
    },
}))

const api = { ready: false }

const { createOptionsFactory } = await import(
    '../../lib/plugins/src/_internal/script'
)

const Dependencies = {
    'duskcord.api': { version: '*' },
    discord: { version: '*' },
}

const Manifest = {
    format: 1,
    id: 'test.plugin',
    name: 'Test',
    version: '1.0.0',
    dependencies: Dependencies,
}

let dir: string

beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'duskcord-plugin-'))
})

afterAll(() => rm(dir, { recursive: true, force: true }))

beforeEach(() => {
    reset()
    api.ready = false
})

/** Writes the files of a plugin into its folder, after the files of the test before are gone. */
async function writePlugin(
    files: Record<string, string | Buffer>,
    manifest: object = Manifest,
) {
    await rm(dir, { recursive: true, force: true })
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest))
    for (const name in files) {
        await mkdir(join(dir, name, '..'), { recursive: true })
        await writeFile(join(dir, name), files[name])
    }
}

/** Builds a plugin from files, returning the files of its ZIP. */
async function build(
    files: Record<string, string | Buffer>,
    manifest: object = Manifest,
) {
    await writePlugin(files, manifest)
    return unzip((await buildPlugin(dir)).zip)
}

/** The beginnings of pictures, which is all that the build looks at. */
const Pictures = {
    png: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]),
    jpg: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]),
    gif: Buffer.from('GIF89a..'),
    webp: Buffer.from('RIFF\0\0\0\0WEBPVP8 '),
}

/** Reads a ZIP through its central directory. */
function unzip(zip: Buffer) {
    const files: Record<string, string> = {}
    const end = zip.length - 22
    expect(zip.readUInt32LE(end)).toBe(0x06054b50)

    let at = zip.readUInt32LE(end + 16)
    for (let i = zip.readUInt16LE(end + 10); i > 0; i--) {
        expect(zip.readUInt32LE(at)).toBe(0x02014b50)
        const crc = zip.readUInt32LE(at + 16)
        const size = zip.readUInt32LE(at + 20)
        const nameLength = zip.readUInt16LE(at + 28)
        const name = zip.toString('utf8', at + 46, at + 46 + nameLength)

        const local = zip.readUInt32LE(at + 42)
        expect(zip.readUInt32LE(local)).toBe(0x04034b50)
        const start = local + 30 + zip.readUInt16LE(local + 26)
        const data = inflateRawSync(zip.subarray(start, start + size))
        expect(crc32(data)).toBe(crc)

        files[name] = data.toString('utf8')
        at += 46 + nameLength
    }

    expect(at).toBe(end)
    return files
}

describe('buildPlugin', () => {
    test('reads the API only where the code uses it', async () => {
        const files = await build({
            'index.tsx': `
                import Page from '@duskcord/components/Page'
                import { Design } from '@duskcord/discord/design'
                import React, { useState } from 'react'
                import * as Native from 'react-native'
                export default plugin({
                    start: () => [Page, Design.Button, React.useState, useState, Native.View, <Page />],
                })
            `,
        })

        // Evaluated before Discord starts
        const options = createOptionsFactory('test.plugin', files['index.js'])()

        api.ready = true
        expect((options.start as () => unknown)()).toEqual([
            'Page',
            'Button',
            'useState',
            'useState',
            'View',
            'Page',
        ])
    })

    test('names the script in the manifest', async () => {
        const files = await build({ 'index.ts': 'export default plugin({})' })

        expect(Object.keys(files)).toEqual(['manifest.json', 'index.js'])
        expect(JSON.parse(files['manifest.json'])).toEqual({
            ...Manifest,
            dist: { script: 'index.js' },
        })
    })

    test('runs scripts in strict mode', async () => {
        const files = await build({
            'index.ts':
                'export default plugin({ start: function () { return (function () { return this })() } })',
        })
        const { start } = createOptionsFactory('a', files['index.js'])()
        expect((start as () => unknown)()).toBeUndefined()
    })

    test.each([
        [
            'a package',
            "import 'lodash'; export default {}",
            'Cannot import "lodash"',
        ],
        [
            'internals',
            "import { pList } from '@duskcord/plugins/_'; export default { pList }",
            'Cannot import "@duskcord/plugins/_"',
        ],
        ['no default export', 'export const a = 1', 'export default plugin'],
    ])('refuses %s', async (_, code, message) => {
        await expect(build({ 'index.ts': code })).rejects.toThrow(message)
    })

    test('refuses a folder without an entry', async () => {
        await expect(build({})).rejects.toThrow('index.ts or index.tsx')
    })

    test('reads the screenshots, and keeps them and the tags out of the ZIP', async () => {
        await writePlugin(
            {
                'index.ts': 'export default plugin({})',
                'shots/a.png': Pictures.png,
                'shots/b.JPG': Pictures.jpg,
                'c.gif': Pictures.gif,
                'd.webp': Pictures.webp,
            },
            {
                ...Manifest,
                tags: ['chat'],
                screenshots: ['shots/a.png', 'shots/b.JPG', 'c.gif', 'd.webp'],
            },
        )
        const plugin = await buildPlugin(dir)

        expect(plugin.screenshots).toEqual([
            { name: 'test.plugin-screenshot-1.png', data: Pictures.png },
            { name: 'test.plugin-screenshot-2.jpg', data: Pictures.jpg },
            { name: 'test.plugin-screenshot-3.gif', data: Pictures.gif },
            { name: 'test.plugin-screenshot-4.webp', data: Pictures.webp },
        ])
        expect(JSON.parse(unzip(plugin.zip)['manifest.json'])).toEqual({
            ...Manifest,
            dist: { script: 'index.js' },
        })
    })

    test.each([
        ['missing', {}, 'The screenshot a.png is missing'],
        [
            'no PNG',
            { 'a.png': Pictures.jpg },
            'The screenshot a.png is no PNG file',
        ],
        [
            'too large',
            {
                'a.png': Buffer.concat([
                    Pictures.png,
                    Buffer.alloc(MaxScreenshotSize),
                ]),
            },
            'The screenshot a.png is larger than 1024 KB',
        ],
    ])('refuses a screenshot that is %s', async (_, files, message) => {
        await writePlugin(
            { 'index.ts': 'export default plugin({})', ...files },
            { ...Manifest, screenshots: ['a.png'] },
        )

        await expect(buildPlugin(dir)).rejects.toThrow(message)
    })
})

describe('Text Replace', () => {
    test('replaces words in sent messages', async () => {
        const [plugin] = await buildPlugins('plugins', ['text-replace'])
        const script = unzip(plugin.zip)['index.js']
        const { start } = createOptionsFactory('a', script)()

        const calls: unknown[][] = []
        const { default: actions } = define(1, {
            default: {
                sendMessage: async (...args: unknown[]) => calls.push(args),
                editMessage: async () => {},
            },
        })

        const cleanups: (() => void)[] = []
        start!.call(
            {} as never,
            {
                cleanup: (...fns: typeof cleanups) => cleanups.push(...fns),
                jsonStorage: {
                    cache: { rules: [{ from: 'brb', to: 'be right back' }] },
                },
            } as unknown as PluginApi,
        )

        await actions.sendMessage('1', { content: 'ok brb!  brbx' }, true, {})
        expect(calls).toEqual([
            ['1', { content: 'ok be right back!  brbx' }, true, {}],
        ])

        for (const cleanup of cleanups) cleanup()
        await actions.sendMessage('1', { content: 'brb' })
        expect(calls[1]).toEqual(['1', { content: 'brb' }])
    })
})

describe('createRepositoryIndex', () => {
    test('lists the plugins with their checksums', async () => {
        const plugins = await buildPlugins('plugins', ['text-replace'])
        const index = createRepositoryIndex(plugins, 'https://a.com/b/', {
            name: 'Test',
        })

        const entry = index.plugins['emirassn.text-replace']
        expect(entry).toMatchObject({
            name: 'Text Replace',
            channels: { latest: '1.0.0' },
        })
        expect(entry).not.toHaveProperty('format')
        expect(entry.versions['1.0.0']).toMatchObject({
            url: 'https://a.com/b/emirassn.text-replace-1.0.0.zip',
            size: plugins[0].zip.length,
            sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
        })
    })

    // Building every plugin twice takes some seconds on a busy computer
    test('builds the same archive twice', { timeout: 30_000 }, async () => {
        const [[first], [second]] = [
            await buildPlugins('plugins'),
            await buildPlugins('plugins'),
        ]
        expect(first.zip.equals(second.zip)).toBe(true)
    })

    test('refuses relative addresses', () => {
        expect(() => createRepositoryIndex([], 'plugins', {})).toThrow('http')
    })

    test('has the tags, screenshots and day of a plugin, without the paths of its folder', async () => {
        await writePlugin(
            { 'index.ts': 'export default plugin({})', 'a.png': Pictures.png },
            { ...Manifest, tags: ['chat', 'fun'], screenshots: ['a.png'] },
        )
        const plugin = { ...(await buildPlugin(dir)), updated: '2026-12-26' }
        const index = createRepositoryIndex([plugin], 'https://a.com/b/', {})

        const entry = index.plugins['test.plugin']
        expect(entry).toMatchObject({
            tags: ['chat', 'fun'],
            screenshots: ['https://a.com/b/test.plugin-screenshot-1.png'],
            updated: '2026-12-26',
        })
        expect(index).not.toHaveProperty('themes')
    })

    test('leaves out what a plugin does not have', async () => {
        await writePlugin({ 'index.ts': 'export default plugin({})' })
        const index = createRepositoryIndex(
            [await buildPlugin(dir)],
            'https://a.com/b',
            {},
        )

        const entry = index.plugins['test.plugin']
        expect(entry).not.toHaveProperty('tags')
        expect(entry).not.toHaveProperty('screenshots')
        expect(entry).not.toHaveProperty('updated')
    })

    test('lists the themes with their files', () => {
        const theme = {
            format: 1 as const,
            id: 'index',
            name: 'Index',
            version: '1.0.0',
            base: 'dark' as const,
            palette: { accent: '#c4a7e7' },
        }
        const index = createRepositoryIndex([], 'https://a.com/b', {}, [
            { theme, file: 'theme-index.json', updated: '2026-12-26' },
            { theme: { ...theme, id: 'other' }, file: 'theme-other.json' },
        ])

        expect(index.themes).toEqual({
            index: {
                theme,
                url: 'https://a.com/b/theme-index.json',
                updated: '2026-12-26',
            },
            other: {
                theme: { ...theme, id: 'other' },
                url: 'https://a.com/b/theme-other.json',
            },
        })
    })

    test('has the days that the plugins of this repository last changed', async () => {
        const [plugin] = await buildPlugins('plugins', ['text-replace'])

        // Nothing outside of git, such as in a folder that was downloaded
        if (plugin.updated !== undefined)
            expect(plugin.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    })
})

describe('validateManifest', () => {
    test('accepts tags and screenshots', () => {
        expect(() =>
            validateManifest({
                ...Manifest,
                tags: ['chat', 'voice-2', '3d'],
                screenshots: ['a.png', 'shots/b-2.jpeg', 'c_d/e.WEBP', 'f.gif'],
            }),
        ).not.toThrow()
    })

    test('accepts versions and ranges with every operator', () => {
        expect(() =>
            validateManifest({
                ...Manifest,
                version: '1.2-beta1',
                author: 'emirassn <1237835085206650953> (https://a.com "A")',
                icon: 'TextIcon',
                dependencies: {
                    ...Dependencies,
                    'other.plugin': { version: '>=1.0 <2', optional: true },
                    'more-plugins': {},
                },
            }),
        ).not.toThrow()
    })

    test.each([
        ['format', { format: 2 }],
        ['id', { id: '../a' }],
        ['id', { id: '.a' }],
        ['id', { id: 'a..b' }],
        ['id', { id: 'a b' }],
        ['name', { name: ' ' }],
        ['version', { version: 'v1' }],
        ['version', { version: '1.0-RC' }],
        ['icon', { icon: 'https://a.com/icon.png' }],
        ['Name <DISCORD_ID>', { author: 'A <1>' }],
        ['dist', { dist: {} }],
        ['duskcord.api', { dependencies: { discord: {} } }],
        ['"dependencies" is missing', { dependencies: undefined }],
        [
            'cannot be optional',
            { dependencies: { ...Dependencies, discord: { optional: true } } },
        ],
        [
            'version like',
            { dependencies: { ...Dependencies, a: { version: '^1.0' } } },
        ],
        ['"tags" must be a list', { tags: 'chat' }],
        ['"Chat" in "tags"', { tags: ['Chat'] }],
        ['"tags" can hold up to 8', { tags: 'abcdefghi'.split('') }],
        ['"tags" holds the same one twice', { tags: ['a', 'a'] }],
        ['"../a.png" in "screenshots"', { screenshots: ['../a.png'] }],
        ['"/a.png" in "screenshots"', { screenshots: ['/a.png'] }],
        ['"a.svg" in "screenshots"', { screenshots: ['a.svg'] }],
        [
            '"https://a.com/a.png" in "screenshots"',
            { screenshots: ['https://a.com/a.png'] },
        ],
        [
            '"screenshots" can hold up to 4',
            { screenshots: ['1', '2', '3', '4', '5'].map(n => `${n}.png`) },
        ],
    ])('reports %s', (message, change) => {
        expect(() => validateManifest({ ...Manifest, ...change })).toThrow(
            message,
        )
    })
})

describe('createZip', () => {
    test('keeps names and contents', () => {
        const files = { 'a.txt': '', 'klasör/ş.txt': 'içerik '.repeat(1000) }
        const entries = Object.entries(files)
        const zip = createZip(
            entries.map(([name, text]) => ({ name, data: Buffer.from(text) })),
        )
        expect(unzip(zip)).toEqual(files)
    })
})
