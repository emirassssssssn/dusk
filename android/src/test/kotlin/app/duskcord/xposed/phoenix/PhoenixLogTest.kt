package app.duskcord.xposed.phoenix

import java.io.File
import java.io.IOException
import java.nio.file.Files
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PhoenixLogTest {
    private val written = StringBuilder()
    private val log = PhoenixLog(now = { 0L }, maxWaiting = 3)
    private val dir: File = Files.createTempDirectory("phoenix-log").toFile()

    @AfterTest
    fun cleanUp() {
        dir.deleteRecursively()
    }

    private fun lines() = written.lines().filter { it.isNotEmpty() }

    @Test
    fun `lines wait for the file, then go after the header in order`() {
        log.add(PhoenixLog.Level.INFO, "first")
        log.add(PhoenixLog.Level.WARN, "second")
        assertEquals("", written.toString())

        log.open("--- header ---\n") { written.append(it) }
        val lines = lines()
        assertEquals("--- header ---", lines[0])
        assertTrue(lines[1].endsWith(" I [phoenix] first"), lines[1])
        assertTrue(lines[2].endsWith(" W [phoenix] second"), lines[2])
        assertEquals(3, lines.size)
    }

    @Test
    fun `lines after the start go to the file at once`() {
        log.open("") { written.append(it) }
        log.add(PhoenixLog.Level.ERROR, "now")
        assertTrue(lines().single().endsWith(" E [phoenix] now"))
    }

    @Test
    fun `dropped lines never reach a file`() {
        log.add(PhoenixLog.Level.INFO, "before")
        log.drop()
        log.add(PhoenixLog.Level.INFO, "after")
        // The user turns the switch on later, so the file starts with the lines after that
        log.open("--- header ---\n") { written.append(it) }
        assertEquals("--- header ---\n", written.toString())
        log.add(PhoenixLog.Level.INFO, "now")
        assertTrue(lines().last().endsWith(" I [phoenix] now"))
        assertEquals(2, lines().size)
    }

    @Test
    fun `a closed file gets no more lines, and opens only once at a time`() {
        log.open("first\n") { written.append(it) }
        log.open("second\n") { written.append(it) }
        assertTrue(log.writing)
        log.close()
        assertFalse(log.writing)
        log.add(PhoenixLog.Level.INFO, "lost")
        assertEquals(listOf("first"), lines())
    }

    @Test
    fun `the console keeps the newest lines, and its version grows`() {
        val console = PhoenixLog(now = { 0L }, maxRecent = 2)
        console.add(PhoenixLog.Level.INFO, "one")
        console.add(PhoenixLog.Level.WARN, "two")
        console.add(PhoenixLog.Level.ERROR, "three", IllegalStateException("broken"))
        assertEquals(listOf("two", "three"), console.lines().map { it.text.lines().first() })
        assertEquals(PhoenixLog.Level.ERROR, console.lines().last().level)
        assertTrue("java.lang.IllegalStateException: broken" in console.lines().last().text)
        assertEquals(3, console.version)

        // The file gets the lines that waited, also the ones that the console let go
        console.open("") { written.append(it) }
        assertTrue(lines().first().endsWith(" I [phoenix] one"), lines().first())
        // Clearing the console leaves the file alone
        val written = written.length
        console.clear()
        assertEquals(emptyList(), console.lines())
        assertEquals(4, console.version)
        assertEquals(written, this.written.length)
    }

    @Test
    fun `keeps only so many waiting lines`() {
        repeat(5) { log.add(PhoenixLog.Level.INFO, "line $it") }
        log.open("") { written.append(it) }
        assertEquals(listOf("line 0", "line 1", "line 2"), lines().map { it.substringAfter("[phoenix] ") })
    }

    @Test
    fun `a file that fails stops without an error`() {
        var tries = 0
        log.open("") {
            tries++
            error("full")
        }
        log.add(PhoenixLog.Level.INFO, "lost")
        log.add(PhoenixLog.Level.INFO, "lost too")
        assertEquals(1, tries)
    }

    @Test
    fun `a file that fails says why until it opens again`() {
        assertNull(log.failure)
        log.open("") { throw IOException("java.io.IOException: No space left on device\nmore") }
        assertEquals("No space left on device", log.failure)
        assertFalse(log.writing)
        log.close()
        assertEquals("No space left on device", log.failure)

        log.open("") { written.append(it) }
        assertNull(log.failure)
        assertTrue(log.writing)
    }

    @Test
    fun `a failure without a message names its kind`() {
        log.open("") { throw IllegalStateException() }
        assertEquals("IllegalStateException", log.failure)
    }

    @Test
    fun `a snapshot has the lines and their version`() {
        log.add(PhoenixLog.Level.INFO, "one")
        log.add(PhoenixLog.Level.WARN, "two")
        val (lines, version) = log.snapshot()
        assertEquals(listOf("one", "two"), lines.map { it.text })
        assertEquals(2L, version)
        log.clear()
        assertEquals(emptyList<PhoenixLog.Line>() to 3L, log.snapshot())
    }

    @Test
    fun `line breaks of Windows count as one`() {
        log.open("") { written.append(it) }
        log.add(PhoenixLog.Level.INFO, "two\r\nlines")
        assertTrue(written.endsWith(" I [phoenix] two\n    lines\n"), written.toString())
    }

    @Test
    fun `lines look like the ones of the console's files`() {
        log.open("") { written.append(it) }
        log.add(PhoenixLog.Level.INFO, "two\nlines")
        val text = written.toString()
        assertTrue(Regex("""\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3} I \[phoenix] two\n {4}lines\n""").matches(text), text)
    }

    @Test
    fun `an error gives its kind, its message and where it came from`() {
        log.open("") { written.append(it) }
        log.add(PhoenixLog.Level.ERROR, "failed", IllegalStateException("broken", IllegalArgumentException("inner")))
        val lines = lines()
        assertTrue(lines[0].endsWith(" E [phoenix] failed"))
        assertEquals("    java.lang.IllegalStateException: broken", lines[1])
        assertTrue(lines[2].startsWith("        at "), lines[2])
        assertTrue(lines.any { it == "    Caused by: java.lang.IllegalArgumentException: inner" })
    }

    @Test
    fun `reads whether logs go to a file`() {
        val preferences = File(dir, "preferences.json")
        assertFalse(savesLogs(preferences))

        preferences.writeText("""{"saveLogs":true,"pluginCards":false}""")
        assertTrue(savesLogs(preferences))

        preferences.writeText("""{"saveLogs":false}""")
        assertFalse(savesLogs(preferences))

        // Only values that differ from their default are saved
        preferences.writeText("""{"pluginCards":false}""")
        assertFalse(savesLogs(preferences))

        preferences.writeText("""{"saveLogs":"yes"}""")
        assertFalse(savesLogs(preferences))

        preferences.writeText("{broken")
        assertFalse(savesLogs(preferences))
    }
}
