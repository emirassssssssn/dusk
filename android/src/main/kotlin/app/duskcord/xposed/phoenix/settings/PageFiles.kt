package app.duskcord.xposed.phoenix.settings

import app.duskcord.core.DuskcordJson
import java.io.File
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull

/*
 * The files of Duskcord's own settings in `files/duskcord`, which both clients use. Phoenix reads and writes them in
 * the formats of the bundle, and keeps what it doesn't know of them as it is.
 */

/** Writes [text] to a file next to [file] first, so a crash never leaves half a file. */
internal fun writeTextSafely(file: File, text: String) {
    file.parentFile?.mkdirs()
    val temporary = File(file.path + ".tmp")
    temporary.writeText(text)
    if (!temporary.renameTo(file)) {
        file.writeText(text)
        temporary.delete()
    }
}

private fun readObject(file: File): JsonObject? = try {
    if (file.isFile) DuskcordJson.parseToJsonElement(file.readText()) as? JsonObject else null
} catch (_: Exception) {
    // A broken file says nothing, as in the bundle
    null
}

private fun JsonElement?.string() = (this as? JsonPrimitive)?.takeIf { it.isString }?.content

/** The switches of `preferences.json`. The file holds only the values that differ from their defaults. */
internal class PreferencesFile(private val file: File) {
    fun read(): Map<Preference, Boolean> {
        val saved = readObject(file)
        return Preference.entries.associateWith { preference ->
            (saved?.get(preference.key) as? JsonPrimitive)?.booleanOrNull ?: preference.default
        }
    }

    fun write(preference: Preference, on: Boolean) {
        val saved = readObject(file).orEmpty().toMutableMap()
        if (on == preference.default) saved.remove(preference.key) else saved[preference.key] = JsonPrimitive(on)
        writeTextSafely(file, JsonObject(saved).toString())
    }
}

/** The rules of the style engine in `styles.json`, and whether styles are on. A missing `enabled` counts as on. */
internal class StylesFile(private val file: File) {
    fun read(): StylesView {
        val saved = readObject(file)
        val enabled = (saved?.get("enabled") as? JsonPrimitive)?.booleanOrNull != false
        return StylesView(enabled, saved?.get("sheet").string().orEmpty())
    }

    /** Turns styles off and keeps the rules, as the other client does in recovery mode. */
    fun turnOff() = write(read().copy(enabled = false))

    fun clear() = write(read().copy(sheet = ""))

    private fun write(styles: StylesView) = writeTextSafely(
        file,
        JsonObject(
            mapOf(
                "format" to JsonPrimitive(1),
                "enabled" to JsonPrimitive(styles.enabled),
                "sheet" to JsonPrimitive(styles.sheet),
            ),
        ).toString(),
    )
}

/** A theme of Duskcord with its base and colors, which a copy of it holds. */
private class BuiltInTheme(val view: ThemeView, val base: String, val palette: List<Pair<String, String>>) {
    /** The theme as `JSON.stringify(theme, null, 2)` writes it, with the fields in the order of the bundle. */
    fun text() = prettyJson(
        JsonObject(
            linkedMapOf(
                "format" to JsonPrimitive(1),
                "id" to JsonPrimitive(view.id),
                "name" to JsonPrimitive(view.name),
                "description" to JsonPrimitive(view.description),
                "author" to JsonPrimitive(view.author),
                "version" to JsonPrimitive(view.version),
                "base" to JsonPrimitive(base),
                "palette" to JsonObject(
                    palette.associateTo(LinkedHashMap()) { (key, value) -> key to JsonPrimitive(value) },
                ),
            ),
        ),
    )
}

private fun builtInTheme(
    id: String,
    name: String,
    description: String,
    base: String,
    vararg palette: Pair<String, String>,
) = BuiltInTheme(
    ThemeView(id, name, "Duskcord", "1.0.0", description, builtIn = true, origin = null, hasStyles = false),
    base,
    palette.toList(),
)

/** Duskcord's themes, as `bundle/src/themes/builtin.ts` has them. `BundleTextsTest` fails when the two differ. */
private val BUILT_IN = listOf(
    builtInTheme(
        "duskcord", "Duskcord", "Lavender on a dusk sky, like the logo", "ash",
        "background" to "#2b283a", "text" to "#f7f1ee", "accent" to "#c9bfe6",
    ),
    builtInTheme(
        "deep-sea", "Deep Sea", "Dark blue with a bright teal", "dark",
        "background" to "#0c1b26", "accent" to "#1c93ad",
    ),
    builtInTheme(
        "nightfall", "Nightfall", "The sky right after sunset", "dark",
        "background" to "#15172b", "accent" to "#7c6cf0",
    ),
    builtInTheme("pine", "Pine", "A quiet forest green", "dark", "background" to "#121c17", "accent" to "#348f61"),
    builtInTheme(
        "ember", "Ember", "Warm brown with glowing orange", "dark",
        "background" to "#1e1613", "accent" to "#d2602f",
    ),
    builtInTheme(
        "sakura", "Sakura", "Dark plum with pink blossoms", "dark",
        "background" to "#20161e", "accent" to "#d25688",
    ),
    builtInTheme("black-mint", "Black Mint", "Pure black for OLED screens, with mint", "onyx", "accent" to "#1f9d80"),
    builtInTheme(
        "paper", "Paper", "Light and warm, like a book", "light",
        "background" to "#f8f2e6", "text" to "#3b3128", "accent" to "#b4532a",
    ),
    builtInTheme(
        "frost", "Frost", "Light and cool, like a winter morning", "light",
        "background" to "#f0f5fa", "text" to "#22303d", "accent" to "#2c72b8",
    ),
)

internal val BUILT_IN_THEMES = BUILT_IN.map { it.view }

private val THEME_ID = Regex("^[a-z0-9]+(?:-[a-z0-9]+)*$")

/** A version of a theme, as `bundle/src/themes/parse.ts` takes it. */
private val THEME_VERSION = Regex("^\\d{1,4}(\\.\\d{1,4}){0,2}$")

/** The version of a theme that names none. */
private const val DEFAULT_THEME_VERSION = "1.0.0"

/**
 * The themes of `themes.json`: the one that is on, the ones that the user added, where they came from, and the values
 * of their settings. Phoenix only chooses a theme of Duskcord and removes added themes, as the other client allows in
 * recovery mode, where themes don't show either.
 */
internal class ThemesFile(private val file: File) {
    fun read(): ThemesView {
        val saved = readObject(file)
        val added = added(saved)
        val sources = saved?.get("sources") as? JsonObject
        val views = added.map { theme ->
            val id = theme.getValue("id").string()!!
            ThemeView(
                id = id,
                name = theme["name"].string().orEmpty(),
                author = theme["author"].string()?.takeIf { it.isNotEmpty() },
                // A theme without a version has the first one, as the other client reads it
                version = theme["version"].string() ?: DEFAULT_THEME_VERSION,
                description = theme["description"].string()?.takeIf { it.isNotEmpty() },
                builtIn = false,
                origin = originOf(sources?.get(id)),
                hasStyles = !theme["styles"].string().isNullOrBlank(),
                hasSettings = (theme["settings"] as? JsonArray)?.isNotEmpty() == true,
            )
        }
        val active = saved?.get("active").string()?.takeIf { id ->
            BUILT_IN_THEMES.any { it.id == id } || views.any { it.id == id }
        }
        return ThemesView(active, BUILT_IN_THEMES, views)
    }

    /** Turns on a theme of Duskcord, or Discord's own colors with null. */
    fun choose(id: String?) {
        require(id == null || BUILT_IN_THEMES.any { it.id == id }) { "Only a theme of Duskcord can be chosen here" }
        val saved = readObject(file)
        if (saved == null && id == null) return
        val next = (saved ?: newFile()).toMutableMap()
        next["active"] = id?.let(::JsonPrimitive) ?: JsonNull
        writeTextSafely(file, JsonObject(next).toString())
    }

    /** Removes an added theme with its source and settings. Discord's own colors come back if it was on. */
    fun remove(id: String) {
        val saved = readObject(file) ?: return
        val next = saved.toMutableMap()
        val installed = saved["installed"] as? JsonArray ?: JsonArray(emptyList())
        next["installed"] = JsonArray(installed.filterNot { (it as? JsonObject)?.get("id").string() == id })
        for (key in listOf("sources", "settings")) {
            val values = saved[key] as? JsonObject ?: continue
            next[key] = JsonObject(values - id)
        }
        if (saved["active"].string() == id) next["active"] = JsonNull
        writeTextSafely(file, JsonObject(next).toString())
    }

    /** A theme as text, as `JSON.stringify(theme, null, 2)` writes it: one of Duskcord, or one that the user added. */
    fun text(id: String): String? = BUILT_IN.firstOrNull { it.view.id == id }?.text()
        ?: added(readObject(file)).firstOrNull { it["id"].string() == id }?.let(::prettyJson)

    /**
     * Added themes that the other client would load: with an ID, a name, and a version of the right form or none, the
     * first of each ID.
     */
    private fun added(saved: JsonObject?): List<JsonObject> {
        val installed = saved?.get("installed") as? JsonArray ?: return emptyList()
        val seen = mutableSetOf<String>()
        return installed.mapNotNull { element ->
            val theme = element as? JsonObject ?: return@mapNotNull null
            val id = theme["id"].string() ?: return@mapNotNull null
            val version = theme["version"]
            val valid = THEME_ID.matches(id) && theme["name"].string() != null &&
                (version == null || version.string()?.let(THEME_VERSION::matches) == true)
            if (!valid || BUILT_IN_THEMES.any { it.id == id } || !seen.add(id)) null else theme
        }
    }

    private fun originOf(source: JsonElement?): ThemeOrigin? {
        val value = source as? JsonObject ?: return null
        return when (val kind = value["kind"].string()) {
            "repository" -> value["url"].string()
                ?.takeIf { it.startsWith("https://") || it.startsWith("http://") }
                ?.let { ThemeOrigin(kind, it) }

            "clipboard", "file", "chat" -> ThemeOrigin(kind)
            else -> null
        }
    }

    private fun newFile() = JsonObject(mapOf("format" to JsonPrimitive(1), "installed" to JsonArray(emptyList())))
}

/** [element] as `JSON.stringify(element, null, 2)` writes it. */
internal fun prettyJson(element: JsonElement, indent: String = ""): String {
    val inner = "$indent  "
    return when (element) {
        is JsonObject -> if (element.isEmpty()) {
            "{}"
        } else {
            element.entries.joinToString(",\n", "{\n", "\n$indent}") { (key, value) ->
                "$inner${JsonPrimitive(key)}: ${prettyJson(value, inner)}"
            }
        }

        is JsonArray -> if (element.isEmpty()) {
            "[]"
        } else {
            element.joinToString(",\n", "[\n", "\n$indent]") { "$inner${prettyJson(it, inner)}" }
        }

        else -> element.toString()
    }
}
