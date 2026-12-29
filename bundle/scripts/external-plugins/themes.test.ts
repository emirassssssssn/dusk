import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { buildTheme, buildThemes, listThemes } from './themes'

const theme = (change: object = {}) => ({
    format: 2,
    id: 'dusk',
    name: 'Dusk',
    version: '1.2.0',
    base: 'dark',
    palette: { accent: 'var(--accent)' },
    settings: [
        { id: 'accent', type: 'color', label: 'Accent', default: '#c4a7e7' },
        {
            id: 'corners',
            type: 'number',
            label: 'Corners',
            min: 0,
            max: 24,
            unit: 'px',
            default: 8,
        },
    ],
    // Duskcord leaves out what it does not know
    extra: true,
    ...change,
})

let root: string

beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'duskcord-themes-'))
})

afterAll(() => rm(root, { recursive: true, force: true }))

beforeEach(async () => {
    await rm(root, { recursive: true, force: true })
    await mkdir(root, { recursive: true })
})

async function write(folder: string, files: Record<string, unknown>) {
    await mkdir(join(root, folder), { recursive: true })
    for (const [name, value] of Object.entries(files))
        await writeFile(
            join(root, folder, name),
            typeof value === 'string' ? value : JSON.stringify(value),
        )
    return join(root, folder)
}

describe('buildTheme', () => {
    test('reads a theme with the styles of its own file', async () => {
        const styles = 'Avatar { border-radius: var(--corners) }\n'
        const dir = await write('dusk', {
            'theme.json': theme(),
            'styles.css': styles,
        })

        const { theme: built, file } = await buildTheme(dir)
        expect(file).toBe('theme-dusk.json')
        expect(built).toMatchObject({ id: 'dusk', version: '1.2.0', styles })
        expect(built).not.toHaveProperty('extra')
    })

    test('gives a theme with the ID "index" a file that is not the index', async () => {
        const dir = await write('index', {
            'theme.json': theme({ id: 'index' }),
        })

        expect((await buildTheme(dir)).file).toBe('theme-index.json')
    })

    test.each([
        ['no theme.json', {}, 'theme.json'],
        ['no JSON', { 'theme.json': '{ oops' }, 'theme.json:'],
        [
            'a theme.json that is no object, next to styles.css',
            { 'theme.json': '[1]', 'styles.css': 'Avatar { opacity: 1 }' },
            'A theme has to be an object.',
        ],
        ['a broken rule', { 'theme.json': theme({ base: 'sepia' }) }, '"base"'],
        [
            'styles in format 1',
            {
                'theme.json': theme({
                    format: 1,
                    settings: undefined,
                    palette: { accent: '#c4a7e7' },
                }),
                'styles.css': 'Avatar { border-radius: 4 }',
            },
            '"styles" needs "format": 2.',
        ],
        [
            'styles in both files',
            {
                'theme.json': theme({ styles: 'Avatar { border-radius: 4 }' }),
                'styles.css': 'Avatar { border-radius: 4 }',
            },
            '"styles" is in theme.json and in styles.css',
        ],
        [
            'styles with problems',
            {
                'theme.json': theme(),
                'styles.css':
                    'Avatar { colour: red }\nNoSuchPart { opacity: 2 }',
            },
            'The styles have 2 problem(s):\nLine 1',
        ],
        [
            'a variable that no setting has',
            {
                'theme.json': theme(),
                'styles.css': 'Avatar { border-radius: var(--size) }',
            },
            'The styles have 1 problem(s)',
        ],
        [
            'a problem in a block that is off by default',
            {
                'theme.json': theme(),
                'styles.css':
                    '@if --corners = 12 { Avatar { colour: red } }\nAvatar { border-radius: var(--corners) }',
            },
            'The styles have 1 problem(s):\nLine 1',
        ],
        [
            'a theme that is too long',
            {
                'theme.json': theme(),
                'styles.css': `Avatar { opacity: 1 }${'\n'.repeat(80_000)}`,
            },
            'up to 150000 characters',
        ],
    ])('refuses %s', async (_, files, message) => {
        const dir = await write('dusk', files)

        await expect(buildTheme(dir)).rejects.toThrow(message)
    })

    test('wants the folder to have the name of the ID', async () => {
        const dir = await write('dawn', { 'theme.json': theme() })

        await expect(buildTheme(dir)).rejects.toThrow(
            'The folder must have the name of the theme\'s ID, "dusk"',
        )
    })

    test('refuses the ID of a theme of the app', async () => {
        const dir = await write('duskcord', {
            'theme.json': theme({ id: 'duskcord' }),
        })

        await expect(buildTheme(dir)).rejects.toThrow(
            '"duskcord" is the ID of a theme that comes with Duskcord',
        )
    })
})

describe('buildThemes', () => {
    test('builds the folders with a theme, in order', async () => {
        await write('mist', { 'theme.json': theme({ id: 'mist' }) })
        await write('dusk', { 'theme.json': theme() })
        await write('notes', { 'README.md': 'Not a theme' })

        expect(await listThemes(root)).toEqual(['dusk', 'mist'])
        expect((await buildThemes(root)).map(({ theme }) => theme.id)).toEqual([
            'dusk',
            'mist',
        ])
    })

    test('names the folder of a theme that does not build', async () => {
        await write('dusk', { 'theme.json': theme({ name: '' }) })

        await expect(buildThemes(root)).rejects.toThrow(/^dusk: /)
    })

    test('has no themes without a folder', async () => {
        expect(await listThemes(join(root, 'nothing'))).toEqual([])
        expect(await buildThemes(join(root, 'nothing'))).toEqual([])
    })
})
