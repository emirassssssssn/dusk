package app.duskcord.xposed.phoenix.settings

import java.io.File
import java.nio.file.Files
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PageFilesTest {
    private val dir: File = Files.createTempDirectory("page-files").toFile()
    private val themesJson = File(dir, "themes.json")
    private val themes = ThemesFile(themesJson)

    @AfterTest
    fun cleanUp() {
        dir.deleteRecursively()
    }

    private fun theme(id: String, extra: String = "") = """{"format":1,"id":"$id","name":"Theme $id"$extra}"""

    @Test
    fun `copies a theme of Duskcord as the other client writes it`() {
        val expected = """
            {
              "format": 1,
              "id": "black-mint",
              "name": "Black Mint",
              "description": "Pure black for OLED screens, with mint",
              "author": "Duskcord",
              "version": "1.0.0",
              "base": "onyx",
              "palette": {
                "accent": "#1f9d80"
              }
            }
        """.trimIndent()
        assertEquals(expected, themes.text("black-mint"))
        assertTrue(themes.text("duskcord")!!.contains("\"background\": \"#2b283a\",\n    \"text\""))
        assertNull(themes.text("missing"))
    }

    @Test
    fun `copies an added theme as it was saved`() {
        themesJson.writeText("""{"format":1,"installed":[${theme("sunset", ""","version":"2.0"""")}]}""")
        val expected = """
            {
              "format": 1,
              "id": "sunset",
              "name": "Theme sunset",
              "version": "2.0"
            }
        """.trimIndent()
        assertEquals(expected, themes.text("sunset"))
    }

    @Test
    fun `reads added themes as the other client loads them`() {
        val installed = listOf(
            // No version: the first one
            theme("plain"),
            theme("with-settings", ""","version":"1.2.3","settings":[{"id":"size"}]"""),
            theme("empty-settings", ""","settings":[]"""),
            // Versions the other client refuses
            theme("long-version", ""","version":"1.2.3.4""""),
            theme("text-version", ""","version":"new""""),
            theme("number-version", ""","version":2"""),
        )
        themesJson.writeText("""{"format":1,"installed":[${installed.joinToString(",")}]}""")
        val added = themes.read().added
        assertEquals(listOf("plain", "with-settings", "empty-settings"), added.map { it.id })
        assertEquals(listOf("1.0.0", "1.2.3", "1.0.0"), added.map { it.version })
        assertEquals(listOf(false, true, false), added.map { it.hasSettings })
    }

    @Test
    fun `the built-in themes never have settings`() {
        assertFalse(BUILT_IN_THEMES.any { it.hasSettings })
    }
}
