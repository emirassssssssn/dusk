import { readdir, readFile } from 'fs/promises'
import { basename, join } from 'path'
import { describeSheetErrorAt } from '../../src/styles/labels'
import { compileSheet } from '../../src/styles/sheet/compile'
import { BuiltInThemes } from '../../src/themes/builtin'
import { parseTheme } from '../../src/themes/parse'
import { sheetContextOf } from '../../src/themes/settings'
import { exists } from '../_shared'
import { lastChangeOf } from './git'
import type { SheetContext, SheetError } from '../../src/styles/sheet/parse'
import type { Theme } from '../../src/themes/types'

// The themes of a repository, see docs/themes.md

export const ThemeFile = 'theme.json'
export const StylesFile = 'styles.css'

export interface BuiltTheme {
    /** As Duskcord reads it, with only the keys that it knows. */
    theme: Theme
    /** The name of its file in the release of the repository. Never `index.json`, whatever the ID is. */
    file: string
    /** The day that its folder last changed in git. */
    updated?: string
}

/** Builds every theme in {@link sourceDir}, or only the named ones. */
export async function buildThemes(
    sourceDir: string,
    names: string[] = [],
): Promise<BuiltTheme[]> {
    const themes: BuiltTheme[] = []

    for (const name of names.length ? names : await listThemes(sourceDir)) {
        const dir = join(sourceDir, name)
        const built = await buildTheme(dir).catch(error => {
            throw new Error(`${name}: ${error.message}`, { cause: error })
        })

        const updated = lastChangeOf(dir)
        themes.push(updated ? { ...built, updated } : built)
    }

    return themes
}

/**
 * Reads the theme in {@link dir}: its `theme.json`, with the styles of its `styles.css` if it has one.
 * Checks it like Duskcord does when someone adds it, and its styles like the style engine does.
 */
export async function buildTheme(dir: string): Promise<BuiltTheme> {
    let value: unknown
    try {
        value = JSON.parse(await readFile(join(dir, ThemeFile), 'utf8'))
    } catch (error) {
        throw new Error(`${ThemeFile}: ${(error as Error).message}`)
    }

    const stylesPath = join(dir, StylesFile)
    if (await exists(stylesPath)) {
        if (typeof value === 'object' && value !== null && 'styles' in value)
            throw new Error(
                `"styles" is in ${ThemeFile} and in ${StylesFile}, keep one of them`,
            )
        // Anything else isn't a theme, which the check below says
        if (
            typeof value === 'object' &&
            value !== null &&
            !Array.isArray(value)
        )
            value = { ...value, styles: await readFile(stylesPath, 'utf8') }
    }

    const theme = parseTheme(value)

    if (basename(dir) !== theme.id)
        throw new Error(
            `The folder must have the name of the theme's ID, "${theme.id}"`,
        )
    if (BuiltInThemes.some(builtIn => builtIn.id === theme.id))
        throw new Error(
            `"${theme.id}" is the ID of a theme that comes with Duskcord`,
        )

    if (theme.styles) {
        const errors = findStyleProblems(theme.styles, sheetContextOf(theme))
        if (errors.length)
            throw new Error(
                [
                    `The styles have ${errors.length} problem(s):`,
                    ...errors.map(describeSheetErrorAt),
                ].join('\n'),
            )
    }

    return { theme, file: `theme-${theme.id}.json` }
}

/**
 * Problems of styles with any values of the settings: the rules of every `@if` block count, also of one that is off
 * by default. Only the count of rules goes by the defaults, as blocks that rule each other out never apply together.
 */
function findStyleProblems(
    styles: string,
    context: SheetContext,
): SheetError[] {
    const everyBranch = compileSheet(styles, {
        ...context,
        everyBranch: true,
    }).errors.filter(error => error.code !== 'too-many-rules')
    const withDefaults = compileSheet(styles, context).errors.filter(
        error => error.code === 'too-many-rules',
    )
    return [...everyBranch, ...withDefaults]
}

/** The folders of {@link sourceDir} that hold a theme. Nothing if it does not exist. */
export async function listThemes(sourceDir: string) {
    if (!(await exists(sourceDir))) return []

    const names: string[] = []
    for (const entry of await readdir(sourceDir, { withFileTypes: true }))
        if (
            entry.isDirectory() &&
            (await exists(join(sourceDir, entry.name, ThemeFile)))
        )
            names.push(entry.name)

    return names.sort()
}
