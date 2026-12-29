package app.duskcord.xposed.intl

import app.duskcord.xposed.DuskcordJson
import kotlinx.serialization.Serializable
import java.io.File
import java.util.Locale

/** A language that the loader has its own texts in. The bundle has the same list, see `docs/languages.md`. */
internal enum class Language(val texts: Texts) {
    EN(EnglishTexts),
    TR(TurkishTexts);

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
private data class SavedLanguage(val chosen: String? = null, val discord: String? = null)

/**
 * The language file of the bundle, which the loader only reads.
 *
 * The file is missing until Discord has started once. That is when the phone's language counts,
 * as the loader may have to ask about the network before anyone can log in.
 */
internal class LanguageFile(
    private val file: File,
    private val phoneLocale: () -> String = { Locale.getDefault().toLanguageTag() },
) {
    /** The user's choice, else the language of Discord, else the one of the phone. English if there are no texts in it. */
    fun read(): Language {
        val saved = try {
            if (file.isFile) DuskcordJson.decodeFromString<SavedLanguage>(file.readText()) else null
        } catch (_: Exception) {
            // A broken file says nothing
            null
        }

        return Language.of(saved?.chosen) ?: Language.of(saved?.discord ?: phoneLocale()) ?: Language.EN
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
