import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chooseLanguage } from '@duskcord/utils/intl'
import { afterEach, describe, expect, test } from 'vitest'
import { pluginsTr, translatePlugin } from '../messages'

const plugins = fileURLToPath(new URL('..', import.meta.url))
const loader = fileURLToPath(
    new URL(
        '../../../../android/src/main/kotlin/app/duskcord/xposed/tweaks/plugins/internal/',
        import.meta.url,
    ),
)

/** Names that are the same in every language. */
const Same = ['Discord']

interface Person {
    links?: { title?: string }[]
}

interface Manifest {
    name: string
    description: string
    author?: Person
    contributors?: Person[]
}

function manifestFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const path = join(directory, entry.name)

        if (entry.isDirectory()) return manifestFiles(path)
        return entry.name === 'manifest.json' ? [path] : []
    })
}

/** Texts of the manifests of the plugins in the bundle. */
function bundleTexts() {
    return manifestFiles(plugins).flatMap(file => {
        const manifest: Manifest = JSON.parse(readFileSync(file, 'utf8'))

        const people = [manifest.author ?? {}, ...(manifest.contributors ?? [])]

        return [
            manifest.name,
            manifest.description,
            ...people.flatMap(person =>
                (person.links ?? []).flatMap(link => link.title ?? []),
            ),
        ]
    })
}

/** Texts of the manifests of the loader's plugins. The example isn't part of a release. */
function loaderTexts() {
    return readdirSync(loader)
        .filter(name => name.endsWith('.kt') && name !== 'ExamplePlugin.kt')
        .flatMap(name =>
            [
                ...readFileSync(join(loader, name), 'utf8').matchAll(
                    /^\s+(?:name|description) = "([^"]+)",$/gm,
                ),
            ].map(match => match[1]!),
        )
}

afterEach(() => chooseLanguage(null))

describe('texts of the plugins that come with Duskcord', () => {
    test('finds their manifests', () => {
        expect(manifestFiles(plugins).length).toBeGreaterThanOrEqual(11)
        expect(bundleTexts()).toContain('Silent Typing')
        expect(loaderTexts()).toContain('Prevent OTA Updates')
        expect(loaderTexts().length).toBeGreaterThanOrEqual(8)
    })

    test('every name and description has a translation', () => {
        for (const text of [...bundleTexts(), ...loaderTexts()])
            if (!Same.includes(text)) expect(pluginsTr).toHaveProperty([text])
    })

    test('no translation is left over from a text that is gone', () => {
        const known = new Set([...bundleTexts(), ...loaderTexts()])

        for (const text of Object.keys(pluginsTr)) expect(known).toContain(text)
    })

    test('translates them, and leaves other plugins alone', () => {
        expect(translatePlugin('Silent Typing')).toBe('Silent Typing')

        chooseLanguage('tr')

        expect(translatePlugin('Silent Typing')).toBe(
            pluginsTr['Silent Typing'],
        )
        expect(translatePlugin("Somebody's Plugin")).toBe("Somebody's Plugin")
    })
})
