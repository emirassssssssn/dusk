import { MaxCodeLength } from './language/syntax'

/**
 * All themes as one text, to keep them somewhere else, or to move them to another phone.
 *
 * Only the code is in it. The sites that a theme may load pictures from have to be allowed again, as that is the
 * decision of the person who has the phone.
 */

const Key = 'betterThemesBackup'
const MaxThemes = 200

export const createBackup = (themes: readonly { code: string }[]): string =>
    JSON.stringify({ [Key]: 1, themes: themes.map(({ code }) => code) })

/** The codes of the themes in a backup, or nothing if the text is no backup. */
export function readBackup(text: string): string[] | undefined {
    const trimmed = text.trim()
    if (!trimmed.startsWith('{') || !trimmed.includes(Key)) return

    let value: unknown
    try {
        value = JSON.parse(trimmed)
    } catch {
        return
    }
    if (typeof value !== 'object' || value === null) return
    const { themes } = value as { themes?: unknown }
    if (!(Key in value) || !Array.isArray(themes)) return

    return themes
        .filter(
            (code): code is string =>
                typeof code === 'string' && code.trim() !== '',
        )
        .slice(0, MaxThemes)
        .map(code => code.slice(0, MaxCodeLength))
}
