package app.duskcord.xposed.intl

import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class LanguageTest {
    private val directory = createTempDirectory("language").toFile()
    private val file = File(directory, "duskcord/language.json")

    private fun languageFile(phone: String = "en-US") = LanguageFile(file) { phone }

    private fun save(text: String) {
        file.parentFile!!.mkdirs()
        file.writeText(text)
    }

    @AfterTest
    fun cleanUp() {
        directory.deleteRecursively()
    }

    @Test
    fun `finds the language of a locale`() {
        assertEquals(Language.TR, Language.of("tr"))
        assertEquals(Language.TR, Language.of("tr-TR"))
        assertEquals(Language.TR, Language.of("TR_tr"))
        assertEquals(Language.EN, Language.of("en-GB"))
        assertEquals(Language.EN, Language.of(" en "))
    }

    @Test
    fun `has no language for a locale without texts`() {
        assertNull(Language.of(null))
        assertNull(Language.of(""))
        assertNull(Language.of("de"))
        assertNull(Language.of("trk"))
    }

    @Test
    fun `uses the phone's language before Discord has started once`() {
        assertEquals(Language.TR, languageFile(phone = "tr-TR").read())
        assertEquals(Language.EN, languageFile(phone = "en-US").read())
        assertEquals(Language.EN, languageFile(phone = "de-DE").read())
    }

    @Test
    fun `the user's choice comes first`() {
        save("""{"format":1,"chosen":"tr","discord":"en-US"}""")
        assertEquals(Language.TR, languageFile(phone = "en-US").read())

        save("""{"format":1,"chosen":"en","discord":"tr"}""")
        assertEquals(Language.EN, languageFile(phone = "tr-TR").read())
    }

    @Test
    fun `follows Discord without a choice`() {
        save("""{"format":1,"chosen":null,"discord":"tr"}""")
        assertEquals(Language.TR, languageFile(phone = "en-US").read())

        save("""{"format":1,"chosen":null,"discord":"en-US"}""")
        assertEquals(Language.EN, languageFile(phone = "tr-TR").read())
    }

    @Test
    fun `is English when Discord is in a language without texts, like the bundle`() {
        save("""{"format":1,"chosen":null,"discord":"de"}""")
        assertEquals(Language.EN, languageFile(phone = "tr-TR").read())
    }

    @Test
    fun `uses the phone's language while Discord's is unknown`() {
        save("""{"format":1,"chosen":null,"discord":null}""")
        assertEquals(Language.TR, languageFile(phone = "tr-TR").read())

        save("""{"format":1}""")
        assertEquals(Language.TR, languageFile(phone = "tr-TR").read())
    }

    @Test
    fun `skips a choice that isn't a language`() {
        save("""{"format":1,"chosen":"xx","discord":"tr"}""")
        assertEquals(Language.TR, languageFile(phone = "en-US").read())
    }

    @Test
    fun `a broken file counts as none`() {
        save("{")
        assertEquals(Language.TR, languageFile(phone = "tr-TR").read())

        save("""{"chosen":5}""")
        assertEquals(Language.TR, languageFile(phone = "tr-TR").read())

        save("")
        assertEquals(Language.EN, languageFile(phone = "en-US").read())
    }

    @Test
    fun `sees a change of the file`() {
        val languageFile = languageFile(phone = "en-US")
        assertEquals(Language.EN, languageFile.read())

        save("""{"format":1,"chosen":"tr","discord":"en-US"}""")
        assertEquals(Language.TR, languageFile.read())
    }

    @Test
    fun `keeps a choice as the bundle does`() {
        save("""{"format":1,"chosen":null,"discord":"en-US"}""")
        val languageFile = languageFile(phone = "en-US")

        languageFile.choose(Language.TR)
        assertEquals("""{"format":1,"chosen":"tr","discord":"en-US"}""", file.readText())
        assertEquals(Language.TR, languageFile.chosen())
        assertEquals(Language.TR, languageFile.read())

        languageFile.choose(null)
        assertEquals("""{"format":1,"chosen":null,"discord":"en-US"}""", file.readText())
        assertNull(languageFile.chosen())
        assertEquals(Language.EN, languageFile.read())
        assertTrue(directory.walk().none { it.name.endsWith(".tmp") })
    }

    @Test
    fun `keeps a choice before Discord has started once`() {
        val languageFile = languageFile(phone = "tr-TR")
        languageFile.choose(Language.EN)
        assertEquals("""{"format":1,"chosen":"en","discord":null}""", file.readText())
        assertEquals(Language.EN, languageFile.read())
    }

    @Test
    fun `every language has its own texts`() {
        assertEquals(EnglishTexts, Language.EN.texts)
        assertEquals(TurkishTexts, Language.TR.texts)
        assertEquals(Language.entries.size, Language.entries.map { it.texts }.toSet().size)
    }

    @Test
    fun `the question about the network keeps its three points and the way to the setting`() {
        for (language in Language.entries) {
            val message = language.texts.blockedMessage
            assertEquals(3, message.lines().count { it.startsWith("• ") }, language.name)
            assertTrue(" > Duskcord > " in message, language.name)
            assertTrue(message.lines().none { it.startsWith(" ") }, language.name)
        }
    }
}
