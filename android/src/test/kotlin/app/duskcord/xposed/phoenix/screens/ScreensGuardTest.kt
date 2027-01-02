package app.duskcord.xposed.phoenix.screens

import java.io.File
import java.nio.file.Files
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ScreensGuardTest {
    private val dir: File = Files.createTempDirectory("duskcord-screens-guard").toFile()
    private val trial get() = File(dir, ScreensGuard.TRIAL_FILE)
    private val off get() = File(dir, ScreensGuard.OFF_FILE)

    /** How the process with each id ended, as Android tells it. */
    private val ends = HashMap<Int, Boolean?>()

    @AfterTest
    fun clean() {
        dir.deleteRecursively()
    }

    private fun guard(pid: Int, version: String = "1.0.0") = ScreensGuard(dir, version, pid) { ends[it] }

    @Test
    fun `allows the scripts at a first start, and after a start that ended well`() {
        assertEquals(ScreensGuard.Start.ALLOWED, guard(1).start())
        assertFalse(trial.exists())

        // The scripts changed a screen, and then nothing of them was on screen anymore
        val second = guard(2)
        second.enter()
        second.leave()
        ends[2] = true
        assertEquals(ScreensGuard.Start.ALLOWED, guard(3).start())
    }

    @Test
    fun `turns the scripts off after a crash while their changes were new`() {
        val first = guard(1)
        assertEquals(ScreensGuard.Start.ALLOWED, first.start())
        first.enter()
        assertEquals("1", trial.readText())
        ends[1] = true

        assertEquals(ScreensGuard.Start.TURNED_OFF, guard(2).start())
        assertFalse(trial.exists())
        assertEquals("1.0.0", off.readText())
        // And they stay off, whatever happens then
        assertEquals(ScreensGuard.Start.OFF, guard(3).start())
        assertEquals(ScreensGuard.Start.OFF, guard(4).start())
    }

    @Test
    fun `another version of Duskcord gets a new try`() {
        val first = guard(1)
        first.enter()
        ends[1] = true
        assertEquals(ScreensGuard.Start.TURNED_OFF, guard(2).start())

        assertEquals(ScreensGuard.Start.ALLOWED, guard(3, "1.0.1").start())
        assertFalse(off.exists())
        assertEquals(ScreensGuard.Start.ALLOWED, guard(4, "1.0.1").start())
    }

    @Test
    fun `an end that was no crash counts against nothing`() {
        guard(1).enter()
        ends[1] = false
        assertEquals(ScreensGuard.Start.ALLOWED, guard(2).start())
        assertFalse(trial.exists())

        // Android doesn't say how the process ended
        guard(3).enter()
        assertEquals(ScreensGuard.Start.ALLOWED, guard(4).start())
        assertFalse(off.exists())

        // A file that holds no id of a process
        trial.writeText("not a number")
        ends[5] = true
        assertEquals(ScreensGuard.Start.ALLOWED, guard(6).start())
    }

    @Test
    fun `what was proven holds for its version only`() {
        val first = guard(1)
        assertFalse(first.proven)
        first.enter()
        first.prove()
        assertTrue(first.proven)
        assertFalse(trial.exists())

        assertTrue(guard(2).proven)
        assertFalse(guard(3, "1.0.1").proven)
    }

    @Test
    fun `a folder that can't be written turns nothing off`() {
        // A file where the folder should be
        val file = File(dir, "a-file").apply { writeText("x") }
        val guard = ScreensGuard(File(file, "below"), "1.0.0", 1) { true }

        assertEquals(ScreensGuard.Start.ALLOWED, guard.start())
        guard.enter()
        guard.prove()
        guard.leave()
        assertFalse(guard.proven)
        assertEquals(ScreensGuard.Start.ALLOWED, guard.start())
    }
}
