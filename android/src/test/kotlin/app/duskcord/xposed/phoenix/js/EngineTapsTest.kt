package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.phoenix.wire.ViewEvent
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Double taps on messages for plugins, with Double Tap Actions of the store. */
internal class EngineTapsTest : ScreenTest() {
    /** The rows of the menu that Phoenix shows for each message of the chat below. */
    private class Menu(val edit: Boolean, val reply: Boolean = true)

    /**
     * A chat with a message of the user, one of somebody else, and one of each that Duskcord never heard of. Phoenix's
     * core opens the menu of a message after a hold, and takes it away after a press on a row or when it is dismissed.
     */
    private fun chat(
        world: World,
        own: String = said("901", "my text", author = "1"),
        menus: List<Menu?> = listOf(Menu(edit = true), Menu(edit = false), Menu(edit = true), Menu(edit = false)),
    ) {
        world.ready()
        world.chat()
        world.hint("typing", "100")
        world.load("100", own, said("902", "other text"))
        world.rows("901", "902", "903", "904")
        world.onInject = { event ->
            when (val kind = world.table.name(event.event)) {
                "rowLongPress" -> menus[index(world, event)]?.let { world.soon { world.showMenu(it.edit, it.reply) } }
                "press", "dismiss" -> world.soon { world.closeMenu() }
                else -> assertEquals("rowDoubleTap", kind)
            }
        }
    }

    private fun index(world: World, event: ViewEvent) =
        (event.payload.field(world.table.key("index")) as WireValue.I32).value

    /** What Duskcord handed to the core: the view and the event. */
    private fun handed(world: World) = world.injected.map { it.node to world.table.name(it.event) }

    /** Nothing of a double tap is left: the menu is gone, and the next one is the user's. */
    private fun assertOver(world: World, menus: Int = 0) {
        world.settle(100)
        assertEquals(menus, world.seenMenus, "The user saw a menu that they didn't open")
        assertFalse(world.java.has(SHEET), "The hidden menu stays")
        world.hold(1)
        assertFalse(world.java.hidden(SHEET), "The menu of the user stays hidden")
        world.closeMenu()
        assertEquals(emptyList(), world.errors)
    }

    private fun tapActions(json: String) = World(listOf(PLUGIN), files = settings(PLUGIN, json))

    @Test
    fun `a double tap edits the user's own message, and nobody sees the menu`() = FakeApp.onEngineThread {
        val world = World(listOf(PLUGIN))
        chat(world)

        assertTrue(world.doubleTap(0), "The core doesn't hear it")
        assertEquals(listOf(MESSAGES to "rowLongPress", EDIT_ROW to "press"), handed(world))
        assertEquals(emptyList(), world.app.toasts)
        assertOver(world)
    }

    @Test
    fun `a double tap replies to the message of somebody else`() = FakeApp.onEngineThread {
        val world = World(listOf(PLUGIN))
        chat(world)

        assertTrue(world.doubleTap(1))
        assertEquals(listOf(MESSAGES to "rowLongPress", REPLY_ROW to "press"), handed(world))

        // And once more, on the message of the user
        world.injected.clear()
        assertTrue(world.doubleTap(0))
        assertEquals(listOf(MESSAGES to "rowLongPress", EDIT_ROW to "press"), handed(world))
        assertOver(world)
    }

    @Test
    fun `Phoenix's menu tells who wrote a message that Duskcord never heard of`() = FakeApp.onEngineThread {
        val world = World(listOf(PLUGIN))
        chat(world)

        assertTrue(world.doubleTap(2))
        assertEquals(listOf(MESSAGES to "rowLongPress", EDIT_ROW to "press"), handed(world))
        world.injected.clear()
        assertTrue(world.doubleTap(3))
        assertEquals(listOf(MESSAGES to "rowLongPress", REPLY_ROW to "press"), handed(world))
        assertOver(world)
    }

    @Test
    fun `a message that can't be edited says so, without a menu`() = FakeApp.onEngineThread {
        val world = World(listOf(PLUGIN))
        // A voice message
        chat(world, own = said("901", "", author = "1", flags = 1 shl 13))

        assertTrue(world.doubleTap(0))
        assertEquals(emptyList(), handed(world))
        assertEquals(listOf("This message can't be edited"), world.app.toasts)
        assertOver(world)
    }

    @Test
    fun `a menu without the row closes unseen, and the user reads why nothing happens`() = FakeApp.onEngineThread {
        val world = World(listOf(PLUGIN))
        // A channel in which the user can't write
        chat(world, menus = listOf(Menu(true), Menu(edit = false, reply = false), null, null))

        assertTrue(world.doubleTap(1))
        assertEquals(listOf(MESSAGES to "rowLongPress", SHEET to "dismiss"), handed(world))
        assertEquals(listOf("Bu mesaja yanıt veremezsin"), world.app.toasts)
        assertOver(world)
    }

    @Test
    fun `a double tap that opens no menu leaves nothing behind`() = FakeApp.onEngineThread {
        val world = World(listOf(PLUGIN))
        chat(world, menus = listOf(null, null, null, null))

        assertTrue(world.doubleTap(1))
        assertEquals(listOf(MESSAGES to "rowLongPress"), handed(world))
        // The next double tap waits for the first one to end
        assertTrue(world.doubleTap(0))
        assertEquals(1, world.injected.size)
        world.settle(2500)
        assertOver(world)
    }

    @Test
    fun `the menu of a message that the user holds shows, also right after a double tap`() = FakeApp.onEngineThread {
        val world = World(listOf(PLUGIN))
        chat(world, menus = listOf(null, null, null, null))

        assertTrue(world.doubleTap(1))
        world.hold(0)
        assertEquals(2, world.seenMenus)
        world.closeMenu()
        assertOver(world, menus = 2)
    }

    @Test
    fun `a double tap reacts in Phoenix's own way if the user wants that`() = FakeApp.onEngineThread {
        val world = tapActions("""{"own":"react","others":"react"}""")
        chat(world)
        // The user lets Discord react to a double tap, so the core asks for it
        world.core { update(MESSAGES, "on" to world.events("rowPress", "rowLongPress", "rowDoubleTap")) }

        assertTrue(world.doubleTap(1))
        assertEquals(listOf(MESSAGES to "rowDoubleTap"), handed(world))
        // For a message that Duskcord never heard of, the menu opens first and closes again
        world.injected.clear()
        assertTrue(world.doubleTap(3))
        assertEquals(listOf(MESSAGES to "rowLongPress", MESSAGES to "rowDoubleTap", SHEET to "dismiss"), handed(world))
        assertOver(world)
    }

    @Test
    fun `a double tap copies the text or does nothing`() = FakeApp.onEngineThread {
        val world = tapActions("""{"own":"nothing","others":"copy"}""")
        chat(world)

        assertTrue(world.doubleTap(0))
        assertEquals(emptyList(), world.app.toasts)
        assertTrue(world.doubleTap(1))
        assertEquals(listOf("Copied the text"), world.app.toasts)
        assertEquals("other text", world.app.files[":clipboard"])
        assertEquals(emptyList(), handed(world))
        assertOver(world)
    }

    @Test
    fun `without a plugin that looks at them, double taps stay Phoenix's own`() = FakeApp.onEngineThread {
        val world = World()
        chat(world)
        assertEquals(world.events("rowPress", "rowLongPress"), world.java.prop(MESSAGES, "on"))
        assertFalse(world.doubleTap(0))

        world.core { update(MESSAGES, "on" to world.events("rowDoubleTap")) }
        assertFalse(world.doubleTap(0), "The core hears it")
        assertEquals(emptyList(), handed(world))
        assertEquals(emptyList(), world.errors)
    }

    companion object {
        private const val PLUGIN = "emirassn.double-tap-actions"
    }
}
