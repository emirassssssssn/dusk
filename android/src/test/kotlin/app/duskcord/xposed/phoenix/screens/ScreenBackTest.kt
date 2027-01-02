package app.duskcord.xposed.phoenix.screens

import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.MESSAGES
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.ROOT
import app.duskcord.xposed.phoenix.ui.BackEntry
import app.duskcord.xposed.phoenix.ui.UiOps
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/** The phone's back button while a window of a script or a page of Duskcord is open over one of Phoenix's screens. */
class ScreenBackTest {
    private val rig = ScreensRig()
    private val java get() = rig.java

    /** What the core lists for a chat: the navigator, which goes back to the list of channels, and the app itself. */
    private val navigator = BackEntry(31, MESSAGES, BackEntry.BACK, "navigator")
    private val app = BackEntry(32, 0, BackEntry.BACK, "app")

    @AfterTest
    fun `nothing shows wrong`() {
        assertEquals(emptyList(), java.problems)
        assertEquals(emptyList(), java.rejected)
    }

    private fun chat() {
        rig.chat()
        rig.core { back(5, navigator, app) }
    }

    /** A sheet with a text, as the layer draws one for a plugin: the sheet is the view 1 of JS, the text the view 2. */
    private fun sheet(surface: Int) = rig.graft(
        surface,
        "[\"c\",2,\"text\",{\"text\":\"sheet $surface\"}],[\"c\",1,\"sheet\",{\"on\":[\"dismiss\"]}],[\"k\",1,[2]],[\"r\",[1]]",
        rig.place(ROOT, "end"),
    )

    /** JS takes the sheet away again. */
    private fun close(surface: Int) = rig.graft(surface, "[\"r\",[]],[\"d\",2],[\"d\",1]")

    private fun sheets() = java.own.filter { it.kind == "sheet" }.map { it.id }.sorted()

    private fun names() = java.back.map { it.name }

    @Test
    fun `without a window of a script the core's list stays as it is`() {
        chat()
        rig.graft(7, rig.label("mine"), rig.place(ROOT, "end"))

        assertEquals(listOf("navigator", "app"), names())
        assertEquals("navigator", java.pressBack()?.name)
        assertEquals(0, rig.rewritten)
    }

    @Test
    fun `the back button closes the sheet of a script first`() {
        chat()
        sheet(7)

        val sheet = sheets().single()
        assertEquals(listOf("sheet", "navigator", "app"), names())
        val closes = assertNotNull(java.pressBack())
        assertEquals(sheet, closes.view, "Phoenix closes the sheet itself")

        // Phoenix tells it as after a swipe, and only the script hears it
        assertTrue(rig.event(sheet, "dismiss"))
        assertEquals("dismiss", rig.events.single().second)

        close(7)
        assertEquals(emptyList(), sheets())
        assertEquals(listOf("navigator", "app"), names(), "The button closes what the core says again")
    }

    /** Tells Phoenix what is open of Duskcord's pages, as `PhoenixBridge` does. */
    private fun pages(vararg open: BackTarget) {
        val ops = rig.screens.pagesOpen(open.toList())
        if (ops.isNotEmpty()) java.apply(UiOps.encode(ops))
    }

    @Test
    fun `a page of Duskcord closes before the chat below it, and a sheet before both`() {
        chat()
        val page = BackTarget(0x6000_0100, "page", ROOT)
        pages(page)
        assertEquals(listOf("page", "navigator", "app"), names())
        assertEquals(ROOT, java.back.first().view, "Phoenix goes back on the navigator")

        // A sheet that a script shows over everything, and one on the page itself
        sheet(7)
        assertEquals(listOf("sheet", "page", "navigator", "app"), names())
        pages(page, BackTarget(0x6000_0101, "popover"))
        assertEquals(listOf("sheet", "popover", "page", "navigator", "app"), names())

        rig.core { back(6, app) }
        assertEquals(listOf("sheet", "popover", "page", "app"), names(), "The core's new list has nothing of Duskcord")

        close(7)
        pages(page)
        assertEquals(listOf("page", "app"), names())
        pages()
        assertEquals(listOf("app"), names())
    }

    @Test
    fun `a page on the navigator that the core closes first anyway needs no entry`() {
        chat()
        val before = java.applied
        pages(BackTarget(0x6000_0100, "page", MESSAGES))
        assertEquals(listOf("navigator", "app"), names())
        assertEquals(before, java.applied)

        // The core has something else on top now, which is below the page
        rig.core { back(6, BackEntry(40, 0, BackEntry.BACK, "keyboard"), navigator, app) }
        assertEquals(listOf("page", "keyboard", "navigator", "app"), names())
    }

    @Test
    fun `a sheet stays on top when the core changes its list`() {
        chat()
        sheet(7)
        rig.core { back(6, BackEntry(40, 0, BackEntry.BACK, "keyboard"), navigator, app) }
        assertEquals(listOf("sheet", "keyboard", "navigator", "app"), names())

        close(7)
        assertEquals(listOf("keyboard", "navigator", "app"), names())
    }

    @Test
    fun `of two sheets the one that came last closes first`() {
        chat()
        sheet(7)
        sheet(8)
        val (first, second) = sheets()
        assertEquals(listOf(second, first), java.back.take(2).map { it.view })

        close(8)
        assertEquals(listOf(first, MESSAGES, 0), java.back.map { it.view })
    }

    @Test
    fun `a sheet whose place the core takes away leaves the list`() {
        chat()
        rig.core {
            create(50)
            children(ROOT, 50)
        }
        rig.graft(7, "[\"c\",1,\"sheet\",{}],[\"r\",[1]]", rig.place(50, "end"))
        assertEquals("sheet", names().first())

        rig.core {
            children(ROOT)
            delete(50)
        }
        assertEquals(listOf("navigator", "app"), names())
        rig.advance(1000)
        assertEquals(emptyList(), sheets())
    }

    @Test
    fun `the core's own list comes back when the scripts leave Phoenix`() {
        chat()
        sheet(7)
        rig.screens.failed(IllegalStateException("for the test"))
        rig.advance()
        assertEquals(listOf("navigator", "app"), names())
        assertEquals(emptyList(), java.own)
    }

    @Test
    fun `the core's own list comes back when the JS engine stops`() {
        chat()
        sheet(7)
        rig.screens.host?.send(rig.screens.jsStopped())
        assertEquals(listOf("navigator", "app"), names())
        assertEquals(emptyList(), java.own)
    }

    @Test
    fun `a new start of the core's views has no window of a script`() {
        chat()
        sheet(7)
        rig.core {
            root(0)
            create(ROOT)
            root(ROOT)
            back(7, app)
        }
        assertEquals(listOf("app"), names())
        assertEquals(listOf(7), rig.gone)
    }

    @Test
    fun `the list that the core gave before the scripts started counts`() {
        val late = ScreensRig(start = false)
        late.core {
            create(ROOT)
            root(ROOT)
            back(5, app)
        }
        late.screens.start(late.table, late.ids, null, false)
        late.graft(7, "[\"c\",1,\"sheet\",{}],[\"r\",[1]]", late.place(ROOT, "end"))
        assertEquals(listOf("sheet", "app"), late.java.back.map { it.name })
    }
}
