package app.duskcord.xposed.phoenix.style

import java.io.File
import java.nio.file.Files
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class StyleGuardTest {
    private val dir: File = Files.createTempDirectory("style-guard").toFile()
    private val ends = HashMap<Int, Boolean?>()

    private fun guard(pid: Int) = StyleGuard(dir, pid) { ends[it] }

    private val a = "00000000000000aa"
    private val b = "00000000000000bb"

    @AfterTest
    fun clean() {
        dir.deleteRecursively()
    }

    @Test
    fun `rules show on a first start`() {
        val guard = guard(1)

        assertFalse(guard.start())
        assertTrue(guard.allows(a))
        assertFalse(guard.isProven(a))
    }

    @Test
    fun `a crash while rules are new keeps those rules off, and others still show`() {
        guard(1).apply { start() }.enter(a)
        ends[1] = true

        val next = guard(2)
        assertTrue(next.start())
        assertFalse(next.allows(a))
        assertTrue(next.allows(b))

        // It stays that way over the next starts
        val later = guard(3)
        assertFalse(later.start())
        assertFalse(later.allows(a))
    }

    @Test
    fun `another end than a crash counts against no rules`() {
        for (end in listOf(false, null)) {
            guard(1).apply { start() }.enter(a)
            ends[1] = end

            val next = guard(2)
            assertFalse(next.start())
            assertTrue(next.allows(a))
        }
    }

    @Test
    fun `rules that showed for a while are trusted, and a later crash is not theirs`() {
        val first = guard(1).apply { start() }
        first.enter(a)
        first.prove(a)
        ends[1] = true

        val next = guard(2)
        assertFalse(next.start())
        assertTrue(next.allows(a))
        assertTrue(next.isProven(a))
        assertFalse(File(dir, StyleGuard.TRIAL_FILE).exists())
    }

    @Test
    fun `a crash after the rules left is not theirs`() {
        val first = guard(1).apply { start() }
        first.enter(a)
        first.leave()
        ends[1] = true

        val next = guard(2)
        assertFalse(next.start())
        assertTrue(next.allows(a))
    }

    @Test
    fun `rules that were trusted lose the trust with a crash on their next trial`() {
        guard(1).apply { start() }.prove(a)
        // The trial file of a run that put trusted rules on trial again
        File(dir, StyleGuard.TRIAL_FILE).writeText("2 $a")
        ends[2] = true

        val next = guard(3)
        assertTrue(next.start())
        assertFalse(next.allows(a))
        assertFalse(next.isProven(a))
    }

    @Test
    fun `keeps only the last sets of rules`() {
        for (run in 1..StyleGuard.KEPT + 4) {
            guard(run).apply { start() }.enter("%016x".format(run))
            ends[run] = true
        }

        val last = guard(1000)
        last.start()
        assertTrue(last.allows("%016x".format(1)))
        assertFalse(last.allows("%016x".format(StyleGuard.KEPT + 4)))
        assertEquals(StyleGuard.KEPT, File(dir, StyleGuard.OFF_FILE).readLines().size)
    }

    @Test
    fun `files with other content count as empty`() {
        File(dir, StyleGuard.TRIAL_FILE).writeText("one two three")
        File(dir, StyleGuard.OFF_FILE).writeText("../../x\nNOT-HEX\n")
        ends[1] = true

        val guard = guard(2)
        assertFalse(guard.start())
        assertTrue(guard.allows("NOT-HEX"))

        // No file for what is no signature
        guard.enter("../x")
        assertFalse(File(dir, StyleGuard.TRIAL_FILE).exists())
    }
}
