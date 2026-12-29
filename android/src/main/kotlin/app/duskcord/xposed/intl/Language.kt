package app.duskcord.xposed.intl

import app.duskcord.xposed.DuskcordJson
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.util.Locale

/** A language that the loader has its own texts in. The bundle has the same list, see `docs/languages.md`. */
internal enum class Language(val texts: Texts, val nativeName: String) {
    EN(EnglishTexts, "English"),
    TR(TurkishTexts, "Türkçe");

    /** The code the bundle saves, such as `tr`. */
    val code get() = name.lowercase(Locale.ROOT)

    companion object {
        /** The language of a locale such as `tr`, `tr-TR` or `en_US`, or `null` if there are no texts in it. */
        fun of(locale: String?): Language? {
            val code = locale?.trim()?.lowercase(Locale.ROOT)?.split('-', '_')?.first() ?: return null
            return entries.find { it.name.lowercase(Locale.ROOT) == code }
        }
    }
}

/** What the bundle keeps about the language, see `bundle/src/intl/store.ts`. */
@Serializable
private data class SavedLanguage(val format: Int = 1, val chosen: String? = null, val discord: String? = null)

/**
 * The language file of the bundle.
 *
 * The file is missing until Discord has started once. That is when the phone's language counts,
 * as the loader may have to ask about the network before anyone can log in.
 *
 * Only Duskcord's pages in Phoenix write it, as the bundle doesn't run there.
 */
internal class LanguageFile(
    private val file: File,
    private val phoneLocale: () -> String = { Locale.getDefault().toLanguageTag() },
) {
    private fun saved() = try {
        if (file.isFile) DuskcordJson.decodeFromString<SavedLanguage>(file.readText()) else null
    } catch (_: Exception) {
        // A broken file says nothing
        null
    }

    /** The user's choice, else the language of Discord, else the one of the phone. English if there are no texts in it. */
    fun read(): Language {
        val saved = saved()
        return Language.of(saved?.chosen) ?: Language.of(saved?.discord ?: phoneLocale()) ?: Language.EN
    }

    /** The language the user chose, or null to follow Discord. */
    fun chosen(): Language? = Language.of(saved()?.chosen)

    /** Keeps the user's choice, or null to follow Discord. Discord's language stays as the bundle saw it. */
    fun choose(language: Language?) {
        val saved = SavedLanguage(chosen = language?.code, discord = saved()?.discord)
        file.parentFile?.mkdirs()
        val temporary = File(file.path + ".tmp")
        temporary.writeText(WRITER.encodeToString(saved))
        if (!temporary.renameTo(file)) {
            file.writeText(temporary.readText())
            temporary.delete()
        }
    }

    private companion object {
        /** Writes every field, as the bundle does. */
        val WRITER = Json { encodeDefaults = true }
    }
}

/** The loader's own texts in the language of the app. */
internal object LoaderTexts {
    /** Set once, when the loader starts. */
    @Volatile
    var file: LanguageFile? = null

    /** Read anew each time, as the user can change the language while the app runs. A dialog should read it once. */
    val current: Texts
        get() = (file?.read() ?: Language.of(Locale.getDefault().toLanguageTag()) ?: Language.EN).texts
}
