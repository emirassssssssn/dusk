package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Plugins on the chat of Phoenix, from the batch of Phoenix's core to the views that Phoenix's Java side shows. */
internal class EngineScreensTest : ScreenTest() {
    @Test
    fun `without a plugin a chat stays as Phoenix draws it`() = FakeApp.onEngineThread {
        val world = World()
        world.chat()

        assertEquals(emptyList(), world.java.own, "Nothing of Duskcord is on screen")
        assertFalse(world.java.hidden(GIFT_SLOT))
        assertFalse(world.java.hidden(ATTACH_SLOT))
        assertEquals(listOf(FRAME, SEND_SLOT), world.java.children(ROW))
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `Char Counter counts what the user types in Phoenix's message box`() = FakeApp.onEngineThread {
        val world = World(plugins = listOf("emirassn.char-counter"))
        world.chat()
        assertEquals(emptyList(), world.ownTexts, "An empty box has no count")

        world.type("hello")
        assertEquals(listOf("5/2000"), world.ownTexts, "The count of the plugin shows")
        assertEquals(listOf("5/2000"), world.ownIn(BAR).mapNotNull { world.java.text(it.id) }, "It sits in the bar of the message box")

        world.type("hello there")
        assertEquals(listOf("11/2000"), world.ownTexts, "The count follows the text")

        world.type("")
        assertEquals(emptyList(), world.ownTexts, "The count leaves with the text")
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `Jump To Top puts its button beside Phoenix's message box`() = FakeApp.onEngineThread {
        val world = World(plugins = listOf("emirassn.jumptotop"))
        world.chat()

        val button = assertNotNull(world.labelled("Jump to the first message"), "The button of the plugin is on screen")
        val row = world.java.children(ROW)
        assertEquals(FRAME, row.first())
        assertEquals(SEND_SLOT, row.last())
        assertEquals(3, row.size, "One view of the plugin sits between the frame of the box and the send button")
        assertTrue(world.java.tree(row[1]).any { it.id == button.id })
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `Jump To Top goes to the first message with one of Discord's links`() = FakeApp.onEngineThread {
        val world = World(plugins = listOf("emirassn.jumptotop"))
        world.ready()
        world.chat()
        world.hint("read", "100")
        val button = assertNotNull(world.labelled("Jump to the first message"))

        assertTrue(world.press(button.id), "A press on a view of Duskcord never reaches the core")
        world.settle(500)
        // No message of a channel is older than the channel, so the link names the channel as the message
        assertEquals(listOf("https://discord.com/channels/10/100/100"), world.app.links)

        // Phoenix loads the messages around it, and the oldest one is the first of the chat
        val page = arrayOf(said("1003", "third"), said("1002", "second"), said("1001", "first"))
        world.load("100", *page, around = "100")
        assertEquals("https://discord.com/channels/10/100/1001", world.app.links.last())
        assertEquals(2, world.app.links.size)

        world.load("100", *page, around = "1001")
        assertEquals(2, world.app.links.size, "Phoenix is there")
        assertEquals(emptyList(), world.app.toasts)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `Jump To Top goes to the first message of a thread`() = FakeApp.onEngineThread {
        val world = World(plugins = listOf("emirassn.jumptotop"))
        world.ready()
        world.gateway("THREAD_LIST_SYNC", """{"guild_id":"10","threads":[{"id":"900","type":11,"name":"help","parent_id":"100"}]}""")
        world.chat()
        world.hint("read", "900")

        world.press(assertNotNull(world.labelled("Jump to the first message")).id)
        world.settle(500)

        assertEquals(listOf("https://discord.com/channels/10/900/900"), world.app.links)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `Jump To Top says when it can't jump, as in a chat whose channel nothing told`() = FakeApp.onEngineThread {
        val world = World(plugins = listOf("emirassn.jumptotop"))
        world.chat()

        world.press(assertNotNull(world.labelled("Jump to the first message")).id)
        world.settle(500)

        assertEquals(emptyList(), world.app.links)
        assertTrue(world.app.toasts.any { "first message" in it }, "The plugin answers the press: ${world.app.toasts}")
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `the views of a plugin leave with the chat and come back with the next one`() = FakeApp.onEngineThread {
        val world = World(plugins = listOf("emirassn.jumptotop"))
        world.chat()
        assertNotNull(world.labelled("Jump to the first message"))

        world.leaveChat()
        world.settle(1000)
        assertEquals(emptyList(), world.java.own, "Nothing of the plugin stays behind")

        world.chat()
        assertNotNull(world.labelled("Jump to the first message"), "The next chat has the button again")
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a plugin that leaves a button of Discord out hides it in Phoenix`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(hider("ChatInputActionButtonGiftOrThread")))
        world.chat()

        assertTrue(world.java.hidden(GIFT_SLOT), "The gift button is hidden with the view around it, so no gap stays")
        assertFalse(world.java.hidden(ATTACH_SLOT), "Every other button stays")
        assertFalse(world.java.hidden(EMOJI_SLOT))
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a plugin that fails in the bar leaves Phoenix all of its buttons`() = FakeApp.onEngineThread {
        val hider = hider("ChatInputActionButtonGiftOrThread")
        val world = World(ownPlugins = listOf(hider, breaker("modules/chat_input/native/ChatInput.tsx"), TELLER))
        world.chat()
        assertTrue(world.java.hidden(GIFT_SLOT))
        assertEquals(1, world.tellers.size)
        // The bar is drawn once more some time after the plugins started
        world.settle(1000)

        // The bar is drawn again with its channel, and the plugin fails
        world.type("break")
        world.hint("typing", "555")
        for (slot in listOf(GIFT_SLOT, ATTACH_SLOT, EMOJI_SLOT)) assertFalse(world.java.hidden(slot), "The view $slot shows")
        world.settle(1000)
        assertEquals(emptyList(), world.java.own, "Nothing of a plugin stays in the bar")
        val error = world.failures.single()
        assertTrue(error.startsWith("A plugin failed in Phoenix's chat bar, which stays Discord's own: "), error)

        // The next draw asks the plugins again
        world.type("go on")
        world.hint("typing", "556")
        assertTrue(world.java.hidden(GIFT_SLOT))
        assertEquals(listOf("chat=556 open=556 draft=go on"), world.tellers)
        assertEquals(1, world.failures.size)
    }

    @Test
    fun `a plugin that fails deep in the bar leaves Phoenix all of its buttons`() = FakeApp.onEngineThread {
        val hider = hider("ChatInputActionButtonGiftOrThread")
        val world = World(ownPlugins = listOf(hider, breaker("modules/chat_input/native/ChatInputContextBar.tsx")))
        world.chat()
        assertTrue(world.java.hidden(GIFT_SLOT))

        world.type("break")
        world.hint("typing", "555")
        for (slot in listOf(GIFT_SLOT, ATTACH_SLOT, EMOJI_SLOT)) assertFalse(world.java.hidden(slot), "The view $slot shows")
        assertEquals(1, world.failures.size, "${world.errors}")
    }

    @Test
    fun `Markdown Preview shows what the user writes above Phoenix's message box`() = FakeApp.onEngineThread {
        val world = World(plugins = listOf("emirassn.markdown-preview"))
        world.chat()
        assertEquals(emptyList(), world.ownTexts)

        world.type("this is **bold**")
        val texts = world.ownIn(BARS).mapNotNull { world.java.text(it.id) }
        assertTrue("PREVIEW" in texts, "The card of the plugin is in the bars above the box: $texts")
        assertTrue(texts.any { "bold" in it }, "It shows the text: $texts")

        world.type("")
        assertEquals(emptyList(), world.ownTexts, "An empty box has no preview")
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `Quick Delete answers Phoenix's question about deleting a message`() = FakeApp.onEngineThread {
        val world = World(plugins = listOf("emirassn.quick-delete"))
        world.chat()
        world.menu()

        // Phoenix deletes the message when its button is pressed, and takes the question away
        world.onInject = { event ->
            if (event.node == YES) world.closeQuestion()
        }
        assertFalse(world.press(DELETE_ROW), "The core hears the press on its own row")
        world.question()

        assertEquals(listOf(YES), world.injected.map { it.node }, "Duskcord pressed the button that deletes")
        assertEquals(world.table.key("press"), world.injected.single().event)
        assertFalse(world.java.has(MODAL), "Phoenix took its question away")
        assertEquals(0, world.seenQuestions, "The user never saw the question")
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a question that Phoenix keeps after Quick Delete's press shows, so the user can answer it`() = FakeApp.onEngineThread {
        val world = World(plugins = listOf("emirassn.quick-delete"))
        world.chat()
        world.menu()

        // This Phoenix does nothing with the press
        world.press(DELETE_ROW)
        world.question()
        assertEquals(listOf(YES), world.injected.map { it.node })
        assertTrue(world.java.hidden(MODAL), "The question waits for Phoenix to take it away")

        world.settle(3000)

        assertTrue(world.java.has(MODAL))
        assertFalse(world.java.hidden(MODAL), "The question shows")
        assertEquals(WireValue.F64(1.0), world.java.prop(MODAL, "opacity"))
        assertEquals(1, world.injected.size, "Duskcord presses once")
        assertTrue(world.app.logs.any { "kept its question" in it.second }, "The log says why the question shows")
    }

    @Test
    fun `without Quick Delete Phoenix asks as always`() = FakeApp.onEngineThread {
        val world = World()
        world.chat()
        world.menu()

        world.press(DELETE_ROW)
        world.question()

        assertEquals(emptyList(), world.injected)
        assertFalse(world.java.hidden(MODAL), "The question shows")
        assertNull(world.java.prop(MODAL, "opacity"))
    }

    @Test
    fun `a question about deleting that the menu didn't ask shows`() = FakeApp.onEngineThread {
        val world = World(plugins = listOf("emirassn.quick-delete"))
        world.chat()

        // No press on the row of the menu came before it
        world.question()

        assertEquals(emptyList(), world.injected, "Duskcord pressed nothing")
        assertFalse(world.java.hidden(MODAL), "The question shows")
        assertEquals(emptyList(), world.errors)
    }

    /** The buttons of Duskcord in Phoenix's bar, by what a screen reader says, in their order. */
    private fun buttons(world: World): List<String> =
        world.ownIn(ROW).mapNotNull(world::label)

    private fun pressButton(world: World, label: String) {
        assertTrue(world.press(assertNotNull(world.labelled(label), "$label is in the bar").id))
        world.settle(200)
    }

    @Test
    fun `Better Chatbox puts the buttons that the user added into Phoenix's bar`() = FakeApp.onEngineThread {
        val world = World(
            plugins = listOf("emirassn.better-chatbox"),
            files = settings("emirassn.better-chatbox", CHATBOX),
        )
        world.chat()
        // What Phoenix has no way for doesn't show: GIFs
        assertEquals(listOf("Clear", "Greeting", "Paste", "Files"), buttons(world))

        // A text of the user goes into the box, and the keyboard opens
        pressButton(world, "Greeting")
        assertEquals("Hello there" to 11, world.written)
        assertEquals(BOX, world.java.focused)
        // The text needs the room
        assertEquals(emptyList(), buttons(world))

        world.type("")
        assertEquals(listOf("Clear", "Greeting", "Paste", "Files"), buttons(world))

        // Phoenix has files behind its plus
        world.injected.clear()
        pressButton(world, "Files")
        assertEquals(listOf(ATTACH), world.injected.map { it.node })
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `the buttons of Better Chatbox write where the caret is`() = FakeApp.onEngineThread {
        val world = World(
            plugins = listOf("emirassn.better-chatbox"),
            files = settings("emirassn.better-chatbox", """{"hidesAdded":false,""" + CHATBOX.drop(1)),
        )
        world.chat()

        world.type("one two")
        world.caret(3)
        pressButton(world, "Greeting")
        assertEquals("oneHello there two" to 14, world.written)

        // In place of what is marked
        world.type("one two")
        world.caret(4, 7)
        world.app.files[":clipboard"] = "three"
        pressButton(world, "Paste")
        assertEquals("one three" to 9, world.written)

        // Phoenix puts the text of a message into the box that the user edits. The caret goes to its end.
        world.caret(1)
        world.core { update(BOX, "value" to WireValue.Str("an older message")) }
        pressButton(world, "Greeting")
        assertEquals("an older messageHello there" to 27, world.written)
        world.type("one three")

        // A second press brings the text back
        pressButton(world, "Clear")
        assertEquals("" to 0, world.written)
        assertTrue(world.app.toasts.any { "Cleared" in it })
        pressButton(world, "Clear")
        assertEquals("one three" to 9, world.written)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `Better Chatbox takes a button of another plugin out of Phoenix's bar`() = FakeApp.onEngineThread {
        val both = listOf("emirassn.better-chatbox", "emirassn.jumptotop")
        val jump = "Jump to the first message"
        val world = World(plugins = both)
        world.chat()
        assertEquals(listOf(jump), buttons(world))
        // The settings of the plugin list the button from now on
        world.settle(1500)
        val saved = world.app.files.getValue("/data/files/duskcord/plugins/storage/emirassn.better-chatbox/storage.json")
        assertTrue("plugin:$jump" in saved, saved)

        val without = World(
            plugins = both,
            files = settings("emirassn.better-chatbox", """{"layout":{"left":["plus"],"right":["gift","emoji"],"hidden":["plugin:$jump"]}}"""),
        )
        without.chat()
        assertEquals(emptyList(), buttons(without))
        assertEquals(emptyList(), world.errors + without.errors)
    }

    @Test
    fun `the plugins of the store run together on a chat of Phoenix`() = FakeApp.onEngineThread {
        val world = World(plugins = FakeApp.builtPlugins().map { it.first["id"] as String })
        world.chat()
        world.type("some **text**")

        assertNotNull(world.labelled("Jump to the first message"))
        assertTrue(world.ownTexts.any { it == "PREVIEW" })
        assertTrue("13/2000" in world.ownTexts, "The count shows: ${world.ownTexts}")
        // Bluetooth Audio Fix says that Phoenix has no audio manager for it, which is so
        assertEquals(emptyList(), world.errors.filterNot { "bluetooth-audio-fix" in it })
    }

    @Test
    fun `plugins find their places in a chat that is built as a phone's log names it`() = FakeApp.onEngineThread {
        val world = World(plugins = listOf("emirassn.jumptotop", "emirassn.char-counter", "emirassn.markdown-preview"))
        world.phoneChat()
        world.type("some **text**")

        // No view is named `send` there, so the button stands in the frame, before the button for emojis
        val frame = world.java.children(FRAME)
        assertEquals(listOf(ATTACH, BOX, GIFT), frame.take(3))
        assertEquals(EMOJI, frame.last())
        assertEquals(5, frame.size, "One view of Duskcord is in the frame")
        assertTrue(world.ownIn(FRAME).any { world.label(it) == "Jump to the first message" })
        // The preview is in the bars for replies, which stand beside the container here
        assertTrue(world.ownIn(BARS).any { world.java.text(it.id) == "PREVIEW" })
        assertEquals(listOf(GREETING, BARS, SUGGESTIONS, BAR, KEYBOARD), world.java.children(ROOM))
        // The count hangs at the end of the container
        assertEquals(listOf(LARGE_SLOT, FRAME), world.java.children(BAR).take(2))
        assertTrue(world.ownIn(BAR).any { world.java.text(it.id) == "13/2000" })
        assertEquals(emptyList(), world.errors)

        // The log tells how this Discord builds its bar, from the view around the container
        val note = world.lines.single { "around a place for plugins" in it }
        assertTrue("Here: view composer-room [view chat-input-greeting, view chat-input-bars, " in note, note)
        assertTrue("input composer" in note && note.endsWith("view keyboard-slot]"), note)
        assertTrue("Above: view composer-floating < " in note, note)
    }

    @Test
    fun `the log tells once how Phoenix builds the parts of its screens`() = FakeApp.onEngineThread {
        val world = World()
        world.chat()
        world.rows(MESSAGE, "902")
        fun notes() = world.lines.filter { it.startsWith("Phoenix's views around a place for plugins") && "(composer)" !in it }
        assertEquals(emptyList(), notes(), "Phoenix may still be at work on it")

        world.settle(2000)
        assertEquals(
            listOf(
                "Phoenix's views around a place for plugins (message). Above: list (2) < view (2) < view. Here: view message-row " +
                    "[view [image message.avatar:#, view [text message.author:#, view message.content:# [text]]]]",
            ),
            notes(),
        )
        world.moreRows(MESSAGE, "902", "903")
        world.settle(2000)
        assertEquals(1, notes().size)

        // A part that leaves before the note is none, and the next one counts
        fun servers(view: Int) = world.core {
            create(view)
            named(view + 1, "navigation.messages")
            children(view, view + 1)
            children(ROOT, CHAT, view)
        }
        servers(700)
        world.core {
            children(ROOT, CHAT)
            delete(700, 701)
        }
        world.settle(2000)
        assertEquals(1, notes().size)
        servers(710)
        world.settle(2000)
        assertTrue("(servers)" in notes().last() && "view navigation.messages" in notes().last(), notes().last())
        assertEquals(2, notes().size)
        assertEquals(emptyList(), world.errors)
    }

    private companion object {
        /** A plugin that wraps the component of the chat bar at [path] and fails there while the message box says so. */
        fun breaker(path: String) = plugin(
            "test.breaker",
            """
            var drafts;
            api.cleanup(duskcord.discord.flux.getStore("DraftStore", function (store) { drafts = store; }));
            var finders = duskcord.discord.utils.modules.finders;
            api.cleanup(finders.getModuleWithImportedPath("$path", function (module) {
                api.cleanup(duskcord.react.jsxRuntime.insteadJSX(module.default, function (args, jsx) {
                    if (drafts.getDraft(args[1].channel.id, 0) === "break") throw new Error("for the test");
                    return jsx.apply(undefined, args);
                }));
            }));
            """,
        )

        /** Settings of Better Chatbox with buttons on both sides of the text, and without Discord's gift. */
        const val CHATBOX = """{"layout":{"left":["plus","quick:clear","text:1"],"right":["quick:paste","quick:gif","quick:files","emoji"],""" +
            """"hidden":["gift"]},"textButtons":[{"id":"text:1","name":"Greeting","text":"Hello there","icon":"HeartIcon"}]}"""
    }
}
