package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.phoenix.screens.JavaView
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Pages that open above a chat, while Phoenix's settings are closed: the window of a plugin. */
internal class EnginePreviewTest : ScreenTest() {
    /** A chat on Phoenix's main screen. Its second message has a text file, and a picture. */
    private fun chat(world: World) {
        world.mainScreen()
        world.ready()
        world.phoneChat()
        world.hint("typing", "100")
        world.load("100", said("901", "first"), withFiles("902"))
        world.rows("901", "902")
        world.web[FILE] = "first line\nsecond line\nthe end"
        // The core hears it on its own thread, a moment later
        world.onInject = { event ->
            if (event.node == SHEET && world.table.name(event.event) == "dismiss") world.soon { world.closeMenu() }
        }
    }

    private fun withFiles(id: String) = said(id, "see this").replace(
        "\"attachments\":[]",
        """"attachments":[{"id":"77","filename":"notes.txt","url":"$FILE","size":31,"content_type":"text/plain"},""" +
            """{"id":"78","filename":"cat.png","url":"https://cdn.test/78/cat.png","size":9,"content_type":"image/png"}]""",
    )

    /** Holds the message with the files and opens the text file from Phoenix's menu. Returns the page that shows then. */
    private fun World.preview(): JavaView {
        hold(1)
        assertEquals(listOf("Preview file", "notes.txt"), ownTexts, "$errors")
        press(java.own.first { java.wants(it.id, "press") }.id)
        settle(1000)
        layOut()
        return java.views.getValue(shownPage)
    }

    @Test
    fun `the window of a plugin opens above the chat`() = FakeApp.onEngineThread {
        val world = World(listOf("emirassn.file-content-preview"))
        chat(world)
        val page = world.preview()

        assertEquals(emptyList(), world.errors)
        assertEquals(2, world.appPages.size, "The chat stays on the page below")
        assertEquals(MAIN_PAGE, world.appPages.first())
        assertFalse(world.java.has(SHEET), "The menu of the message closed")
        assertEquals(listOf(FILE), world.downloads, "Only the file is downloaded")
        val texts = world.textsIn(page)
        assertTrue(texts.containsAll(listOf("File preview", "notes.txt", "first line", "second line", "the end")), "$texts")

        world.press(world.labelled("Kapat")!!.id)
        world.settle(1500)
        assertEquals(listOf(MAIN_PAGE), world.appPages)
        assertEquals(emptyList(), world.java.own.map { it.kind }, "Nothing of the window is left")
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a long file follows the user, finds words and closes with the back button`() = FakeApp.onEngineThread {
        val world = World(listOf("emirassn.file-content-preview"))
        chat(world)
        world.web[FILE] = (1..LINES).joinToString("\n") { if (it == NEEDLE) "here is the needle" else "line $it" }
        val page = world.preview()
        val list = world.java.tree(page.id).first { it.kind == "scroll" }
        fun lines() = world.textsIn(list)

        // Only the lines near the screen are there, out of thousands
        assertEquals("line 1", lines().first())
        assertTrue(lines().size in 50..150, "${lines().size} lines show")
        world.scrollTo(list, 40_000.0)
        assertTrue("line 2240" in lines() && "line 1" !in lines() && lines().size < 200, "${lines()}")

        world.press(world.labelled("Search")!!.id)
        world.settle(500)
        world.layOut()
        val field = world.java.tree(page.id).first { it.kind == "input" }
        assertEquals(field.id, world.java.focused, "The keyboard opens for the field")
        val typed = WireValue.Obj(listOf(world.table.key("text") to WireValue.Str("needle")))
        world.event(field.id, "changeText", typed)
        world.settle(1000)
        world.layOut()
        assertTrue("1/1" in world.textsIn(page), "${world.textsIn(page)}")
        assertTrue("here is the needle" in lines(), "${lines()}")
        assertTrue(world.placeOf(list) > 70_000.0, "The list is at ${world.placeOf(list)}")
        val found = world.java.own.first { world.java.text(it.id) == "here is the needle" }
        val spans = (world.java.prop(found.id, "spans") as WireValue.Arr).items.map { it as WireValue.Obj }
        assertEquals(listOf("here is the ", "needle"), spans.map { it.text(world, "text") })
        assertEquals(listOf(false, true), spans.map { span -> span.fields.any { it.first == world.table.key("bg") } }, "Only the word is marked")

        // The bar at the side goes where the finger takes it, also out of its own place
        val bar = world.java.own.first { world.java.wants(it.id, "pan") }.id
        world.event(bar, "pressDown", world.numbers("x" to 5.0, "y" to 10.0))
        world.event(bar, "pan", world.numbers("dx" to 0.0, "dy" to -900.0, "x" to 5.0, "y" to 10.0, state = "began"))
        world.event(bar, "pan", world.numbers("dx" to 0.0, "dy" to -900.0, "x" to 5.0, "y" to 10.0, state = "ended"))
        world.settle(100)
        world.layOut()
        assertEquals(0.0, world.placeOf(list))
        assertEquals("line 1", lines().first())

        assertEquals("page", world.back())
        world.settle(1500)
        assertEquals(listOf(MAIN_PAGE), world.appPages)
        assertFalse(world.coreWentBack, "The chat stays open")
        assertEquals(emptyList(), world.java.own.map { it.kind })
        assertEquals(emptyList(), world.errors)
    }

    private fun WireValue.Obj.text(world: World, name: String) =
        (fields.first { it.first == world.table.key(name) }.second as WireValue.Str).value

    private fun World.numbers(vararg fields: Pair<String, Double>, state: String? = null) = WireValue.Obj(
        fields.map { (name, value) -> table.key(name) to WireValue.F64(value) } +
            listOfNotNull(state?.let { table.key("state") to WireValue.Str(it) }),
    )

    private companion object {
        const val FILE = "https://cdn.test/77/notes.txt"
        const val LINES = 5000
        const val NEEDLE = 4200
    }
}
