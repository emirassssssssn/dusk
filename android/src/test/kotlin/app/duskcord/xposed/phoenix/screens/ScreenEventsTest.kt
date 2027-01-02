package app.duskcord.xposed.phoenix.screens

import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.BAR
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.BOX
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.GIFT
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.MESSAGES
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.PLUS
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.ROOT
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.SEND
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.ViewEvent
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** What scripts hear and ask of Phoenix's own screens, and the events that they hand to Phoenix's core. */
class ScreenEventsTest {
    private val rig = ScreensRig()
    private val java get() = rig.java

    @AfterTest
    fun `nothing shows wrong`() {
        assertEquals(emptyList(), java.problems)
        assertEquals(emptyList(), java.rejected)
    }

    /** Asks for events as a script does: each kind with the names of its views, or with none. */
    private fun listen(vararg rules: Pair<String, List<String>?>): Int =
        rig.screens.listen(rules.map { (event, names) -> if (names == null) mapOf("e" to event) else mapOf("e" to event, "n" to names) })

    /** The events that JS heard of the core's views: the kind, the view, its name and what came with it. */
    private fun told(): List<List<Any?>> = rig.heard("e").map { it.drop(1) }

    private fun text(value: String) = rig.field("text", WireValue.Str(value))

    private fun index(value: Int) = rig.field("index", WireValue.I32(value))

    /** Another field that the user can write into, beside the message box. */
    private fun search() = rig.core {
        named(SEARCH, "search.field", "input")
        edit(ROOT, MESSAGES, BAR, SEARCH)
    }

    /** Rows in the list of messages. The list has the rows from the place 40 on. */
    private fun rows() = rig.core {
        // A message whose text carries its id, two views down
        create(100)
        create(101)
        named(102, "message.content:1234567890123456789")
        children(101, 102)
        children(100, 101)
        // One that shows who wrote it first
        create(110)
        named(111, "message.author:222")
        named(112, "message.content:222")
        children(110, 111, 112)
        // A row that shows no message, such as a day
        create(120)
        children(MESSAGES, 100, 110, 120)
        update(MESSAGES, "first" to WireValue.I32(40))
    }

    // region Events

    @Test
    fun `an event on a view of a script goes to the script and not to the core`() {
        rig.chat()
        rig.graft(7, """["c",1,"input",{}],["c",2,"text",{"text":"mine"}],["r",[2,1]]""", rig.place(BAR, "end"))
        val mine = rig.own("mine")
        val field = java.children(BAR).last()

        assertTrue(rig.event(mine, "press"))
        assertTrue(rig.event(field, "changeText", text("typed")))
        assertEquals(listOf(Triple(2, "press", "{}"), Triple(1, "changeText", """{"text":"typed"}""")), rig.events.toList())

        // An event that Phoenix's table doesn't name still stays away from the core, which doesn't know the view
        assertTrue(rig.screens.take(ViewEvent(mine, 60_000, WireValue.Null)))
        assertEquals(2, rig.events.size)

        // A view of Duskcord's pages is none of a script
        assertFalse(rig.event(rig.ids.takeId(), "press"))
        // And neither is one that left
        rig.graft(7, closed = true)
        assertFalse(rig.event(mine, "press"))
        assertEquals(2, rig.events.size)
        assertEquals(emptyList(), told())
    }

    @Test
    fun `tells a press on a view that a script named, and the core still gets it`() {
        rig.chat()
        assertEquals(1, listen("press" to listOf("composer.gift", "composer.s*")))

        assertFalse(rig.event(GIFT, "press"))
        assertFalse(rig.event(SEND, "press"))
        // A view that no script named, another kind of event, a view without a name and one that isn't there
        rig.event(PLUS, "press")
        rig.event(GIFT, "longPress")
        rig.event(BAR, "press")
        rig.event(999, "press")

        assertEquals(
            listOf(
                listOf("press", GIFT, "composer.gift", emptyMap<String, Any?>()),
                listOf("press", SEND, "composer.send", emptyMap<String, Any?>()),
            ),
            told(),
        )
        assertTrue(rig.events.isEmpty())
    }

    @Test
    fun `tells only the numbers that come with an event`() {
        rig.chat()
        listen("layout" to listOf("composer"))

        val payload = WireValue.Obj(
            listOf(
                rig.key("width") to WireValue.F64(320.5),
                rig.key("height") to WireValue.I32(48),
                rig.key("text") to WireValue.Str("a secret"),
            ),
        )
        rig.event(BOX, "layout", payload)

        assertEquals(listOf(listOf("layout", BOX, "composer", mapOf("width" to 320.5, "height" to 48))), told())
    }

    @Test
    fun `a press is only told for named views, and one rule doesn't undo another`() {
        rig.chat()
        // A press for no view in particular, one for the gift button, and a kind that no script can hear
        assertEquals(1, listen("press" to null, "press" to listOf("composer.gift"), "doubleTap" to listOf("composer")))

        rig.event(GIFT, "press")
        rig.event(SEND, "press")
        rig.event(BOX, "doubleTap")
        assertEquals(listOf(listOf("press", GIFT, "composer.gift", emptyMap<String, Any?>())), told())

        // Other rules take the place of the ones before
        assertEquals(0, listen("press" to null))
        rig.event(GIFT, "press")
        assertEquals(1, told().size)
        assertEquals(0, rig.screens.listen("no list"))
    }

    @Test
    fun `tells which message a held row shows`() {
        rig.chat()
        rows()
        assertEquals(1, listen("rowLongPress" to null))

        assertFalse(rig.event(MESSAGES, "rowLongPress", index(41)))
        rig.event(MESSAGES, "rowLongPress", rig.field("index", WireValue.F64(40.0)))
        rig.event(MESSAGES, "rowLongPress", index(42))
        // A row that the list doesn't have on screen
        rig.event(MESSAGES, "rowLongPress", index(39))
        // No place in the list, and another kind of event
        rig.event(MESSAGES, "rowLongPress")
        rig.event(MESSAGES, "rowPress", index(41))

        assertEquals(
            listOf(
                listOf("rowLongPress", MESSAGES, null, mapOf("index" to 41, "row" to 110, "message" to "222")),
                listOf("rowLongPress", MESSAGES, null, mapOf("index" to 40, "row" to 100, "message" to "1234567890123456789")),
                listOf("rowLongPress", MESSAGES, null, mapOf("index" to 42, "row" to 120)),
                listOf("rowLongPress", MESSAGES, null, mapOf("index" to 39)),
            ),
            told(),
        )
    }

    @Test
    fun `tells the rows of the lists that a script named`() {
        rig.chat()
        rows()
        rig.core {
            named(130, "channels", "list", "first" to WireValue.I32(0))
            create(131)
            children(130, 131)
            edit(ROOT, MESSAGES, BAR, 130)
        }
        assertEquals(2, listen("rowPress" to listOf("channels"), "rowDoubleTap" to listOf("channels"), "rowDoubleTap" to null))

        rig.event(MESSAGES, "rowPress", index(40))
        rig.event(130, "rowPress", index(0))
        // Asked for once without a name, so for every list
        rig.event(MESSAGES, "rowDoubleTap", index(40))

        assertEquals(
            listOf(
                listOf("rowPress", 130, "channels", mapOf("index" to 0, "row" to 131)),
                listOf("rowDoubleTap", MESSAGES, null, mapOf("index" to 40, "row" to 100, "message" to "1234567890123456789")),
            ),
            told(),
        )
    }

    @Test
    fun `reads the id of a message out of the name of its parts`() {
        assertEquals("1234567890123456789", PhoenixScreens.messageId("message.content:1234567890123456789"))
        assertEquals("12", PhoenixScreens.messageId("message.author:12"))
        assertNull(PhoenixScreens.messageId("message.content:"))
        assertNull(PhoenixScreens.messageId("message.content:12a"))
        assertNull(PhoenixScreens.messageId("message.actions.reply"))
        assertNull(PhoenixScreens.messageId("channel.row:12"))
        assertNull(PhoenixScreens.messageId("message.content:" + "1".repeat(25)))
    }

    // endregion

    // region Double taps on messages

    private fun names(vararg names: String) = WireValue.Arr(names.map { WireValue.Str(it) })

    /** The events that Phoenix's Java side tells of the list [id]. */
    private fun on(id: Int = MESSAGES) = java.prop(id, "on")

    /** A chat whose list of messages tells a held row, as Phoenix's does. */
    private fun heldChat() {
        rig.chat()
        rig.core { update(MESSAGES, "on" to names("rowPress", "rowLongPress")) }
        rows()
    }

    @Test
    fun `a list of messages tells double taps while a script asks, and the core doesn't hear them`() {
        heldChat()
        assertEquals(1, listen("rowDoubleTap" to null))
        // The list changes on the thread of the core
        assertEquals(names("rowPress", "rowLongPress"), on())
        rig.advance()
        assertEquals(names("rowPress", "rowLongPress", "rowDoubleTap"), on())

        assertTrue(rig.event(MESSAGES, "rowDoubleTap", index(41)))
        // A row without a message, and one that isn't on screen, are none of a script
        assertFalse(rig.event(MESSAGES, "rowDoubleTap", index(42)))
        assertFalse(rig.event(MESSAGES, "rowDoubleTap", index(90)))
        assertEquals(listOf(listOf("rowDoubleTap", MESSAGES, null, mapOf("index" to 41, "row" to 110, "message" to "222"))), told())

        // No script asks anymore, so the list is as the core made it
        listen("rowLongPress" to null)
        rig.advance()
        assertEquals(names("rowPress", "rowLongPress"), on())
        assertFalse(rig.event(MESSAGES, "rowDoubleTap", index(41)))
        assertEquals(1, told().size)
    }

    @Test
    fun `a list that comes later tells double taps from the batch that brings its first message`() {
        rig.chat()
        listen("rowDoubleTap" to null)
        rig.advance()
        // No message, so nothing says that this is a list of messages
        assertNull(on())

        rows()
        assertEquals(names("rowDoubleTap"), on())
        // Other lists stay as they are
        rig.core {
            named(130, "channels", "list", "first" to WireValue.I32(0), "on" to names("rowPress"))
            named(131, "channel:5")
            children(130, 131)
            edit(ROOT, MESSAGES, BAR, 130)
        }
        assertEquals(names("rowPress"), on(130))

        // The list had no events of the core, so it gets none back
        listen()
        rig.advance()
        assertNull(on())
    }

    @Test
    fun `the events that the core asks a list for stay, whenever it changes them`() {
        heldChat()
        listen("rowDoubleTap" to null)
        rig.advance()

        rig.core { update(MESSAGES, "on" to names("rowPress", "scrollOffset")) }
        assertEquals(names("rowPress", "scrollOffset", "rowDoubleTap"), on())

        // The user lets Discord react to a double tap, so the core asks for it itself
        rig.core { update(MESSAGES, "on" to names("rowDoubleTap", "rowPress")) }
        assertEquals(names("rowDoubleTap", "rowPress"), on())
        assertTrue(rig.event(MESSAGES, "rowDoubleTap", index(41)))
        listen()
        rig.advance()
        assertEquals(names("rowDoubleTap", "rowPress"), on())
        // And hears it again
        assertFalse(rig.event(MESSAGES, "rowDoubleTap", index(41)))
    }

    @Test
    fun `a script passes a double tap on once, as the same row held`() {
        heldChat()
        listen("rowDoubleTap" to null)
        rig.advance()
        // Phoenix's Java side says with each event of a row which version of the list it means
        val payload = WireValue.Obj(listOf(rig.key("index") to WireValue.I32(41), rig.key("epoch") to WireValue.I64(7)))

        // There was no double tap yet
        assertFalse(rig.screens.passTap(MESSAGES, true))
        rig.event(MESSAGES, "rowDoubleTap", payload)
        // The core didn't ask for a double tap, so it gets none
        assertFalse(rig.screens.passTap(MESSAGES, false))
        assertFalse(rig.screens.passTap(BAR, true))
        assertTrue(rig.injected.isEmpty())

        assertTrue(rig.screens.passTap(MESSAGES, true))
        assertEquals(listOf(ViewEvent(MESSAGES, rig.key("rowLongPress"), payload)), rig.injected)
        assertFalse(rig.screens.passTap(MESSAGES, true))
        assertEquals(1, rig.injected.size)
    }

    @Test
    fun `a script passes a double tap on to a core that asked for it`() {
        heldChat()
        rig.core { update(MESSAGES, "on" to names("rowDoubleTap")) }
        listen("rowDoubleTap" to null)
        rig.advance()

        assertTrue(rig.event(MESSAGES, "rowDoubleTap", index(40)))
        // The core doesn't ask for a held row here
        assertFalse(rig.screens.passTap(MESSAGES, true))
        assertTrue(rig.screens.passTap(MESSAGES, false))
        assertEquals(listOf(ViewEvent(MESSAGES, rig.key("rowDoubleTap"), index(40))), rig.injected)

        // A script can look at the menu first and let the core react then
        rig.core { update(MESSAGES, "on" to names("rowDoubleTap", "rowLongPress")) }
        assertFalse(rig.screens.passTap(MESSAGES, false))
        assertTrue(rig.screens.passTap(MESSAGES, true))
        assertFalse(rig.screens.passTap(MESSAGES, true))
        assertEquals(2, rig.injected.size)
    }

    @Test
    fun `a double tap is only passed on for a moment, and for the message that it hit`() {
        heldChat()
        listen("rowDoubleTap" to null)
        rig.advance()

        rig.event(MESSAGES, "rowDoubleTap", index(41))
        rig.advance(PhoenixScreens.TAP_MS + 1)
        assertFalse(rig.screens.passTap(MESSAGES, true))

        // Another message is at that place meanwhile
        rig.event(MESSAGES, "rowDoubleTap", index(41))
        rig.core { update(MESSAGES, "first" to WireValue.I32(41)) }
        assertFalse(rig.screens.passTap(MESSAGES, true))
        rig.core { update(MESSAGES, "first" to WireValue.I32(40)) }
        // No script asks for double taps anymore
        listen()
        assertFalse(rig.screens.passTap(MESSAGES, true))
        assertTrue(rig.injected.isEmpty())
    }

    @Test
    fun `no list tells double taps after the scripts stopped`() {
        heldChat()
        listen("rowDoubleTap" to null)
        rig.advance()
        rig.event(MESSAGES, "rowDoubleTap", index(41))

        java.apply(UiOps.encode(rig.screens.jsStopped()))
        assertEquals(names("rowPress", "rowLongPress"), on())
        assertFalse(rig.screens.passTap(MESSAGES, true))
        rig.core { update(MESSAGES, "on" to names("rowPress")) }
        assertEquals(names("rowPress"), on())
    }

    @Test
    fun `a list of messages is as the core made it after a failure`() {
        heldChat()
        listen("rowDoubleTap" to null)
        rig.advance()

        rig.screens.failed(IllegalStateException("broken"))
        rig.advance()
        assertEquals(names("rowPress", "rowLongPress"), on())
        assertFalse(rig.event(MESSAGES, "rowDoubleTap", index(41)))
    }

    @Test
    fun `a chat of a core that started anew tells double taps again`() {
        heldChat()
        listen("rowDoubleTap" to null)
        rig.advance()
        rig.event(MESSAGES, "rowDoubleTap", index(41))

        rig.core { root(0) }
        assertFalse(rig.screens.passTap(MESSAGES, true))
        heldChat()
        assertEquals(names("rowPress", "rowLongPress", "rowDoubleTap"), on())
    }

    // endregion

    // region The message box

    @Test
    fun `tells what the user types into the message box, and into no other field`() {
        rig.chat()
        search()
        // Nothing is told before a script asks, and a script that comes later can ask for the text
        rig.event(BOX, "changeText", text("early"))
        rig.event(SEARCH, "changeText", text("a secret"))
        assertEquals("early", rig.screens.textOf(BOX))
        assertNull(rig.screens.textOf(SEARCH))
        assertEquals(1, listen("changeText" to null))

        assertFalse(rig.event(BOX, "changeText", text("hello")))
        rig.event(SEARCH, "changeText", text("a secret"))
        // Without a text there is nothing to tell
        rig.event(BOX, "changeText")

        assertEquals(listOf(listOf("changeText", BOX, "composer", mapOf("text" to "hello"))), told())
        assertEquals("hello", rig.screens.textOf(BOX))
        assertNull(rig.screens.textOf(SEARCH))
        assertNull(rig.screens.textOf(GIFT))
        assertNull(rig.screens.textOf(999))
        // What the user types is never in the log
        assertFalse((rig.infos + rig.warnings).any { "hello" in it || "secret" in it || "early" in it })
    }

    @Test
    fun `tells the text that the core puts into the message box`() {
        rig.chat()
        search()
        listen("changeText" to null)

        rig.core {
            update(BOX, "value" to WireValue.Str("a draft"))
            update(SEARCH, "value" to WireValue.Str("a search"))
        }
        rig.core {
            update(BOX, "forceValue" to WireValue.Obj(listOf(rig.key("seq") to WireValue.I64(3), rig.key("text") to WireValue.Str(""))))
        }

        assertEquals(
            listOf(
                listOf("changeText", BOX, "composer", mapOf("text" to "a draft", "core" to true)),
                listOf("changeText", BOX, "composer", mapOf("text" to "", "core" to true)),
            ),
            told(),
        )
        assertEquals("", rig.screens.textOf(BOX))
        assertNull(rig.screens.textOf(SEARCH))

        // No script listens anymore
        listen()
        rig.core { update(BOX, "value" to WireValue.Str("later")) }
        assertEquals("later", rig.screens.textOf(BOX))
        assertEquals(2, told().size)
    }

    @Test
    fun `tells nothing of a text that comes back from the core late`() {
        rig.chat()
        listen("changeText" to null)
        for (typed in listOf("h", "he")) rig.event(BOX, "changeText", text(typed))
        for (answer in listOf("h", "he")) rig.core { update(BOX, "value" to WireValue.Str(answer)) }

        assertEquals("he", rig.screens.textOf(BOX))
        assertEquals(
            listOf("h", "he").map { listOf("changeText", BOX, "composer", mapOf("text" to it)) },
            told(),
        )
    }

    @Test
    fun `tells a text of the core that looked like an old one a little later`() {
        rig.chat()
        listen("changeText" to null)
        // The user typed a letter again, and the core took all of it at once
        for (typed in listOf("h", "", "h")) rig.event(BOX, "changeText", text(typed))
        rig.core { update(BOX, "value" to WireValue.Str("h")) }
        // The message left, so the core empties the box
        rig.core { update(BOX, "value" to WireValue.Str("")) }
        val typed = listOf("h", "", "h").map { listOf("changeText", BOX, "composer", mapOf("text" to it)) }

        rig.advance(PhoenixScreens.DOUBT_MS - 1)
        assertEquals(typed, told())
        rig.advance(1)
        assertEquals(typed + listOf(listOf("changeText", BOX, "composer", mapOf("text" to "", "core" to true))), told())
        assertEquals("", rig.screens.textOf(BOX))

        // Nothing waits anymore
        for (again in listOf("a", "b", "a")) rig.event(BOX, "changeText", text(again))
        rig.core { update(BOX, "value" to WireValue.Str("a")) }
        rig.advance(PhoenixScreens.DOUBT_MS)
        assertEquals(7, told().size)
        rig.core { update(BOX, "value" to WireValue.Str("b")) }
        assertEquals(8, told().size)
    }

    @Test
    fun `a text that the core chose before the user typed on doesn't count`() {
        rig.chat()
        listen("changeText" to null)
        fun typed(text: String, count: Long) = rig.event(
            BOX,
            "changeText",
            WireValue.Obj(listOf(rig.key("text") to WireValue.Str(text), rig.key("eventCount") to WireValue.I64(count))),
        )
        typed("hello", 1)
        typed("hello w", 2)
        rig.core {
            val fields = listOf(rig.key("seq") to WireValue.I64(3), rig.key("text") to WireValue.Str(""), rig.key("eventCount") to WireValue.I64(1))
            update(BOX, "forceValue" to WireValue.Obj(fields))
        }
        assertEquals("hello w", rig.screens.textOf(BOX))
        typed("w", 3)

        assertEquals("w", rig.screens.textOf(BOX))
        assertEquals(listOf("hello", "hello w", "w").map { listOf("changeText", BOX, "composer", mapOf("text" to it)) }, told())
    }

    @Test
    fun `a view that stops being the message box loses its text`() {
        rig.chat()
        listen("changeText" to null)
        rig.event(BOX, "changeText", text("hello"))

        rig.core { rename(BOX, "search.field") }
        assertNull(rig.screens.textOf(BOX))
        rig.core { rename(BOX, "composer") }
        assertNull(rig.screens.textOf(BOX))
    }

    @Test
    fun `puts a text into the message box as if the user typed it`() {
        rig.chat()
        search()
        listen("changeText" to null)
        // A hand that waves is two units of a Java text
        val waving = "hello \uD83D\uDC4B"

        assertTrue(rig.screens.setText(BOX, waving))
        // The core hears of it as of typing
        assertEquals(listOf(ViewEvent(BOX, rig.key("changeText"), text(waving))), rig.injected)
        assertEquals(waving, rig.screens.textOf(BOX))
        // And the field shows it with the caret at its end, on the thread of the core
        assertNull(java.prop(BOX, "forceValue"))
        rig.advance()
        val forced = java.prop(BOX, "forceValue") as WireValue.Obj
        assertEquals(WireValue.Str(waving), forced.field(rig.key("text")))
        assertEquals(WireValue.I32(8), forced.field(rig.key("start")))
        assertEquals(WireValue.I32(8), forced.field(rig.key("end")))
        val first = (forced.field(rig.key("seq")) as WireValue.I64).value
        assertTrue(first >= 1L shl 40)

        // A later text counts as later than any that the core sent
        assertTrue(rig.screens.setText(BOX, ""))
        rig.advance()
        val again = java.prop(BOX, "forceValue") as WireValue.Obj
        assertEquals(WireValue.Str(""), again.field(rig.key("text")))
        assertTrue((again.field(rig.key("seq")) as WireValue.I64).value > first)

        // No other field, and no text that is longer than a message can be
        assertFalse(rig.screens.setText(SEARCH, "x"))
        assertFalse(rig.screens.setText(999, "x"))
        assertFalse(rig.screens.setText(BOX, "x".repeat(8001)))
        assertEquals(2, rig.injected.size)
        // The script wrote the text itself, so nothing tells it
        assertEquals(emptyList(), told())
    }

    @Test
    fun `puts a text into the message box with the caret inside it`() {
        rig.chat()
        assertTrue(rig.screens.setText(BOX, "hello you", 5))
        rig.advance()
        val forced = java.prop(BOX, "forceValue") as WireValue.Obj
        assertEquals(WireValue.I32(5), forced.field(rig.key("start")))
        assertEquals(WireValue.I32(5), forced.field(rig.key("end")))

        // A place that the text doesn't have
        assertFalse(rig.screens.setText(BOX, "hello", 6))
        assertFalse(rig.screens.setText(BOX, "hello", -1))
        assertEquals(1, rig.injected.size)
    }

    @Test
    fun `tells where the caret is in the message box, and in no other field`() {
        rig.chat()
        search()
        fun caret(start: Int, end: Int) =
            WireValue.Obj(listOf(rig.key("start") to WireValue.I32(start), rig.key("end") to WireValue.I32(end)))
        rig.event(BOX, "selectionChange", caret(1, 1))
        assertEquals(1, listen("selectionChange" to null))

        assertFalse(rig.event(BOX, "selectionChange", caret(2, 4)))
        rig.event(SEARCH, "selectionChange", caret(3, 3))
        rig.event(BOX, "selectionChange")

        assertEquals(listOf(listOf("selectionChange", BOX, "composer", mapOf("start" to 2, "end" to 4))), told())
    }

    @Test
    fun `puts the caret into the message box, and into no other field`() {
        rig.chat()
        search()
        assertTrue(rig.screens.focus(BOX))
        assertNull(java.focused)
        rig.advance()
        assertEquals(BOX, java.focused)

        assertFalse(rig.screens.focus(SEARCH))
        assertFalse(rig.screens.focus(999))

        // The box went before its turn came
        assertTrue(rig.screens.focus(BOX))
        rig.core {
            edit(BAR, PLUS, GIFT, SEND)
            delete(BOX)
        }
        val applied = java.applied
        rig.advance()
        assertEquals(applied, java.applied)
    }

    @Test
    fun `a text for a message box that went is dropped`() {
        rig.chat()
        assertTrue(rig.screens.setText(BOX, "late"))
        rig.core {
            edit(BAR, PLUS, GIFT, SEND)
            delete(BOX)
        }

        val applied = java.applied
        rig.advance()
        assertEquals(applied, java.applied)
    }

    @Test
    fun `a text that Phoenix doesn't take changes nothing`() {
        rig.chat()
        listen("changeText" to null)
        rig.injects = false

        assertFalse(rig.screens.setText(BOX, "lost"))
        rig.advance()
        assertNull(java.prop(BOX, "forceValue"))
        assertNull(rig.screens.textOf(BOX))
    }

    // endregion

    // region Events that a script hands to the core

    @Test
    fun `hands the core a press on a view, by the name that the script knows it by`() {
        rig.chat()
        rig.core {
            create(40, "sheet")
            create(41)
            edit(ROOT, MESSAGES, BAR, 40, 41)
        }
        val nothing = WireValue.Obj(emptyList())

        assertTrue(rig.screens.send(GIFT, "composer.gift", "press"))
        assertTrue(rig.screens.send(SEND, "composer.send", "longPress"))
        // A window can be closed without a name
        assertTrue(rig.screens.send(40, null, "dismiss"))
        assertEquals(
            listOf(
                ViewEvent(GIFT, rig.key("press"), nothing),
                ViewEvent(SEND, rig.key("longPress"), nothing),
                ViewEvent(40, rig.key("dismiss"), nothing),
            ),
            rig.injected,
        )

        // Another name than the view has, no name, a view that is no window, one that isn't there
        assertFalse(rig.screens.send(GIFT, "composer.send", "press"))
        assertFalse(rig.screens.send(GIFT, null, "press"))
        assertFalse(rig.screens.send(BAR, null, "press"))
        assertFalse(rig.screens.send(40, null, "press"))
        assertFalse(rig.screens.send(41, null, "dismiss"))
        assertFalse(rig.screens.send(999, "composer.gift", "press"))
        // And events that a script may not make
        assertFalse(rig.screens.send(BOX, "composer", "changeText"))
        assertFalse(rig.screens.send(BOX, "composer", "submit"))
        assertFalse(rig.screens.send(MESSAGES, null, "rowLongPress"))
        assertEquals(3, rig.injected.size)

        // The view got another name since the script looked
        rig.core { rename(GIFT, "composer.nitro") }
        assertFalse(rig.screens.send(GIFT, "composer.gift", "press"))

        rig.injects = false
        assertFalse(rig.screens.send(SEND, "composer.send", "press"))
        assertEquals(3, rig.injected.size)
    }

    @Test
    fun `hands the core no event on a view of Duskcord's own`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "end"))

        assertFalse(rig.screens.send(rig.own("mine"), null, "press"))
        assertFalse(rig.screens.send(rig.own("mine"), null, "dismiss"))
        assertFalse(rig.screens.setText(rig.own("mine"), "x"))
        assertTrue(rig.injected.isEmpty())
    }

    // endregion

    // region Questions

    @Test
    fun `tells which named views are on screen, and which come and go`() {
        rig.chat()
        rig.heard.clear()
        assertEquals(
            listOf(listOf(PLUS, "composer.plus"), listOf(GIFT, "composer.gift"), listOf(SEND, "composer.send")),
            // With what is no pattern
            rig.screens.watch(listOf("composer.*", "chat.call", 7, "*")),
        )

        rig.core {
            named(30, "chat.call")
            named(31, "chat.video")
            rename(GIFT, "composer.nitro")
            rename(PLUS, null)
            edit(BAR, PLUS, BOX, GIFT, 30, 31)
            delete(SEND)
        }
        assertEquals(
            listOf(
                listOf("+", 30, "chat.call"),
                listOf("-", GIFT, "composer.gift"),
                listOf("+", GIFT, "composer.nitro"),
                listOf("-", PLUS, "composer.plus"),
                listOf("-", SEND, "composer.send"),
            ),
            rig.heard.toList(),
        )

        // Other names take the place of the ones before
        assertEquals(listOf(listOf(31, "chat.video")), rig.screens.watch(listOf("chat.video")))
        rig.heard.clear()
        rig.core {
            rename(GIFT, "composer.gift")
            rename(31, null)
        }
        assertEquals(listOf(listOf("-", 31, "chat.video")), rig.heard.toList())

        assertEquals(emptyList(), rig.screens.watch(emptyList<String>()))
        rig.core { named(32, "chat.video") }
        assertEquals(1, rig.heard.size)
    }

    @Test
    fun `describes the views of a screen without what they show`() {
        rig.chat()
        rig.core {
            update(GIFT, "hidden" to WireValue.Bool(true))
            update(BOX, "value" to WireValue.Str("a secret"))
        }

        assertEquals(
            listOf(
                mapOf("i" to BAR, "k" to "view", "p" to ROOT, "c" to listOf(PLUS, BOX, GIFT, SEND)),
                mapOf("i" to PLUS, "k" to "view", "p" to BAR, "n" to "composer.plus"),
                mapOf("i" to BOX, "k" to "input", "p" to BAR, "n" to "composer"),
                mapOf("i" to GIFT, "k" to "view", "p" to BAR, "n" to "composer.gift", "h" to true),
                mapOf("i" to SEND, "k" to "view", "p" to BAR, "n" to "composer.send"),
            ),
            rig.screens.describe(BAR, 1),
        )
        assertEquals(listOf(mapOf("i" to ROOT, "k" to "view", "c" to listOf(MESSAGES, BAR))), rig.screens.describe(ROOT, 0))
        assertEquals(listOf(mapOf("i" to MESSAGES, "k" to "list", "p" to ROOT, "w" to true)), rig.screens.describe(MESSAGES, 3))
        assertEquals(7, rig.screens.describe(ROOT, 12).size)
        assertEquals(emptyList(), rig.screens.describe(999, 1))

        assertEquals(listOf(GIFT, BAR, ROOT), rig.screens.path(GIFT, 9).map { it["i"] })
        assertEquals(listOf(GIFT, BAR), rig.screens.path(GIFT, 1).map { it["i"] })
        assertEquals(listOf(GIFT), rig.screens.path(GIFT, 0).map { it["i"] })
        assertEquals(emptyList(), rig.screens.path(999, 3))
    }

    @Test
    fun `describes no view that the core took away`() {
        rig.chat()
        // Phoenix keeps the view in the list of the bar until the core sends that list
        rig.core { delete(GIFT) }

        val bar = rig.screens.describe(BAR, 1)
        assertEquals(listOf(PLUS, BOX, SEND), bar[0]["c"])
        assertEquals(listOf(BAR, PLUS, BOX, SEND), bar.map { it["i"] })
    }

    @Test
    fun `writes the views around a place to the log, with kinds and names only`() {
        rig.chat()
        rig.core {
            named(30, "message.content:1234567890123456789", "text", "text" to WireValue.Str("a secret text"))
            named(31, "Someone's name")
            edit(BAR, PLUS, BOX, GIFT, SEND, 30, 31)
        }

        // Only small letters, digits, dots and dashes of what a script calls the place
        assertTrue(rig.screens.note(BOX, "chat-input; Rm"))
        assertEquals(
            "Phoenix's views around a place for plugins (chat-inputm). Above: view (6) < view (2). Here: input composer",
            rig.infos.last(),
        )

        assertTrue(rig.screens.note(BAR, "bar"))
        assertEquals(
            "Phoenix's views around a place for plugins (bar). Above: view (2). Here: view [view composer.plus, input composer, " +
                "view composer.gift, view composer.send, text message.content:#, view (named)]",
            rig.infos.last(),
        )
        assertFalse(rig.infos.any { "secret" in it || "Someone" in it || "1234567890123456789" in it })

        // A view that isn't there, and no more than a few notes in one run
        assertFalse(rig.screens.note(999, "gone"))
        repeat(22) { assertTrue(rig.screens.note(ROOT, "more")) }
        assertFalse(rig.screens.note(ROOT, "more"))
    }

    @Test
    fun `a note goes six levels down and names sixty views at most`() {
        rig.core {
            create(ROOT)
            // A chain of nine views below the root, then a view with many children
            for (id in 101..109) create(id)
            for (id in 101..108) children(id, id + 1)
            for (id in 200..280) create(id)
            create(199)
            children(199, *(200..280).toList().toIntArray())
            children(ROOT, 101, 199)
            root(ROOT)
        }

        assertTrue(rig.screens.note(101, "deep"))
        assertEquals("view [".repeat(6) + "view (1)" + "]".repeat(6), rig.infos.last().substringAfter("Here: "))

        assertTrue(rig.screens.note(199, "wide"))
        assertEquals("view [" + "view, ".repeat(59) + "22 more]", rig.infos.last().substringAfter("Here: "))
    }

    @Test
    fun `says whether scripts can change the screens, and which time of the core's views it is`() {
        assertEquals(mapOf("on" to true, "epoch" to 1, "root" to null, "views" to 0), rig.screens.status())
        rig.chat()
        assertEquals(mapOf("on" to true, "epoch" to 1, "root" to ROOT, "views" to 7), rig.screens.status())

        rig.core {
            root(0)
            create(5)
            root(5)
        }
        assertEquals(mapOf("on" to true, "epoch" to 2, "root" to 5, "views" to 1), rig.screens.status())
    }

    @Test
    fun `answers nothing after a failure`() {
        rig.chat()
        rig.screens.failed(IllegalStateException())
        rig.advance()

        assertEquals(mapOf("on" to false, "epoch" to 1, "root" to null, "views" to 0), rig.screens.status())
        assertEquals(emptyList(), rig.screens.watch(listOf("composer.*")))
        assertEquals(0, listen("press" to listOf("composer.gift")))
        assertEquals(0, rig.screens.hide(listOf(mapOf("n" to "composer.gift"))))
        assertFalse(rig.screens.decide(GIFT, show = true))
        assertEquals(emptyList(), rig.screens.describe(ROOT, 3))
        assertEquals(emptyList(), rig.screens.path(GIFT, 3))
        assertFalse(rig.screens.send(GIFT, "composer.gift", "press"))
        assertFalse(rig.screens.setText(BOX, "x"))
        assertNull(rig.screens.textOf(BOX))
        assertFalse(rig.screens.note(BAR, "bar"))

        // And no event is told or taken
        assertFalse(rig.event(GIFT, "press"))
        assertEquals(emptyList(), told())
        assertTrue(rig.injected.isEmpty())
    }

    // endregion

    private companion object {
        const val SEARCH = 30
    }
}
