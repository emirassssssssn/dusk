package app.duskcord.xposed.phoenix.js

import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class EngineGuardTest {
    private val directory = createTempDirectory("engine-guard").toFile()
    private val dir = File(directory, "files/duskcord/phoenix")

    /** How the processes before ended, by pid. Missing means Android doesn't say. */
    private val ends = mutableMapOf<Int, Boolean>()

    /** The pids that the guard asked about. */
    private val asked = mutableListOf<Int>()

    private fun guard(pid: Int, version: String = "1.18.0") = EngineGuard(dir, version, pid) { asked += it; ends[it] }

    @AfterTest
    fun cleanUp() {
        directory.deleteRecursively()
    }

    @Test
    fun `lets the engine start on a first start`() {
        val guard = guard(100)

        assertEquals(EngineGuard.Start.ALLOWED, guard.start())
        assertFalse(guard.off)
        assertNull(guard.crashedIn)
        assertEquals(emptyList(), asked)
    }

    @Test
    fun `keeps the engine off after a crash while it started, until the next version`() {
        guard(100).run {
            assertEquals(EngineGuard.Start.ALLOWED, start())
            enter(EngineGuard.Phase.STARTING)
        }
        ends[100] = true

        val next = guard(200)
        assertEquals(EngineGuard.Start.TURNED_OFF, next.start())
        assertEquals(EngineGuard.Phase.STARTING, next.crashedIn)
        assertTrue(next.off)

        assertEquals(EngineGuard.Start.OFF, guard(300).start())
        assertTrue(guard(400).off)

        val newer = guard(500, version = "1.18.1")
        assertEquals(EngineGuard.Start.ALLOWED, newer.start())
        assertFalse(newer.off)
        assertFalse(File(dir, EngineGuard.OFF_FILE).exists())
    }

    @Test
    fun `keeps the engine off after a crash while Phoenix showed its views`() {
        guard(100).run {
            enter(EngineGuard.Phase.STARTING)
            leave(EngineGuard.Phase.STARTING)
            enter(EngineGuard.Phase.SHOWING)
        }
        ends[100] = true

        val next = guard(200)
        assertEquals(EngineGuard.Start.TURNED_OFF, next.start())
        assertEquals(EngineGuard.Phase.SHOWING, next.crashedIn)
    }

    @Test
    fun `a crash outside of the engine's phases doesn't count`() {
        guard(100).run {
            enter(EngineGuard.Phase.STARTING)
            leave(EngineGuard.Phase.STARTING)
            enter(EngineGuard.Phase.SHOWING)
            leave(EngineGuard.Phase.SHOWING)
        }
        ends[100] = true

        assertEquals(EngineGuard.Start.ALLOWED, guard(200).start())
        assertEquals(emptyList(), asked)
    }

    @Test
    fun `other ends don't count`() {
        guard(100).enter(EngineGuard.Phase.SHOWING)
        ends[100] = false
        assertEquals(EngineGuard.Start.ALLOWED, guard(200).start())

        guard(200).enter(EngineGuard.Phase.STARTING)
        // Android doesn't say
        assertEquals(EngineGuard.Start.ALLOWED, guard(300).start())
    }

    @Test
    fun `asks about a process only once`() {
        guard(100).enter(EngineGuard.Phase.SHOWING)
        ends[100] = false
        assertEquals(EngineGuard.Start.ALLOWED, guard(200).start())

        // Android changes its mind, but the note about the process is gone
        ends[100] = true
        assertEquals(EngineGuard.Start.ALLOWED, guard(300).start())
        assertEquals(listOf(100), asked)
    }

    @Test
    fun `the user turns the engine on again`() {
        guard(100).enter(EngineGuard.Phase.STARTING)
        ends[100] = true
        assertEquals(EngineGuard.Start.TURNED_OFF, guard(200).start())

        guard(300).run {
            assertEquals(EngineGuard.Start.OFF, start())
            allow()
            assertFalse(off)
        }

        assertEquals(EngineGuard.Start.ALLOWED, guard(400).start())
    }

    @Test
    fun `a crash in both phases names the first one`() {
        guard(100).run {
            enter(EngineGuard.Phase.STARTING)
            enter(EngineGuard.Phase.SHOWING)
        }
        ends[100] = true

        val next = guard(200)
        assertEquals(EngineGuard.Start.TURNED_OFF, next.start())
        assertEquals(EngineGuard.Phase.STARTING, next.crashedIn)
        // Both notes are gone, so the crash counts once
        assertFalse(File(dir, EngineGuard.Phase.STARTING.file).exists())
        assertFalse(File(dir, EngineGuard.Phase.SHOWING.file).exists())
    }

    @Test
    fun `goes on without a folder that can be written`() {
        val file = File(directory, "a-file").apply { writeText("in the way") }
        val guard = EngineGuard(File(file, "phoenix"), "1.18.0", 100) { true }

        assertEquals(EngineGuard.Start.ALLOWED, guard.start())
        guard.enter(EngineGuard.Phase.STARTING)
        guard.leave(EngineGuard.Phase.STARTING)
        guard.allow()
        assertFalse(guard.off)
    }
}
