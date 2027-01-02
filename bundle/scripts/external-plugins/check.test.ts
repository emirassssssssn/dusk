import { execFileSync } from 'child_process'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import {
    checkPlugins,
    checkText,
    compareVersions,
    formatAnnotation,
    formatReport,
} from './check'

const Code = 'export default plugin({})'

const manifest = (change: object = {}) =>
    JSON.stringify({
        format: 1,
        id: 'jane.hello',
        name: 'Hello',
        description: 'Says hello.',
        author: 'jane <123456789012345678>',
        version: '1.0.0',
        dependencies: {
            'duskcord.api': { version: '*' },
            discord: { version: '*' },
        },
        ...change,
    })

const Hello = {
    'bundle/plugins/hello/manifest.json': manifest(),
    'bundle/plugins/hello/index.ts': Code,
}

const theme = (change: object = {}) =>
    JSON.stringify(
        {
            format: 1,
            id: 'dusk',
            name: 'Dusk',
            author: 'jane',
            version: '1.0.0',
            base: 'dark',
            palette: { accent: '#c4a7e7' },
            ...change,
        },
        null,
        2,
    )

const Dusk = { 'bundle/themes/dusk/theme.json': theme() }

/** The beginning of a PNG file, which is all that the build looks at. */
const Png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])

let repository: string

const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: repository, encoding: 'utf8' })

async function write(files: Record<string, string | Buffer>) {
    for (const name in files) {
        const path = join(repository, name)
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, files[name])
    }
}

async function commit(files: Record<string, string | Buffer>) {
    await write(files)
    git('add', '--all')
    git(
        '-c',
        'user.name=test',
        '-c',
        'user.email=test@example.com',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '--quiet',
        '--allow-empty',
        '--message=test',
    )
}

const check = (base?: string) => checkPlugins(join(repository, 'bundle'), base)

async function messages(base?: string) {
    const { plugins, themes, findings } = await check(base)
    return [
        ...findings,
        ...plugins.flatMap(plugin => plugin.findings),
        ...themes.flatMap(theme => theme.findings),
    ].map(({ level, message }) => `${level}: ${message}`)
}

beforeEach(async () => {
    repository = await mkdtemp(join(tmpdir(), 'duskcord-check-'))
    git('init', '--quiet')
    git('config', 'core.autocrlf', 'false')
    await commit({ 'README.md': '', 'bundle/plugins/repository.json': '{}' })
})

afterEach(() => rm(repository, { recursive: true, force: true }))

describe('checkPlugins', () => {
    test('accepts a new plugin', async () => {
        await commit(Hello)

        const result = await check('HEAD^1')
        expect(result.findings).toEqual([])
        expect(result.plugins).toMatchObject([
            { folder: 'hello', isNew: true, findings: [] },
        ])
    })

    test('compares the merge commit of a pull request with its first parent', async () => {
        const main = git('branch', '--show-current').trim()
        git('checkout', '--quiet', '-b', 'change')
        await commit(Hello)
        git('checkout', '--quiet', main)
        await commit({
            'bundle/plugins/other/manifest.json': manifest({ id: 'a.b' }),
            'bundle/plugins/other/index.ts': Code,
        })
        git(
            '-c',
            'user.name=test',
            '-c',
            'user.email=test@example.com',
            'merge',
            '--quiet',
            '--no-ff',
            '--message=merge',
            'change',
        )

        const { plugins } = await check('HEAD^1')
        expect(plugins.map(({ folder }) => folder)).toEqual(['hello'])
    })

    test('sees files without a commit', async () => {
        await write(Hello)
        expect((await check('HEAD')).plugins).toHaveLength(1)
    })

    test('leaves out plugins that did not change', async () => {
        await commit(Hello)
        await commit({ 'README.md': 'a' })

        expect(await check('HEAD^1')).toEqual({
            plugins: [],
            themes: [],
            findings: [],
        })
        expect((await check()).plugins).toHaveLength(1)
    })

    test('reports plugins without a manifest', async () => {
        await commit({ 'bundle/plugins/hello/index.ts': Code })
        expect(await messages('HEAD^1')).toEqual([
            expect.stringMatching(/^error: .*manifest\.json/),
        ])
    })

    test('wants a higher version for changes', async () => {
        await commit(Hello)
        const change = { 'bundle/plugins/hello/index.ts': `${Code}\n` }

        await commit(change)
        expect(await messages('HEAD^1')).toEqual([
            'error: "version" must be higher than 1.0.0',
        ])

        await commit({
            'bundle/plugins/hello/manifest.json': manifest({
                version: '1.0.1',
            }),
        })
        const { plugins } = await check('HEAD~2')
        expect(plugins).toMatchObject([{ oldVersion: '1.0.0', findings: [] }])
    })

    test('takes tests and text without a new version', async () => {
        await commit(Hello)
        await commit({
            'bundle/plugins/hello/README.md': 'Hello',
            'bundle/plugins/hello/index.test.ts': '',
        })
        expect(await messages('HEAD^1')).toEqual([])
    })

    test('keeps the version rule when the folder has a new name', async () => {
        await commit(Hello)
        git('mv', 'bundle/plugins/hello', 'bundle/plugins/hi')
        await commit({})
        expect(await messages('HEAD^1')).toEqual([
            'error: "version" must be higher than 1.0.0',
        ])
    })

    test('reports a changed ID and author', async () => {
        await commit(Hello)
        await commit({
            'bundle/plugins/hello/manifest.json': manifest({ id: 'jane.bye' }),
        })
        expect(await messages('HEAD^1')).toEqual([
            expect.stringContaining('The ID was "jane.hello"'),
        ])

        await commit({
            'bundle/plugins/hello/manifest.json': manifest({
                id: 'jane.bye',
                version: '1.1',
                author: 'bob <123456789012345679>',
            }),
        })
        expect(await messages('HEAD^1')).toEqual([
            'review: The author was jane <123456789012345678>',
        ])
    })

    test('reports an ID of another plugin', async () => {
        await commit(Hello)
        await commit({
            'bundle/plugins/zebra/manifest.json': manifest({ version: '2.0' }),
            'bundle/plugins/zebra/index.ts': Code,
        })
        expect(await messages('HEAD^1')).toContain(
            'error: hello and zebra share the ID "jane.hello"',
        )
    })

    test('reports removed plugins and changes elsewhere', async () => {
        await commit({
            ...Hello,
            'bundle/plugins/bye/manifest.json': manifest({ id: 'jane.bye' }),
            'bundle/plugins/bye/index.ts': Code,
        })
        git('rm', '-r', '--quiet', 'bundle/plugins/bye')
        await commit({
            'bundle/plugins/hello/manifest.json': manifest({ version: '2' }),
            'bundle/scripts/check.ts': '',
        })

        expect(await messages('HEAD^1')).toEqual([
            expect.stringContaining('review: Removes Hello (jane.bye)'),
            'review: Also changes 1 file(s) outside of the folders of plugins and themes, such as bundle/scripts/check.ts',
        ])
    })

    test.each([
        ['jane', 'yourname.plugin-name'],
        ['Jane.Hello', 'yourname.plugin-name'],
        ['duskcord.hello', 'only for built-in plugins'],
    ])('refuses the ID %s', async (id, message) => {
        await write({
            ...Hello,
            'bundle/plugins/hello/manifest.json': manifest({ id }),
        })
        expect((await messages()).join()).toContain(message)
    })

    test.each([
        ['author', { author: 'jane' }],
        ['author', { author: undefined }],
        ['description', { description: ' ' }],
    ])('wants the %s', async (key, change) => {
        await write({
            ...Hello,
            'bundle/plugins/hello/manifest.json': manifest(change),
        })
        expect(await messages()).toEqual([
            expect.stringContaining(`error: "${key}"`),
        ])
    })

    test('refuses other files', async () => {
        await write({
            ...Hello,
            'bundle/plugins/hello/package.json': '{}',
            'bundle/plugins/hello/lib/min.js': '',
            'bundle/plugins/hello/LICENSE': '',
            'bundle/plugins/hello/words.json': '[]',
        })
        const { plugins } = await check()
        expect(plugins[0].findings.map(({ file }) => file)).toEqual([
            'plugins/hello/lib/min.js',
            'plugins/hello/package.json',
        ])
    })

    test('takes the screenshots that the manifest names, for the reviewer', async () => {
        await commit(Hello)
        await commit({
            'bundle/plugins/hello/manifest.json': manifest({
                version: '1.0.1',
                screenshots: ['shots/chat.png'],
            }),
            'bundle/plugins/hello/shots/chat.png': Png,
        })

        const { plugins } = await check('HEAD^1')
        expect(plugins[0].findings).toEqual([
            {
                level: 'review',
                message:
                    'A screenshot for the store. Look at it, as everyone who opens the plugin there sees it.',
                file: 'bundle/plugins/hello/shots/chat.png',
            },
        ])
    })

    test('refuses pictures that the manifest does not name', async () => {
        await write({ ...Hello, 'bundle/plugins/hello/chat.png': Png })

        expect(await messages()).toEqual([
            expect.stringMatching(/^error: Plugins can only have/),
        ])
    })

    test('refuses a screenshot that is no picture', async () => {
        await write({
            ...Hello,
            'bundle/plugins/hello/manifest.json': manifest({
                screenshots: ['chat.png'],
            }),
            'bundle/plugins/hello/chat.png': 'hello',
        })

        expect(await messages()).toEqual([
            expect.stringContaining('review: A screenshot'),
            'error: The screenshot chat.png is no PNG file',
        ])
    })

    // Windows only lets administrators make links
    test.skipIf(process.platform === 'win32')('refuses links', async () => {
        await write(Hello)
        await symlink(
            '/etc/hosts',
            join(repository, 'bundle/plugins/hello/a.ts'),
        )
        expect((await messages()).join()).toContain('cannot have links')
    })

    test('accepts the plugins of this repository', {
        timeout: 30_000,
    }, async () => {
        const { plugins, findings } = await checkPlugins()
        expect(
            [...findings, ...plugins.flatMap(plugin => plugin.findings)].filter(
                ({ level }) => level === 'error',
            ),
        ).toEqual([])
    })
})

describe('checkText', () => {
    const find = (code: string, name = 'index.tsx') =>
        checkText(code, name).map(
            ({ level, message, line }) => `${line} ${level}: ${message}`,
        )

    test.each([
        ["eval('1')", 'eval'],
        ["globalThis.eval('1')", 'eval'],
        ["globalThis['eval']('1')", 'eval'],
        ["new Function('1')", 'Function'],
        ["Function('1')()", 'Function'],
    ])('refuses %s', (code, name) => {
        expect(find(`\n${code}`)).toEqual([
            `2 error: Plugins cannot run code from text: ${name}`,
        ])
    })

    test.each([
        ['fetch(url)', 'Connects to the internet: fetch'],
        ["globalThis['fetch'](url)", 'Connects to the internet: fetch'],
        ['new WebSocket(url)', 'Connects to the internet: WebSocket'],
        ["const a = 'https://a.com/b?c'", 'Address: https://a.com/b?c'],
        ['const a = `wss://a.com/`', 'Address: wss://a.com/'],
        ["withProps('getToken')", 'Could read data of the account'],
        ['user.password', 'Could read data of the account'],
        ["import { a } from '@duskcord/modules/native/fs'", 'Uses native code'],
        ['api.unscoped.modules.native', 'Uses native code'],
        ['duskcord.hidden', 'Uses hidden API'],
        [
            "(() => {}).constructor('1')",
            'Could run code from text: constructor',
        ],
    ])('shows %s to the reviewer', (code, message) => {
        expect(find(code)).toContain(`1 review: ${message}`)
    })

    test('says nothing about normal code', () => {
        const code = `
            import { Design } from '@duskcord/discord/design'
            const handler: Function = () => {}
            const refetch = tokens.colors.TEXT_DEFAULT
            // https://example.com explains fetch and eval
            export default plugin({
                SettingsComponent: () => <Design.Text style={{ color: refetch }}>Hi 👨‍👩‍👧</Design.Text>,
            })
        `
        expect(find(code)).toEqual([])
    })

    test('refuses text that people cannot read', () => {
        expect(find('const a = 1 ‮// 1')).toHaveLength(1)
        expect(find(`const a = '${'a'.repeat(500)}'`)).toHaveLength(1)
        expect(find('a'.repeat(501), 'words.json')).toHaveLength(1)
        expect(find('a'.repeat(501), 'manifest.json')).toEqual([])
    })
})

test('compareVersions orders like the app', () => {
    const versions = [
        '0.9',
        '1.0.0-beta',
        '1.0.0-beta2',
        '1.0.0-beta10',
        '1.0.0-rc',
        '1.0.0',
        '1.0.1',
        '1.2',
        '1.10',
    ]
    expect(versions.toReversed().sort(compareVersions)).toEqual(versions)
    expect(compareVersions('1.2', '1.2.0')).toBe(0)
})

test('reports keep text of plugins harmless', () => {
    const finding = {
        level: 'review' as const,
        message: 'a\n::error::b | [c](https://d.com)',
        file: 'a,b:c.ts',
        line: 2,
    }

    expect(formatAnnotation(finding)).toBe(
        '::warning file=a%2Cb%3Ac.ts,line=2::a%0A::error::b | [c](https://d.com)',
    )
    expect(
        formatReport({ plugins: [], themes: [], findings: [finding] }),
    ).toContain('\n- a,b:c.ts:2: a ::error::b \\| \\[c\\](https\\://d.com)\n')
})

describe('checkPlugins with themes', () => {
    test('accepts a new theme', async () => {
        await commit(Dusk)

        const result = await check('HEAD^1')
        expect(result.findings).toEqual([])
        expect(result.plugins).toEqual([])
        expect(result.themes).toMatchObject([
            {
                folder: 'dusk',
                theme: { id: 'dusk', name: 'Dusk' },
                isNew: true,
                findings: [],
            },
        ])
    })

    test('takes the styles of a theme from their own file', async () => {
        await commit({
            'bundle/themes/dusk/theme.json': theme({ format: 2 }),
            'bundle/themes/dusk/styles.css': 'Avatar { border-radius: 4 }\n',
        })

        const { themes } = await check('HEAD^1')
        expect(themes).toMatchObject([
            {
                theme: { styles: 'Avatar { border-radius: 4 }\n' },
                findings: [],
            },
        ])
    })

    test('leaves out themes that did not change', async () => {
        await commit(Dusk)
        await commit({ 'README.md': 'a' })

        expect((await check('HEAD^1')).themes).toEqual([])
        expect((await check()).themes).toHaveLength(1)
    })

    test('wants a higher version for changes', async () => {
        await commit(Dusk)
        await commit({
            'bundle/themes/dusk/theme.json': theme({
                palette: { accent: '#eb6f92' },
            }),
        })
        expect(await messages('HEAD^1')).toEqual([
            'error: "version" must be higher than 1.0.0, so phones see the update',
        ])

        await commit({
            'bundle/themes/dusk/theme.json': theme({
                version: '1.1',
                author: 'bob',
            }),
        })
        const { themes } = await check('HEAD^1')
        expect(themes).toMatchObject([{ oldVersion: '1.0.0' }])
        expect(await messages('HEAD^1')).toEqual([
            'review: The author was jane',
        ])
    })

    test('takes text without a new version', async () => {
        await commit(Dusk)
        await commit({ 'bundle/themes/dusk/README.md': 'Dusk' })

        expect(await messages('HEAD^1')).toEqual([])
    })

    test.each([
        [
            'a theme that breaks a rule',
            { 'bundle/themes/dusk/theme.json': theme({ base: 'sepia' }) },
            'error: "base" has to be one of',
        ],
        [
            'a folder without the name of the ID',
            { 'bundle/themes/dawn/theme.json': theme() },
            'error: The folder must have the name of the theme\'s ID, "dusk"',
        ],
        [
            'an ID of a theme of the app',
            {
                'bundle/themes/duskcord/theme.json': theme({ id: 'duskcord' }),
            },
            'error: "duskcord" is the ID of a theme that comes with Duskcord',
        ],
        [
            'styles with a problem',
            {
                'bundle/themes/dusk/theme.json': theme({ format: 2 }),
                'bundle/themes/dusk/styles.css': 'Avatar { colour: red }\n',
            },
            'error: The styles have 1 problem(s):',
        ],
        [
            'styles in both files',
            {
                'bundle/themes/dusk/theme.json': theme({
                    format: 2,
                    styles: 'Avatar { border-radius: 4 }',
                }),
                'bundle/themes/dusk/styles.css':
                    'Avatar { border-radius: 4 }\n',
            },
            'error: "styles" is in theme.json and in styles.css',
        ],
        [
            'other files',
            { ...Dusk, 'bundle/themes/dusk/preview.png': Png },
            'error: Themes can only have theme.json, styles.css, README.md, LICENSE',
        ],
        [
            'lines that nobody can read',
            {
                'bundle/themes/dusk/theme.json': theme({
                    description: `a\u202eb`,
                }),
            },
            'error: This line has invisible characters',
        ],
    ])('refuses %s', async (_, files, message) => {
        await write(files)

        expect((await messages()).join('\n')).toContain(message)
    })

    test('reports removed themes', async () => {
        await commit({
            ...Dusk,
            'bundle/themes/dawn/theme.json': theme({
                id: 'dawn',
                name: 'Dawn',
            }),
        })
        git('rm', '-r', '--quiet', 'bundle/themes/dawn')
        await commit({})

        expect(await messages('HEAD^1')).toEqual([
            'review: Removes the theme Dawn (dawn). Phones that have it keep it, without updates.',
        ])
    })

    test('reports list the themes', async () => {
        await commit(Dusk)
        const report = formatReport(await check('HEAD^1'))

        expect(report).toContain('## Themes')
        expect(report).toContain('| Dusk | dusk | 1.0.0 (new) | jane |')
        expect(report).not.toContain('## Plugins')
        expect(report).toContain('Themes hold no code')
    })
})
