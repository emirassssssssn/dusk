package app.duskcord.xposed.logs

import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.file.Files
import kotlin.test.*

class LogFilesTest {
    private val dir: File = Files.createTempDirectory("logs").toFile()
    private val time = 1_766_700_000_000L
    private val start = LogFiles.formatStart(time)

    @AfterTest
    fun cleanUp() {
        dir.deleteRecursively()
    }

    private fun logFiles(
        pid: Int = 42,
        at: Long = time,
        maxFileBytes: Long = 100,
        maxFiles: Int = 10,
        maxTotalBytes: Long = 10_000,
    ) = LogFiles(dir, pid, { at }, maxFileBytes, maxFiles, maxTotalBytes)

    private fun names() = dir.list().orEmpty().sorted()

    @Test
    fun `a run writes to a file named by its start and process`() {
        val files = logFiles()
        assertNull(files.currentName)
        assertTrue(files.append("one\n"))
        assertTrue(files.append("two\n"))

        assertEquals("duskcord-$start-42.log", files.currentName)
        assertEquals(listOf("duskcord-$start-42.log"), names())
        assertEquals("one\ntwo\n", File(dir, "duskcord-$start-42.log").readText())
    }

    @Test
    fun `an empty text makes no file`() {
        val files = logFiles()
        assertTrue(files.append(""))
        assertEquals(emptyList(), names())
        assertNull(files.currentName)
    }

    @Test
    fun `a full file goes on in the next part`() {
        val files = logFiles(maxFileBytes = 10)
        files.append("12345678\n")
        files.append("abc\n")
        files.append("def\n")

        assertEquals("duskcord-$start-42-2.log", files.currentName)
        assertEquals("12345678\n", File(dir, "duskcord-$start-42.log").readText())
        assertEquals("abc\ndef\n", File(dir, "duskcord-$start-42-2.log").readText())
    }

    @Test
    fun `a text bigger than a file still goes into one file`() {
        val files = logFiles(maxFileBytes = 4)
        files.append("123456789\n")
        assertEquals("123456789\n", File(dir, "duskcord-$start-42.log").readText())
    }

    @Test
    fun `lists files newest first with the current one marked`() {
        logFiles(pid = 1, at = time - 60_000).append("old\n")
        val files = logFiles(pid = 2, maxFileBytes = 4)
        files.append("aaaa\n")
        files.append("bbbb\n")

        val listed = files.files()
        assertEquals(
            listOf("duskcord-$start-2-2.log", "duskcord-$start-2.log", "duskcord-${LogFiles.formatStart(time - 60_000)}-1.log"),
            listed.map { it.name },
        )
        assertEquals(listOf(true, false, false), listed.map { it.current })
        assertEquals(5L, listed.first().size)
    }

    @Test
    fun `keeps the newest files within the limits but never the current one`() {
        repeat(4) { logFiles(pid = it, at = time - 60_000L * (it + 1)).append("run $it\n") }
        val files = logFiles(pid = 9, maxFiles = 3)
        files.append("now\n")

        assertEquals(
            listOf("duskcord-$start-9.log", "duskcord-${LogFiles.formatStart(time - 60_000)}-0.log", "duskcord-${LogFiles.formatStart(time - 120_000)}-1.log"),
            files.files().map { it.name },
        )

        // A current file over the total limit stays
        val big = logFiles(pid = 10, at = time + 60_000, maxFileBytes = 1_000, maxTotalBytes = 5)
        big.append("a long line\n")
        assertEquals(listOf(big.currentName), big.files().map { it.name })
    }

    @Test
    fun `reads small files whole and big ones from a line near the end`() {
        val files = logFiles(maxFileBytes = 10_000)
        files.append("first line\nsecond line\nthird line\n")
        val name = files.currentName!!

        assertEquals("first line\nsecond line\nthird line\n", files.read(name))
        assertEquals("... (23 earlier bytes left out)\nthird line\n", files.read(name, maxBytes = 15))
    }

    @Test
    fun `reading keeps characters whole`() {
        val files = logFiles(maxFileBytes = 10_000)
        files.append("ççççç\nüğış\n")
        // The end starts in the middle of the last "ç"
        val text = files.read(files.currentName!!, maxBytes = 11)!!
        assertEquals("... (11 earlier bytes left out)\nüğış\n", text)
        assertFalse(text.contains('�'))
    }

    @Test
    fun `names that are no log files reach nothing`() {
        File(dir, "secret.txt").writeText("token")
        val files = logFiles()
        files.append("line\n")

        for (name in listOf("secret.txt", "../secret.txt", "duskcord-$start-42.log/../../secret.txt", "", "duskcord-.log")) {
            assertNull(files.read(name), name)
            assertFalse(files.delete(name), name)
            assertFalse(files.copyTo(name, ByteArrayOutputStream()), name)
        }
        assertTrue(File(dir, "secret.txt").exists())
        assertEquals(listOf("duskcord-$start-42.log"), files.files().map { it.name })
    }

    @Test
    fun `copies whole files`() {
        val files = logFiles(maxFileBytes = 10_000)
        files.append("x".repeat(3_000) + "\n")
        val out = ByteArrayOutputStream()
        assertTrue(files.copyTo(files.currentName!!, out))
        assertEquals(3_001, out.size())
    }

    @Test
    fun `delete and clear remove files and the run goes on`() {
        logFiles(pid = 1, at = time - 60_000).append("old\n")
        val files = logFiles(pid = 2)
        files.append("now\n")

        assertTrue(files.delete("duskcord-${LogFiles.formatStart(time - 60_000)}-1.log"))
        assertEquals(listOf("duskcord-$start-2.log"), names())

        files.clear()
        assertEquals(emptyList(), names())
        files.append("again\n")
        assertEquals("again\n", File(dir, "duskcord-$start-2.log").readText())
    }

    @Test
    fun `parses only its own names`() {
        assertEquals(LogFileName("20261225-231000", 42, 1), LogFiles.parseName("duskcord-20261225-231000-42.log"))
        assertEquals(LogFileName("20261225-231000", 42, 3), LogFiles.parseName("duskcord-20261225-231000-42-3.log"))
        assertNull(LogFiles.parseName("duskcord-20261225-231000-42.log.tmp"))
        assertNull(LogFiles.parseName("other-20261225-231000-42.log"))
        assertNull(LogFiles.parseName("duskcord-2026-42.log"))
    }
}
