package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.phoenix.wire.ViewEvent
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/** Which chat each message box of Phoenix is for, as the plugins in it learn it. */
internal class EngineChatsTest : ScreenTest() {
    @Test
    fun `a chat has no channel for plugins until something names it`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(TELLER))
        world.chat()
        assertEquals(listOf("chat=0 open=undefined draft="), world.tellers)

        // The user types, and Phoenix reports the typing to Discord
        world.type("hello")
        world.hint("typing", "555")

        assertEquals(listOf("chat=555 open=555 draft=hello"), world.tellers)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `the row that the user pressed names the channel of the chat that comes`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(TELLER))
        world.channelList("777")

        assertFalse(world.press(CHANNEL_ROW), "Phoenix has to hear the press, which opens the chat")
        world.chat()

        assertEquals(listOf("chat=777 open=777 draft="), world.tellers)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `the messages that Phoenix loads name a chat that just came and no other`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(TELLER))
        world.hint("load", "900")
        world.chat()
        assertEquals(listOf("chat=900 open=900 draft="), world.tellers)

        // Phoenix loads another chat while this one shows
        world.settle(5000)
        world.hint("load", "901")
        assertEquals(listOf("chat=900 open=900 draft="), world.tellers)

        // A chat that came without a sign takes what Phoenix loads right after
        world.leaveChat()
        world.settle(5000)
        world.chat()
        assertEquals(listOf("chat=0 open=undefined draft="), world.tellers)
        world.hint("load", "902")
        assertEquals(listOf("chat=902 open=902 draft="), world.tellers)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a message for another chat names no open one`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(TELLER))
        world.chat()
        // Nothing told which chat this is, so the message that Phoenix sends is the best guess
        world.hint("send", "554")
        assertEquals(listOf("chat=554 open=554 draft="), world.tellers)
        world.hint("typing", "555")
        assertEquals(listOf("chat=555 open=555 draft="), world.tellers)

        // The user forwards a message to a chat, and Phoenix marks one in the list as read
        world.settle(5000)
        world.hint("send", "556")
        world.hint("read", "557")
        world.hint("load", "558")
        assertEquals(listOf("chat=555 open=555 draft="), world.tellers)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a chat that comes into the bar of the one before takes the channel of the pressed row`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(TELLER))
        world.chat()
        world.hint("typing", "555")
        // The list of channels beside the chat, as on a wide screen
        world.core {
            create(LIST)
            named(CHANNEL_ROW, "navigation.channel:777")
            children(LIST, CHANNEL_ROW)
            children(ROOT, CHAT, LIST)
        }

        world.press(CHANNEL_ROW)
        world.hint("load", "778")
        assertEquals(listOf("chat=555 open=555 draft="), world.tellers, "Phoenix can load other chats meanwhile")
        world.hint("load", "777")
        assertEquals(listOf("chat=777 open=777 draft="), world.tellers)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a chat over another has a channel of its own, and the chat below keeps its own`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(TELLER))
        world.chat()
        world.type("below")
        world.hint("typing", "100")

        world.thread()
        world.type("above", BOX2)
        world.hint("typing", "200")

        assertEquals(setOf("chat=100 open=200 draft=below", "chat=200 open=200 draft=above"), world.tellers.toSet())

        world.leaveThread()
        // What hangs in a view that Phoenix takes away stays until that left the screen
        world.settle()

        assertEquals(listOf("chat=100 open=100 draft=below"), world.tellers)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `the chat of the last time, which Phoenix draws before the scripts run, gets its channel from its messages`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(TELLER)) {
            phoneChat()
            rows("201", "202", "203")
        }
        assertEquals(listOf("chat=0 open=undefined draft="), world.tellers)

        // Phoenix drew the messages from its cache, and now it asks Discord for them
        world.load("100", said("203", "three"), said("202", "two"), said("201", "one"))

        assertEquals(listOf("chat=100 open=100 draft="), world.tellers)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `plugins work in a chat that is there before the scripts run`() = FakeApp.onEngineThread {
        val world = World(listOf("emirassn.char-counter", "emirassn.jumptotop")) {
            mainScreen()
            phoneChat()
            rows("201", "202")
        }
        world.ready()
        world.load("100", said("202", "two"), said("201", "one"))

        world.type("hello")
        assertTrue(world.ownTexts.any { "5" in it }, "${world.ownTexts}")
        world.type("")
        world.press(assertNotNull(world.labelled("Jump to the first message")).id)
        world.settle(500)
        assertEquals(listOf("https://discord.com/channels/10/100/100"), world.app.links)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `the messages tell when a notification opens another chat in the same bar`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(TELLER))
        world.chat()
        world.load("100", said("202", "two"), said("201", "one"))
        world.rows("201", "202")
        assertEquals(listOf("chat=100 open=100 draft="), world.tellers)

        world.load("300", said("302", "two", channel = "300"), said("301", "one", channel = "300"))
        assertEquals(listOf("chat=100 open=100 draft="), world.tellers, "Phoenix can load a chat ahead")
        world.otherRows("301", "302")

        assertEquals(listOf("chat=300 open=300 draft="), world.tellers)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a thread doesn't take the channel of the chat that it opens from`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(TELLER))
        world.chat()
        world.type("below")
        world.hint("typing", "100")
        world.hint("read", "100")

        world.thread()
        assertEquals(setOf("chat=100 open=undefined draft=below", "chat=0 open=undefined draft="), world.tellers.toSet())

        // Phoenix marks the chat below as read once more, and then loads the thread
        world.hint("read", "100")
        world.hint("load", "400")
        assertEquals(setOf("chat=100 open=400 draft=below", "chat=400 open=400 draft="), world.tellers.toSet())
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `what plugins show for a thread doesn't go into the chat below`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(TELLER))
        world.chat()
        world.hint("typing", "100")
        // Its bar has no place for replies, where the plugin of the test shows its text
        world.thread()
        world.hint("typing", "400")

        assertEquals(listOf("chat=100 open=400 draft="), tellersIn(world, CHAT))
        assertEquals(listOf("chat=400 open=400 draft="), tellersIn(world, CHAT2))
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a plugin has no button in a thread for what only the chat below can do`() = FakeApp.onEngineThread {
        val world = World(
            plugins = listOf("emirassn.better-chatbox"),
            files = settings("emirassn.better-chatbox", """{"layout":{"left":["plus"],"right":["quick:paste","quick:files","emoji"],"hidden":[]}}"""),
        )
        world.chat()
        assertEquals(listOf("Paste", "Files"), labelsIn(world, CHAT))

        // This one has no button for files, which the plugin would press
        world.thread()
        assertEquals(listOf("Paste"), labelsIn(world, CHAT2))
        assertEquals(listOf("Paste", "Files"), labelsIn(world, CHAT))
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `messages on another page or in a sheet don't tell the chat`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(TELLER))
        world.mainScreen()
        world.chat()
        world.load("300", said("302", "two", channel = "300"), said("301", "one", channel = "300"))

        for (kind in listOf("view", "sheet")) {
            world.elsewhere(kind, "301", "302")
            assertEquals(listOf("chat=0 open=undefined draft="), world.tellers, "In a $kind")
            world.leaveElsewhere()
        }

        world.load("100", said("202", "two"), said("201", "one"))
        world.rows("201", "202")
        assertEquals(listOf("chat=100 open=100 draft="), world.tellers)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a channel where the user can only read is the open one, and the chat below keeps its own`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(TELLER))
        world.mainScreen()
        world.chat()
        world.load("100", said("202", "two"), said("201", "one"))
        world.rows("201", "202")
        world.core {
            create(LIST)
            named(CHANNEL_ROW, "navigation.channel:300")
            children(LIST, CHANNEL_ROW)
            children(MAIN_PAGE, LIST, CHAT)
        }
        assertEquals(listOf("chat=100 open=100 draft="), world.tellers)

        world.press(CHANNEL_ROW)
        world.hint("load", "300")
        world.load("300", said("302", "two", channel = "300"), said("301", "one", channel = "300"))
        world.elsewhere("view", "301", "302")
        assertEquals(listOf("chat=100 open=300 draft="), world.tellers)

        world.leaveElsewhere()
        world.hint("read", "300")
        assertEquals(listOf("chat=100 open=100 draft="), world.tellers)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a press on the row of the open chat doesn't name the thread that opens later`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(TELLER))
        world.channelList("100")
        world.chat()
        world.hint("typing", "100")

        world.press(CHANNEL_ROW)
        world.settle(2000)
        world.thread()
        world.hint("read", "100")
        world.hint("load", "400")

        assertEquals(setOf("chat=100 open=400 draft=", "chat=400 open=400 draft="), world.tellers.toSet())
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `plugins know the draft that was in the box before the scripts ran`() = FakeApp.onEngineThread {
        val layout = """{"hidesAdded":false,"layout":{"left":["plus"],"right":["quick:mention","emoji"],"hidden":[]}}"""
        val world = World(listOf("emirassn.better-chatbox"), listOf(TELLER), settings("emirassn.better-chatbox", layout)) {
            mainScreen()
            phoneChat()
            core { update(BOX, "value" to WireValue.Str("see you at 8")) }
            // The user is faster than the scripts
            val typed = WireValue.Obj(listOf(table.key("text") to WireValue.Str("see you at 9")))
            assertFalse(screens.take(ViewEvent(BOX, table.key("changeText"), typed)))
        }
        assertEquals(listOf("chat=0 open=undefined draft=see you at 9"), world.tellers)

        // Phoenix's core tells the text back that the user typed before
        world.core { update(BOX, "value" to WireValue.Str("see you at 9")) }
        world.caret(8)
        world.press(assertNotNull(world.labelled("Mention")).id)
        assertEquals("see you @at 9" to 9, world.written)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a text that Phoenix writes into the chat below opens no chat`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(TELLER))
        world.chat()
        world.hint("typing", "100")
        world.thread()
        world.hint("typing", "400")

        world.core { update(BOX, "value" to WireValue.Str("a draft")) }
        world.settle()
        assertEquals(setOf("chat=100 open=400 draft=a draft", "chat=400 open=400 draft="), world.tellers.toSet())
        world.type("a draft!")
        assertEquals(setOf("chat=100 open=100 draft=a draft!", "chat=400 open=100 draft="), world.tellers.toSet())
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a text that Phoenix forces into the chat below opens no chat`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(TELLER))
        world.chat()
        world.hint("typing", "100")
        world.thread()
        world.hint("typing", "400")

        world.core {
            val forced = listOf(world.table.key("seq") to WireValue.I64(3), world.table.key("text") to WireValue.Str("a draft"))
            update(BOX, "forceValue" to WireValue.Obj(forced))
        }
        world.settle()
        // Phoenix's box tells such a text like one that the user typed
        world.type("a draft")
        assertEquals(setOf("chat=100 open=400 draft=a draft", "chat=400 open=400 draft="), world.tellers.toSet())
        world.type("a draft!")
        assertEquals(setOf("chat=100 open=100 draft=a draft!", "chat=400 open=100 draft="), world.tellers.toSet())
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a double tap on a message that nothing told of has the channel of the chat where it is`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(TAPPER))
        world.chat()
        world.hint("typing", "100")
        world.rows("903")
        // The user was in the thread last
        world.thread()
        world.hint("typing", "400")
        world.onInject = { event ->
            val isHold = world.table.name(event.event) == "rowLongPress"
            world.soon { if (isHold) world.showMenu() else world.closeMenu() }
        }

        assertTrue(world.doubleTap(0))
        world.settle()

        assertEquals(listOf("903 in 100"), world.app.toasts)
        assertEquals(emptyList(), world.errors)
    }

    private fun tellersIn(world: World, view: Int) =
        world.java.tree(view).mapNotNull { world.java.text(it.id) }.filter { it.startsWith("chat=") }

    private fun labelsIn(world: World, view: Int) =
        world.java.tree(view).filter { it.id >= OWN }.mapNotNull(world::label)

    private companion object {
        /** Tells which message the user tapped twice, and its channel. */
        val TAPPER = plugin(
            "test.tapper",
            """
            var finders = duskcord.modules.finders;
            api.cleanup(finders.getModules(finders.filters.withProps("handleAddDefaultDoubleTapReaction"), function (module) {
                api.cleanup(duskcord.patcher.instead(module, "handleAddDefaultDoubleTapReaction", function (args) {
                    toast(args[0].id + " in " + args[0].channel_id);
                }));
            }));
            """,
        )
    }
}
