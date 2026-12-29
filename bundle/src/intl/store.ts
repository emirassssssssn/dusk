import {
    existsSync,
    getConstants,
    readFileSync,
    writeFile,
} from '@duskcord/modules/native/fs'
import {
    chooseLanguage,
    getChosenLanguage,
    setDiscordLocale,
} from '@duskcord/utils/intl'
import type { Language } from '@duskcord/utils/intl'

interface SavedLanguage {
    format: 1
    /** The language the user chose, or `null` to follow Discord. */
    chosen: Language | null
    /** Discord's locale when it was last seen, for texts shown before Discord says it. */
    discord: string | null
}

let seen: string | null = null

/** Has to be synchronous, as texts are shown before Discord knows its language. */
export function loadLanguage() {
    try {
        const path = getPath()
        if (!existsSync(path)) return

        const saved: Partial<SavedLanguage> = JSON.parse(readFileSync(path))

        seen = typeof saved.discord === 'string' ? saved.discord : null
        setDiscordLocale(seen)
        chooseLanguage(saved.chosen ?? null)
    } catch (e) {
        console.error('Failed to load the language', e)
    }
}

/**
 * Sets the language of Duskcord's texts, and keeps the choice.
 *
 * @param language `null` to follow Discord.
 */
export function setLanguage(language: Language | null) {
    chooseLanguage(language)
    return save()
}

/** Follows Discord's locale, and keeps it for the next start. */
export function followDiscordLocale(locale: unknown) {
    if (typeof locale !== 'string' || locale === seen) return

    seen = locale
    setDiscordLocale(locale)
    save().catch(e => console.error('Failed to save the language', e))
}

const getPath = () => `${getConstants().files}/duskcord/language.json`

let saving: Promise<unknown> = Promise.resolve()

/** One after the other, so the last change is what stays. */
function save() {
    const write = async () => {
        const saved: SavedLanguage = {
            format: 1,
            chosen: getChosenLanguage(),
            discord: seen,
        }
        await writeFile(getPath(), JSON.stringify(saved))
    }

    const result = saving.then(write)
    saving = result.catch(() => {})
    return result
}
