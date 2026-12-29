import chalk from 'chalk'
import { createHash } from 'crypto'
import { mkdir, readdir, readFile, rm, writeFile } from 'fs/promises'
import { dirname, extname, join } from 'path'
import { fileURLToPath } from 'url'
import { exists } from '../_shared'
import { lastChangeOf } from './git'
import { validateManifest } from './manifest'
import { buildPluginScript } from './script'
import { buildThemes } from './themes'
import { createZip } from './zip'
import type { SourceManifest } from './manifest'
import type { BuiltTheme } from './themes'

export const Root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SourceDir = join(Root, 'plugins')
const ThemesDir = join(Root, 'themes')
const DefaultOutDir = join(Root, 'dist', 'plugins')

/** The most bytes of a screenshot, so that the store does not load much. */
export const MaxScreenshotSize = 1024 * 1024

export const ManifestFile = 'manifest.json'
const RepositoryFile = 'repository.json'
const ScriptFile = 'index.js'
const EntryFiles = ['index.ts', 'index.tsx']

/** A file of the release besides the ZIP of a plugin. */
export interface Asset {
    name: string
    data: Buffer
}

export interface BuiltPlugin {
    manifest: SourceManifest
    file: string
    zip: Buffer
    /** In the order of the manifest. */
    screenshots: Asset[]
    /** The day that its folder last changed in git. */
    updated?: string
}

/** Builds every plugin in {@link sourceDir}, or only the named ones. */
export async function buildPlugins(
    sourceDir = SourceDir,
    names: string[] = [],
): Promise<BuiltPlugin[]> {
    const plugins: BuiltPlugin[] = []
    const folders = new Map<string, string>()

    for (const name of names.length ? names : await listPlugins(sourceDir)) {
        const dir = join(sourceDir, name)
        const plugin = await buildPlugin(dir).catch(error => {
            throw new Error(`${name}: ${error.message}`, { cause: error })
        })

        const updated = lastChangeOf(dir)
        if (updated) plugin.updated = updated

        const { id } = plugin.manifest
        const clash = folders.get(id)
        if (clash) throw new Error(`${clash} and ${name} share the ID "${id}"`)

        folders.set(id, name)
        plugins.push(plugin)
    }

    return plugins
}

/** Builds the ZIP of the plugin in {@link dir}. */
export async function buildPlugin(dir: string): Promise<BuiltPlugin> {
    const manifest: unknown = JSON.parse(
        await readFile(join(dir, ManifestFile), 'utf8'),
    )
    validateManifest(manifest)

    const entry = await findEntry(dir)
    const script = await buildPluginScript(entry)
    const screenshots = await readScreenshots(dir, manifest)

    // Only the store shows them, and the paths mean nothing on the phone
    const { tags, screenshots: _, ...rest } = manifest
    const distManifest = { ...rest, dist: { script: ScriptFile } }

    return {
        manifest,
        screenshots,
        file: `${manifest.id}-${manifest.version}.zip`,
        zip: createZip([
            {
                name: ManifestFile,
                data: Buffer.from(JSON.stringify(distManifest, null, 2)),
            },
            { name: ScriptFile, data: Buffer.from(script) },
        ]),
    }
}

/** The beginning of a file that each kind of picture has. */
const Signatures: Record<string, (data: Buffer) => boolean> = {
    '.png': data =>
        data
            .subarray(0, 8)
            .equals(
                Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            ),
    '.jpg': data => data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff,
    '.gif': data => /^GIF8[79]a$/.test(data.toString('latin1', 0, 6)),
    '.webp': data =>
        data.toString('latin1', 0, 4) === 'RIFF' &&
        data.toString('latin1', 8, 12) === 'WEBP',
}
Signatures['.jpeg'] = Signatures['.jpg']!

/** Reads the screenshots that {@link manifest} names, and names their files in the release. */
async function readScreenshots(dir: string, manifest: SourceManifest) {
    const screenshots: Asset[] = []

    for (const [index, path] of (manifest.screenshots ?? []).entries()) {
        const extension = extname(path).toLowerCase()

        let data: Buffer
        try {
            data = await readFile(join(dir, path))
        } catch {
            throw new Error(`The screenshot ${path} is missing`)
        }

        if (data.length > MaxScreenshotSize)
            throw new Error(
                `The screenshot ${path} is larger than ${MaxScreenshotSize / 1024} KB`,
            )
        if (!Signatures[extension]?.(data))
            throw new Error(
                `The screenshot ${path} is no ${extension.slice(1).toUpperCase()} file`,
            )

        screenshots.push({
            name: `${manifest.id}-screenshot-${index + 1}${extension}`,
            data,
        })
    }

    return screenshots
}

/**
 * Creates the index of a repository holding the plugins and the themes.
 *
 * @param url The folder the files are served from.
 * @param info The name, description and icon of the repository.
 */
export function createRepositoryIndex(
    plugins: BuiltPlugin[],
    url: string,
    info: object,
    themes: BuiltTheme[] = [],
) {
    if (!/^https?:\/\//.test(url))
        throw new Error(`"${url}" must be an http or https address`)

    const urlOf = (file: string) =>
        `${url.replace(/\/+$/, '')}/${encodeURIComponent(file)}`

    return {
        format: 1,
        ...info,
        plugins: Object.fromEntries(
            plugins.map(({ manifest, file, zip, screenshots, updated }) => {
                const {
                    format,
                    id,
                    version,
                    dependencies,
                    tags,
                    screenshots: _,
                    ...details
                } = manifest

                return [
                    id,
                    {
                        ...details,
                        ...(tags?.length && { tags }),
                        ...(screenshots.length && {
                            screenshots: screenshots.map(({ name }) =>
                                urlOf(name),
                            ),
                        }),
                        ...(updated && { updated }),
                        channels: { latest: version },
                        versions: {
                            [version]: {
                                url: urlOf(file),
                                sha256: createHash('sha256')
                                    .update(zip)
                                    .digest('hex'),
                                size: zip.length,
                                dependencies,
                            },
                        },
                    },
                ]
            }),
        ),
        // Only repositories with themes have the key, so older indexes stay the same
        ...(themes.length && {
            themes: Object.fromEntries(
                themes.map(({ theme, file, updated }) => [
                    theme.id,
                    { theme, url: urlOf(file), ...(updated && { updated }) },
                ]),
            ),
        }),
    }
}

async function listPlugins(sourceDir: string) {
    const names: string[] = []

    for (const entry of await readdir(sourceDir, { withFileTypes: true }))
        if (
            entry.isDirectory() &&
            (await exists(join(sourceDir, entry.name, ManifestFile)))
        )
            names.push(entry.name)

    return names.sort()
}

/** The file that the script of the plugin in {@link dir} starts from. */
export async function findEntry(dir: string) {
    for (const name of EntryFiles) {
        const path = join(dir, name)
        if (await exists(path)) return path
    }

    throw new Error(`${EntryFiles.join(' or ')} is missing`)
}

async function main(names: string[]) {
    const url = takeOption(names, '--url')
    const outDir = takeOption(names, '--out') ?? DefaultOutDir

    const unknown = names.find(name => name.startsWith('-'))
    if (unknown) throw new Error(`Unknown option ${unknown}`)

    const plugins = await buildPlugins(SourceDir, names)
    // Only the whole repository has its themes
    const themes = names.length ? [] : await buildThemes(ThemesDir)

    await mkdir(outDir, { recursive: true })
    for (const file of await readdir(outDir)) await rm(join(outDir, file))

    const assets: Asset[] = [
        ...plugins.flatMap(({ file, zip, screenshots }) => [
            { name: file, data: zip },
            ...screenshots,
        ]),
        ...themes.map(({ theme, file }) => ({
            name: file,
            data: Buffer.from(`${JSON.stringify(theme, null, 2)}\n`),
        })),
    ]
    for (const { name, data } of assets) {
        await writeFile(join(outDir, name), data)
        console.info(chalk.cyanBright(`${name} (${data.length} bytes)`))
    }

    if (url) {
        const info = JSON.parse(
            await readFile(join(SourceDir, RepositoryFile), 'utf8'),
        )
        const index = createRepositoryIndex(plugins, url, info, themes)
        await writeFile(
            join(outDir, 'index.json'),
            `${JSON.stringify(index, null, 2)}\n`,
        )
        console.info(chalk.cyanBright('index.json'))
    }

    console.info(
        chalk.greenBright(
            `Built ${plugins.length} plugin(s) and ${themes.length} theme(s)`,
        ),
    )
}

/** Removes an option and its value from the arguments. */
export function takeOption(args: string[], name: string): string | undefined {
    const index = args.indexOf(name)
    if (index === -1) return

    const [, value] = args.splice(index, 2)
    if (!value || value.startsWith('-'))
        throw new Error(`${name} needs a value`)
    return value
}

if (import.meta.main)
    main(process.argv.slice(2)).catch(error => {
        console.error(chalk.red(error.message))
        process.exitCode = 1
    })
