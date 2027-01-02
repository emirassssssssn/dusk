package app.duskcord.xposed.phoenix

import app.duskcord.xposed.phoenix.ui.Prop
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ScreenSurveyTest {
    private val table = PropTable(listOf("text", "accessibilityId", "accessibilityLabel", "padding", "placeholder"))
    private val notes = mutableListOf<String>()
    private val survey = ScreenSurvey(table.key("accessibilityId"), notes::add)

    private fun create(id: Int, kind: String, vararg props: Pair<String, WireValue>) =
        UiOp.Create(id, kind, props.map { (name, value) -> Prop(table.key(name), value) })

    private fun named(id: Int, name: String) = create(id, "view", "accessibilityId" to WireValue.Str(name))

    private fun batch(vararg ops: UiOp) = UiOps.encode(ops.toList())

    private fun look(vararg ops: UiOp) = batch(*ops).let { survey.look(it, it.size) }

    private fun names(bytes: ByteArray, length: Int = bytes.size): Pair<List<String>, Int> {
        val found = ArrayList<String>()
        val refused = ScreenSurvey.names(bytes, length, table.key("accessibilityId"), found::add)
        return found to refused
    }

    @Test
    fun `takes the names of views and nothing that the user wrote or sees`() {
        val bytes = batch(
            named(1, "chat-input"),
            // What the user typed, what a screen reader says and what shows are no names, even when they look like one
            create(2, "input", "text" to WireValue.Str("my-secret"), "placeholder" to WireValue.Str("message-box")),
            create(3, "text", "text" to WireValue.Str("hello.there"), "accessibilityLabel" to WireValue.Str("send-label")),
            // A key of a dictionary is no text value
            create(4, "view", "padding" to WireValue.Dict(listOf("left-key" to WireValue.Null))),
            named(5, "settings.row.logout"),
        )

        assertEquals(listOf("chat-input", "settings.row.logout") to 0, names(bytes))
    }

    @Test
    fun `takes the names that carry an id behind a colon, without the id`() {
        val bytes = batch(
            named(1, "message.content:1234567890123456789"),
            named(2, "alert-action:0"),
            named(3, "dm.row:987654321098765432"),
            // Only digits and a colon name nothing
            named(4, ":1234"),
        )

        assertEquals(listOf("message.content:#", "alert-action:0", "dm.row:#") to 1, names(bytes))
    }

    @Test
    fun `a name goes to the log by the same rule as the list of names`() {
        assertEquals("composer.gift", ScreenSurvey.printable("composer.gift"))
        assertEquals("message.content:#", ScreenSurvey.printable("message.content:1234567890123456789"))
        assertEquals("tab_2", ScreenSurvey.printable("tab_2"))
        assertEquals("row-123", ScreenSurvey.printable("row-123"))

        // What could be a text of the user, or the name of a person
        for (name in listOf("Look Here", "Ağ", "someone's name", "12345", ":1", "", "x".repeat(81), "UPPER")) {
            assertEquals(null, ScreenSurvey.printable(name), "for $name")
        }
    }

    @Test
    fun `hides long numbers and refuses names with other letters`() {
        val bytes = batch(
            named(1, "channel-row-123456789012345678"),
            named(2, "tab_2"),
            named(3, "Look Here"),
            named(4, "Ağ"),
            named(5, "12345"),
            named(6, "x".repeat(81)),
        )

        // The name of 81 letters is too long to be one. It counts as no name at all.
        assertEquals(listOf("channel-row-#", "tab_2") to 3, names(bytes))
    }

    @Test
    fun `reads only the bytes of the batch`() {
        val bytes = batch(named(1, "first-name"), named(2, "second-name"))

        assertEquals(listOf("first-name", "second-name"), names(bytes).first)
        assertEquals(listOf("first-name"), names(bytes, bytes.size - 4).first)
        assertEquals(emptyList(), names(bytes, 6).first)
        assertEquals(emptyList(), names(ByteArray(0), 0).first)
        // A length past the bytes is cut to them
        assertEquals(listOf("first-name", "second-name"), names(bytes, bytes.size + 100).first)
    }

    @Test
    fun `notes each name once`() {
        look(named(1, "chat-input"), named(2, "send-button"))
        look(named(3, "send-button"), named(4, "tab-bar"))
        look(named(5, "chat-input"))

        assertEquals(2, notes.size)
        assertTrue(notes[0].endsWith(": chat-input send-button"), notes[0])
        assertTrue(notes[1].endsWith(": tab-bar"), notes[1])
        assertTrue(notes.all { it.startsWith("Phoenix names views in a batch of ") })
    }

    @Test
    fun `splits many names over lines and ends when it is full`() {
        val many = (0 until ScreenSurvey.MAX_NAMES + 50).map { named(it, "name-${('a' + it % 26)}${('a' + it / 26 % 26)}${('a' + it / 676)}") }
        look(*many.toTypedArray())

        assertFalse(survey.open)
        assertEquals(ScreenSurvey.MAX_NAMES / ScreenSurvey.NAMES_PER_LINE + 1, notes.size)
        assertTrue(notes.last().startsWith("The list of Phoenix's view names is full"), notes.last())
        assertEquals(ScreenSurvey.NAMES_PER_LINE, notes[0].substringAfter(": ").split(" ").size)

        // A full list reads nothing more
        look(named(1, "one-more"))
        assertEquals(ScreenSurvey.MAX_NAMES / ScreenSurvey.NAMES_PER_LINE + 1, notes.size)
    }
}
