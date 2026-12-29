package app.duskcord.xposed.phoenix.settings

import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class PagesGuardTest {
    private val directory = createTempDirectory("guard").toFile()
    private val dir = File(directory, "files/duskcord/phoenix")

    /** How the processes before ended, by pid. Missing means Android doesn't say. */
    private val ends = mutableMapOf<Int, Boolean>()

    private fun guard(pid: Int, version: String = "1.17.2") = PagesGuard(dir, version, pid) { ends[it] }

    @AfterTest
    fun cleanUp() {
        directory.deleteRecursively()
    }

    @Test
    fun `lets the section in on a first start`() {
        assertEquals(PagesGuard.Start.ALLOWED, guard(100).start())
    }

    @Test
    fun `keeps the section out after a crash with it, until the next version`() {
        guard(100).run {
            assertEquals(PagesGuard.Start.ALLOWED, start())
            shown()
        }
        ends[100] = true

        assertEquals(PagesGuard.Start.TURNED_OFF, guard(200).start())
        assertEquals(PagesGuard.Start.OFF, guard(300).start())
        assertEquals(PagesGuard.Start.OFF, guard(400).start())

        assertEquals(PagesGuard.Start.ALLOWED, guard(500, version = "1.17.3").start())
        assertFalse(File(dir, PagesGuard.OFF_FILE).exists())
    }

    @Test
    fun `other ends don't count`() {
        guard(100).shown()
        ends[100] = false
        assertEquals(PagesGuard.Start.ALLOWED, guard(200).start())

        guard(200).shown()
        // Android doesn't say
        assertEquals(PagesGuard.Start.ALLOWED, guard(300).start())
    }

    @Test
    fun `a crash after the section left doesn't count`() {
        guard(100).run {
            shown()
            hidden()
        }
        ends[100] = true
        assertEquals(PagesGuard.Start.ALLOWED, guard(200).start())
    }

    @Test
    fun `asks about the process that showed the section only once`() {
        guard(100).shown()
        ends[100] = false
        assertEquals(PagesGuard.Start.ALLOWED, guard(200).start())
        assertFalse(File(dir, PagesGuard.SHOWN_FILE).exists())

        // A later crash of process 100 is no news, as process 200 didn't show the section.
        ends[100] = true
        assertEquals(PagesGuard.Start.ALLOWED, guard(300).start())
    }

    @Test
    fun `remembers the process that shows the section`() {
        guard(100).shown()
        assertEquals("100", File(dir, PagesGuard.SHOWN_FILE).readText())
        assertTrue(dir.isDirectory)
    }
}
