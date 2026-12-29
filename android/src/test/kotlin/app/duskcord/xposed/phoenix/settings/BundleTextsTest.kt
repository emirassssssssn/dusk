package app.duskcord.xposed.phoenix.settings

import app.duskcord.core.DuskcordJson
import java.io.File
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** The texts that Duskcord's pages in Phoenix copy from the bundle, which must stay the same in both clients. */
class BundleTextsTest {
    private val sources = File(checkNotNull(System.getProperty("duskcord.bundleSources")))

    /** A string of TypeScript in single or double quotes, and its text. */
    private val string = """'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)""""

    private fun MatchResult.text(first: Int) = unescape(groupValues[first].ifEmpty { groupValues[first + 1] })

    private fun unescape(text: String) = text.replace(Regex("""\\(.)""")) { match ->
        when (val char = match.groupValues[1]) {
            "n" -> "\n"
            else -> char
        }
    }

    /** The entries of `export const <name>: Record<string, string> = { ... }` in [path]. */
    private fun record(path: String, name: String): Map<String, String> {
        val text = File(sources, path).readText().replace("\r\n", "\n")
        val start = text.indexOf("export const $name")
        assertTrue(start >= 0, "$name is missing in $path")
        val open = text.indexOf('{', start)
        val body = text.substring(open + 1, text.indexOf("\n}", open))
            .lines()
            .filterNot { it.trim().startsWith("//") }
            .joinToString("\n")
        val entry = Regex("""(?:$string|([A-Za-z_${'$'}][\w${'$'}]*))\s*:\s*(?:$string)""")
        return entry.findAll(body).associate { match ->
            val key = if (match.groupValues[3].isNotEmpty()) match.groupValues[3] else match.text(1)
            key to match.text(4)
        }
    }

    @Test
    fun `the built-in themes are the bundle's`() {
        val text = File(sources, "themes/builtin.ts").readText()
        fun values(field: String) = Regex("""\b$field:\s*(?:$string)""").findAll(text).map { it.text(1) }.toList()
        val fields = listOf("id", "name", "description", "author", "version").map(::values)
        val bundle = fields.first().indices.map { index -> fields.map { it[index] } }
        assertEquals(bundle, BUILT_IN_THEMES.map { listOf(it.id, it.name, it.description, it.author, it.version) })
    }

    @Test
    fun `a copy of a built-in theme has the bundle's base and colors`() {
        val text = File(sources, "themes/builtin.ts").readText().replace("\r\n", "\n")
        val theme = Regex(
            """\bid:\s*(?:$string).*?\bbase:\s*(?:$string),\s*palette:\s*\{([^}]*)}""",
            RegexOption.DOT_MATCHES_ALL,
        )
        val color = Regex("""(\w+):\s*(?:$string)""")
        val bundle = theme.findAll(text).associate { match ->
            val palette = color.findAll(match.groupValues[5]).map { it.groupValues[1] to it.text(2) }.toList()
            match.text(1) to (match.text(3) to palette)
        }
        val file = ThemesFile(File(checkNotNull(System.getProperty("java.io.tmpdir")), "no-themes-here.json"))
        val copies = BUILT_IN_THEMES.associate { builtIn ->
            val copy = DuskcordJson.parseToJsonElement(checkNotNull(file.text(builtIn.id))).jsonObject
            val palette = copy.getValue("palette").jsonObject.map { (key, value) -> key to value.jsonPrimitive.content }
            builtIn.id to (copy.getValue("base").jsonPrimitive.content to palette)
        }
        assertEquals(BUILT_IN_THEMES.size, bundle.size)
        assertEquals(bundle, copies)
    }

    @Test
    fun `the Turkish texts of plugins, themes and the network engine are the bundle's`() {
        assertEquals(record("plugins/messages.ts", "pluginsTr"), TurkishPageTexts.PLUGIN_TEXTS)
        assertEquals(record("themes/messages.tr.ts", "descriptionsTr"), TurkishPageTexts.THEME_DESCRIPTIONS)
        assertEquals(record("plugins/start/settings/messages.tr.ts", "nativeTr"), TurkishPageTexts.ENGINE_TEXTS)
    }

    @Test
    fun `every theme of Duskcord has a Turkish description`() {
        for (theme in BUILT_IN_THEMES) {
            assertTrue(theme.description in TurkishPageTexts.THEME_DESCRIPTIONS, theme.id)
        }
    }
}
