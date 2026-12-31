package app.duskcord.xposed.phoenix.theme

import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class PaintGuardTest {
    private val directory = createTempDirectory("paint").toFile()
    private val dir = File(directory, "files/duskcord/phoenix")

    /** How the processes before ended, by pid. Missing means Android doesn't say. */
    private val ends = mutableMapOf<Int, Boolean>()

    private fun guard(pid: Int, version: String = "1.17.9") = PaintGuard(dir, version, pid) { ends[it] }

    @AfterTest
    fun cleanUp() {
        directory.deleteRecursively()
    }

    @Test
    fun `lets themes show on a first start`() {
        val guard = guard(100)
        assertEquals(PaintGuard.Start.ALLOWED, guard.start())
        assertFalse(guard.proven)
    }

    @Test
    fun `keeps themes off after a crash while they were new, until the next version`() {
        guard(100).run {
            assertEquals(PaintGuard.Start.ALLOWED, start())
            enter()
        }
        ends[100] = true

        assertEquals(PaintGuard.Start.TURNED_OFF, guard(200).start())
        assertEquals(PaintGuard.Start.OFF, guard(300).start())
        assertEquals(PaintGuard.Start.OFF, guard(400).start())

        assertEquals(PaintGuard.Start.ALLOWED, guard(500, version = "1.18.0").start())
        assertFalse(File(dir, PaintGuard.OFF_FILE).exists())
    }

    @Test
    fun `other ends don't count`() {
        guard(100).enter()
        ends[100] = false
        assertEquals(PaintGuard.Start.ALLOWED, guard(200).start())

        guard(200).enter()
        // Android doesn't say
        assertEquals(PaintGuard.Start.ALLOWED, guard(300).start())
        assertFalse(File(dir, PaintGuard.TRIAL_FILE).exists())
    }

    @Test
    fun `a crash doesn't count once themes showed for a while`() {
        guard(100).run {
            enter()
            prove()
            assertTrue(proven)
        }
        ends[100] = true
        val next = guard(200)
        assertEquals(PaintGuard.Start.ALLOWED, next.start())
        assertTrue(next.proven)
    }

    @Test
    fun `a new version has to prove itself again`() {
        guard(100).prove()
        assertFalse(guard(200, version = "1.18.0").proven)
    }

    @Test
    fun `a crash without themes doesn't count`() {
        assertEquals(PaintGuard.Start.ALLOWED, guard(100).start())
        ends[100] = true
        assertEquals(PaintGuard.Start.ALLOWED, guard(200).start())
    }
}
