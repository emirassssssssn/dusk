package app.duskcord.xposed.phoenix.screens

import app.duskcord.xposed.phoenix.js.JsViews
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.BAR
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.BOX
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.GIFT
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.PLUS
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.SEND
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.wire.WireValue
import java.io.File
import java.nio.file.Files
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** How the screens start, when they stay off, and when a crash of Phoenix counts against the scripts. */
class ScreenStartTest {
    private val dir: File = Files.createTempDirectory("duskcord-screens").toFile()
    private val trial get() = File(dir, ScreensGuard.TRIAL_FILE)

    @AfterTest
    fun clean() {
        dir.deleteRecursively()
    }

    private fun guard(pid: Int = 42) = ScreensGuard(dir, "1.0.0", pid) { null }

    private fun ScreensRig.sound() {
        assertEquals(emptyList(), java.problems)
        assertEquals(emptyList(), java.rejected)
    }

    // region Before the start

    @Test
    fun `reads what Phoenix drew before Duskcord knew its props`() {
        val rig = ScreensRig(start = false)
        rig.chat()
        rig.core {
            named(30, "chat.call")
            edit(BAR, PLUS, BOX, GIFT, 30, SEND)
        }
        assertFalse(rig.screens.on)
        assertEquals(0, rig.screens.coreViews)
        // Nothing of a script counts before the start
        rig.graft(7, rig.label("early"), rig.place(BAR, "end"))
        assertEquals(listOf(7), rig.gone)
        assertEquals(0, rig.screens.hide(listOf(mapOf("n" to "chat.call"))))
        assertEquals(emptyList(), rig.screens.watch(listOf("chat.*")))

        rig.screens.start(rig.table, rig.ids)
        assertTrue(rig.screens.on)
        assertEquals(8, rig.screens.coreViews)
        // A script finds the views that are on screen right away, and isn't told of them again
        assertEquals(listOf(listOf(30, "chat.call")), rig.screens.watch(listOf("chat.*")))
        assertEquals(emptyList(), rig.heard)
        assertEquals(1, rig.epoch)

        rig.graft(8, rig.label("mine"), rig.place(BAR, "after", 30, anchorName = "chat.call"))
        assertEquals(listOf(PLUS, BOX, GIFT, 30, rig.own("mine"), SEND), rig.java.children(BAR))
        rig.sound()
    }

    @Test
    fun `a new core before the start takes the views of the old one with it`() {
        val rig = ScreensRig(start = false)
        rig.chat()
        rig.screens.coreChanged()
        rig.core {
            create(50)
            root(50)
        }

        rig.screens.start(rig.table, rig.ids)
        assertEquals(mapOf("on" to true, "epoch" to 1, "root" to 50, "views" to 1), rig.screens.status())
    }

    @Test
    fun `stays off when Phoenix drew more than Duskcord keeps before the start`() {
        val rig = ScreensRig(start = false)
        val big = WireValue.Str("x".repeat(1024 * 1024))
        repeat(7) { rig.core { create(100 + it, "text", "text" to big) } }

        rig.screens.start(rig.table, rig.ids)
        assertFalse(rig.screens.on)
        assertTrue(rig.warnings.any { "drew more than Duskcord keeps" in it })

        // Batches pass as they come, and nothing of them is kept anymore
        val bytes = rig.core.batch { create(200) }
        assertNull(rig.screens.read(bytes, bytes.size))
        assertEquals(0, rig.screens.coreViews)
        rig.graft(7, rig.label("mine"), rig.place(100, "end"))
        assertEquals(listOf(7), rig.gone)
        assertEquals(emptyList(), rig.java.own)
    }

    @Test
    fun `stays off when it can't read what Phoenix drew before the start`() {
        val rig = ScreensRig(start = false)
        rig.chat()
        val unknown = rig.core.batch { unknown() }
        assertNull(rig.screens.read(unknown, unknown.size))

        rig.screens.start(rig.table, rig.ids)
        assertFalse(rig.screens.on)
        assertTrue(rig.warnings.any { "Unknown op" in it })
        assertEquals(mapOf("on" to false, "epoch" to 1, "root" to null, "views" to 0), rig.screens.status())
    }

    @Test
    fun `stays off for a Phoenix without the props that it needs`() {
        val table = ScreensRig(start = false).table
        val names = (0 until table.size).map { table.name(it)!! }.map { if (it == "hidden") "hidden.renamed" else it }
        val rig = ScreensRig(table = PropTable(names))

        assertFalse(rig.screens.on)
        assertTrue(rig.warnings.any { "lacks hidden" in it })
        rig.chat()
        assertEquals(0, rig.screens.coreViews)
        assertEquals(0, rig.screens.hide(listOf(mapOf("n" to "composer.gift"))))
    }

    @Test
    fun `stays off after a crash at an earlier start`() {
        val rig = ScreensRig(off = true)
        rig.chat()

        assertFalse(rig.screens.on)
        assertEquals(0, rig.screens.coreViews)
        rig.graft(7, rig.label("mine"), rig.place(BAR, "end"))
        assertEquals(listOf(7), rig.gone)
        assertEquals(emptyList(), rig.java.own)
        assertTrue(rig.warnings.isEmpty())
    }

    @Test
    fun `stays off when no scripts run, or when it failed before the start`() {
        val stopped = ScreensRig(start = false)
        stopped.chat()
        stopped.screens.stop()
        stopped.screens.start(stopped.table, stopped.ids)
        assertFalse(stopped.screens.on)
        stopped.chat2()
        assertEquals(0, stopped.screens.coreViews)

        val failed = ScreensRig(start = false)
        failed.chat()
        failed.screens.failed(IllegalStateException())
        failed.screens.start(failed.table, failed.ids)
        assertFalse(failed.screens.on)
        assertEquals(0, failed.waiting)
    }

    /** More views for a screen that has the ones of [ScreensRig.chat]. */
    private fun ScreensRig.chat2() = core {
        named(30, "chat.call")
        edit(BAR, PLUS, BOX, GIFT, 30, SEND)
    }

    @Test
    fun `starts once`() {
        val rig = ScreensRig()
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "end"))

        rig.screens.start(rig.table, JsViews(), off = true)
        assertTrue(rig.screens.on)
        assertEquals(1, rig.screens.graftViews)
        rig.screens.stop()
        assertTrue(rig.screens.on)
    }

    // endregion

    // region The crash guard

    @Test
    fun `a crash counts against the scripts only while something of them is on screen`() {
        val rig = ScreensRig(guard = guard())
        rig.chat()
        assertFalse(trial.exists())

        rig.graft(7, rig.label("mine"), rig.place(BAR, "end"))
        assertEquals("42", trial.readText())
        rig.graft(7, closed = true)
        assertFalse(trial.exists())

        // A view that a script hides counts too
        rig.screens.hide(listOf(mapOf("n" to "composer.gift", "r" to "view")))
        rig.advance()
        assertTrue(trial.exists())
        rig.screens.hide(emptyList<Any>())
        rig.advance()
        assertFalse(trial.exists())

        // Also one that comes later, until the core takes it away
        rig.screens.hide(listOf(mapOf("n" to "chat.call", "r" to "view")))
        rig.advance()
        assertFalse(trial.exists())
        rig.chat2()
        assertTrue(trial.exists())
        rig.core {
            edit(BAR, PLUS, BOX, GIFT, SEND)
            delete(30)
        }
        assertFalse(trial.exists())
        rig.sound()
    }

    @Test
    fun `what showed for a while without a crash is proven`() {
        val guard = guard()
        val rig = ScreensRig(guard = guard)
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "end"))

        // Many batches in a short time are not enough
        repeat(PhoenixScreens.TRIAL_BATCHES + 5) { rig.core { frame() } }
        assertFalse(guard.proven)
        rig.advance(PhoenixScreens.TRIAL_MS)
        assertFalse(guard.proven)

        rig.core { frame() }
        assertTrue(guard.proven)
        assertFalse(trial.exists())
        assertTrue(rig.infos.any { "without a crash" in it })

        // From then on nothing counts against the scripts, at the next start neither
        rig.graft(8, rig.label("more"), rig.place(BAR, "start"))
        assertFalse(trial.exists())
        val next = ScreensRig(guard = guard(pid = 43))
        next.chat()
        next.graft(7, next.label("mine"), next.place(BAR, "end"))
        assertFalse(trial.exists())
    }

    @Test
    fun `a long time with few batches proves nothing`() {
        val guard = guard()
        val rig = ScreensRig(guard = guard)
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "end"))

        rig.advance(PhoenixScreens.TRIAL_MS * 4)
        repeat(PhoenixScreens.TRIAL_BATCHES - 1) { rig.core { frame() } }
        assertFalse(guard.proven)
        assertTrue(trial.exists())
    }

    @Test
    fun `a failure and a new start of the core's views end the trial`() {
        val failing = ScreensRig(guard = guard())
        failing.chat()
        failing.graft(7, failing.label("mine"), failing.place(BAR, "end"))
        assertTrue(trial.exists())
        failing.screens.failed(IllegalStateException())
        assertFalse(trial.exists())

        val anew = ScreensRig(guard = guard())
        anew.chat()
        anew.graft(7, anew.label("mine"), anew.place(BAR, "end"))
        assertTrue(trial.exists())
        anew.core {
            root(0)
            create(5)
            root(5)
        }
        assertFalse(trial.exists())

        val stopping = ScreensRig(guard = guard())
        stopping.chat()
        stopping.graft(7, stopping.label("mine"), stopping.place(BAR, "end"))
        assertTrue(trial.exists())
        stopping.screens.host!!.send(stopping.screens.jsStopped())
        assertFalse(trial.exists())
        assertEquals(emptyList(), stopping.java.own)
    }

    // endregion
}
