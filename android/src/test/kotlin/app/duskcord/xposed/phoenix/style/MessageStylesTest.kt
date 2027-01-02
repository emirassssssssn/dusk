package app.duskcord.xposed.phoenix.style

import app.duskcord.xposed.phoenix.discord.MessageFact
import app.duskcord.xposed.phoenix.discord.MessageFacts
import app.duskcord.xposed.phoenix.ui.Prop
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Message rules on the rows of Phoenix's chat. The rules are in the form that the bundle hands over for
 * `message:self` and the like, and the views are built as Phoenix builds a message: a row named `message-row`, with
 * the parts of the message a few views down, each named after the message.
 */
class MessageStylesTest {
    private val table = PropTable(listOf("text", "accessibilityId", "background", "color", "first", "uri", "hidden"))
    private val facts = MessageFacts()
    private var set = StyleSet.NONE
    private val styler = PhoenixStyler(table, facts) { set }
    private val waits get() = styler.waitingViews > 0

    private fun props(vararg props: Pair<String, WireValue>) = props.map { (name, value) -> Prop(table.key(name), value) }

    private fun create(id: Int, kind: String = "view", vararg props: Pair<String, WireValue>) = UiOp.Create(id, kind, props(*props))

    private fun named(id: Int, name: String, kind: String = "view") = create(id, kind, "accessibilityId" to WireValue.Str(name))

    private fun rename(id: Int, name: String?) =
        UiOp.Update(id, props("accessibilityId" to (name?.let { WireValue.Str(it) } ?: WireValue.Null)))

    private fun children(id: Int, vararg ids: Int) = UiOp.Children(id, ids)

    // region The rules as the bundle hands them over

    private fun test(vararg flags: String, attributes: List<Map<String, Any?>> = emptyList(), not: List<Map<String, Any?>> = emptyList()) =
        mapOf("flags" to flags.toList(), "attributes" to attributes, "not" to not)

    private fun attribute(key: String, operator: String? = "=", value: String = "", me: Boolean = false) =
        mapOf("key" to key, "operator" to operator, "value" to value, "me" to me, "ignoreCase" to false)

    private fun compound(name: String? = null, operator: String = "=", kinds: List<String>? = null, message: Map<String, Any?>? = null) = mapOf(
        "kinds" to kinds,
        "names" to listOfNotNull(name?.let { mapOf("operator" to operator, "value" to it, "ignoreCase" to false) }),
        "not" to emptyList<Any?>(),
        "child" to false,
        "message" to message,
    )

    private fun rule(vararg compounds: Map<String, Any?>, box: Map<String, Any?> = emptyMap(), text: Map<String, Any?> = emptyMap()) =
        mapOf("compounds" to compounds.toList(), "box" to box, "text" to text, "image" to emptyMap<String, Any?>())

    /** The background of the rows whose message passes [message]. */
    private fun rows(message: Map<String, Any?>?, color: Int = RED) = rule(compound("message-row", message = message), box = mapOf("background" to color))

    /** The color of the text of the messages that pass [message]. */
    private fun texts(message: Map<String, Any?>?, color: Int = GREEN) = rule(
        compound("message.content:", "^=", message = message),
        compound(kinds = listOf("text", "markup")),
        text = mapOf("color" to color),
    )

    private fun part(part: String, message: Map<String, Any?>?, color: Int = BLUE) =
        rule(compound("message.$part:", "^=", message = message), text = mapOf("color" to color))

    private fun show(vararg rules: Map<String, Any?>) {
        set = StyleRules.read(mapOf("rules" to rules.toList()))
        assertEquals(rules.size, set.rules.size, "Every rule of the test is read")
    }

    // endregion

    // region A chat as Phoenix builds it

    private fun picture(user: Long) = "uri" to WireValue.Str("https://cdn.discordapp.com/avatars/$user/a1b2c3.webp?size=80")

    /**
     * A row with a header: row > line > [avatar > picture, column > [header > [author, time], content > text]]. With
     * [user], the picture is the one of that user.
     */
    private fun headed(row: Int, message: Long, user: Long = 0): List<UiOp> = listOf(
        named(row, "message-row"),
        create(row + 1),
        named(row + 2, "message.avatar:$message"),
        if (user == 0L) create(row + 3, "image") else create(row + 3, "image", picture(user)),
        create(row + 4),
        create(row + 5),
        named(row + 6, "message.author:$message", "text"),
        named(row + 7, "message.timestamp:$message", "text"),
        named(row + 8, "message.content:$message"),
        create(row + 9, "markup"),
        children(row + 8, row + 9),
        children(row + 5, row + 6, row + 7),
        children(row + 4, row + 5, row + 8),
        children(row + 2, row + 3),
        children(row + 1, row + 2, row + 4),
        children(row, row + 1),
    )

    /** A row under the header of the row before: row > line > [gutter, column > content > text]. */
    private fun plain(row: Int, message: Long): List<UiOp> = listOf(
        named(row, "message-row"),
        create(row + 1),
        create(row + 2),
        create(row + 4),
        named(row + 8, "message.content:$message"),
        create(row + 9, "markup"),
        children(row + 8, row + 9),
        children(row + 4, row + 8),
        children(row + 1, row + 2, row + 4),
        children(row, row + 1),
    )

    private fun chat(vararg rows: Int): List<UiOp> = listOf(
        create(1),
        create(2, "list", "first" to WireValue.I32(0)),
        children(2, *rows),
        children(1, 2),
    )

    private fun message(id: Long, author: Long, channel: Long = CHANNEL, bot: Boolean = false, everyone: Boolean = false, vararg mentions: Long) =
        facts.put(id, MessageFact(author, channel, bot, everyone, mentions))

    // endregion

    /** The props that the styles put behind a batch, by the id of the view and the name of the prop. */
    private fun restyle(vararg ops: List<UiOp>): Map<Int, Map<String, WireValue>> {
        val bytes = UiOps.encode(ops.flatMap { it })
        return updates(styler.restyle(bytes, bytes.size), bytes)
    }

    private fun refresh(): Map<Int, Map<String, WireValue>> = updates(styler.refresh()?.let { it.copyOfRange(1, it.size) }, byteArrayOf(1))

    private fun updates(added: ByteArray?, batch: ByteArray): Map<Int, Map<String, WireValue>> {
        if (added == null) return emptyMap()
        val all = UiOps.decode(batch + added)
        val before = UiOps.decode(batch).size
        val out = LinkedHashMap<Int, Map<String, WireValue>>()
        for (op in all.drop(before).map { it.op }) {
            op as UiOp.Update
            assertNull(out[op.id], "One op per view")
            out[op.id] = op.props.associate { table.name(it.key)!! to it.value }
        }
        return out
    }

    private fun color(value: Int) = mapOf("background" to WireValue.I32(value))
    private fun text(value: Int) = mapOf("color" to WireValue.I32(value))
    private val none = mapOf<String, WireValue>("background" to WireValue.Null)

    @Test
    fun `the rows of the user's own messages get the style, and the other rows don't`() {
        facts.signedIn(ME)
        message(100, ME)
        message(101, OTHER)
        show(rows(test("self")))

        val added = restyle(headed(10, 100), headed(30, 101), chat(10, 30))

        assertEquals(mapOf(10 to color(RED)), added)
    }

    @Test
    fun `a row under the header of another message is found by its text`() {
        facts.signedIn(ME)
        message(100, OTHER)
        message(101, ME)
        show(rows(test("self")))

        val added = restyle(headed(10, 100), plain(30, 101), chat(10, 30))

        assertEquals(mapOf(30 to color(RED)), added)
    }

    @Test
    fun `the text, the author and the time of a message get their colors`() {
        facts.signedIn(ME)
        message(100, ME)
        message(101, OTHER)
        show(texts(test("self")), part("author", test("self")), part("timestamp", test("self"), 0x123456))

        val added = restyle(headed(10, 100), headed(30, 101), chat(10, 30))

        assertEquals(mapOf(16 to text(BLUE), 17 to text(0x123456), 19 to text(GREEN)), added)
    }

    @Test
    fun `bots, mentions and what a message is not`() {
        facts.signedIn(ME)
        message(100, OTHER, bot = true)
        message(101, OTHER, CHANNEL, false, false, ME)
        message(102, OTHER, everyone = true)
        message(103, ME)
        show(
            rows(test("bot"), 1),
            rows(test("mentioned"), 2),
            rows(test(not = listOf(test("self"), test("bot"))), 3),
        )

        val added = restyle(headed(10, 100), headed(30, 101), headed(50, 102), headed(70, 103), chat(10, 30, 50, 70))

        // The later rule wins where two hold
        assertEquals(mapOf(10 to color(1), 30 to color(3), 50 to color(3)), added)
    }

    @Test
    fun `a rule can ask for the author, the channel and the server of a message`() {
        facts.signedIn(ME)
        facts.place(CHANNEL, 400)
        facts.place(66, 0)
        message(100, ME)
        message(101, OTHER)
        message(102, OTHER, channel = 66)
        show(
            rows(test(attributes = listOf(attribute("author", value = OTHER.toString()))), 1),
            rows(test(attributes = listOf(attribute("author", me = true))), 2),
            rows(test(attributes = listOf(attribute("channel", "^=", "6"))), 3),
            texts(test(attributes = listOf(attribute("guild", value = "400"))), 4),
            part("author", test(attributes = listOf(attribute("guild", operator = null))), 5),
        )

        val added = restyle(headed(10, 100), headed(30, 101), headed(50, 102), chat(10, 30, 50))

        assertEquals(color(2), added[10])
        assertEquals(color(1), added[30])
        assertEquals(color(3), added[50], "The later rule wins over the one for the author")
        assertEquals(text(4), added[19])
        assertEquals(text(4), added[39])
        assertNull(added[59], "A private chat is in no server")
        assertEquals(text(5), added[16])
        assertNull(added[56])
    }

    @Test
    fun `a row whose message nothing told yet waits, and gets its style when something tells it`() {
        facts.signedIn(ME)
        show(rows(test("self")), texts(test("self")))

        // Phoenix shows the message from its cache
        assertEquals(emptyMap(), restyle(headed(10, 100), chat(10)))
        assertTrue(waits)

        // Then the reply of Discord comes by
        message(100, ME)

        assertEquals(mapOf(10 to color(RED), 19 to text(GREEN)), refresh())
        assertFalse(waits)
        assertEquals(emptyMap(), refresh(), "Nothing more to do")
    }

    @Test
    fun `a row that waited gets its style with the next batch too`() {
        facts.signedIn(ME)
        show(rows(test("self")))
        restyle(headed(10, 100), chat(10))

        message(100, ME)

        assertEquals(mapOf(10 to color(RED)), restyle(listOf(create(90))))
    }

    @Test
    fun `the pictures on screen tell who wrote the messages that Phoenix has in its cache`() {
        facts.signedIn(USER)
        show(rows(test("self")), texts(test("self")))

        val added = restyle(headed(10, 100, USER), plain(30, 101), headed(50, 102, STRANGER), plain(70, 103), chat(10, 30, 50, 70))

        assertEquals(mapOf(10 to color(RED), 19 to text(GREEN), 30 to color(RED), 39 to text(GREEN)), added)
        assertFalse(waits)

        // The row with the picture goes off the screen, and its message stays known
        assertEquals(emptyMap(), restyle(listOf(UiOp.Delete(intArrayOf(10, 11, 12, 13, 14, 15, 16, 17, 18, 19))), chat(30, 50, 70)))
        assertEquals(emptyMap(), refresh())
    }

    @Test
    fun `a message waits while the row with its picture is off the screen`() {
        facts.signedIn(USER)
        show(rows(test("self")))
        assertEquals(emptyMap(), restyle(plain(30, 101), plain(50, 102), chat(30, 50)))
        assertTrue(waits)

        // The user scrolls up
        assertEquals(mapOf(10 to color(RED)), restyle(headed(10, 100, USER), chat(10, 30, 50)))
        assertEquals(mapOf(30 to color(RED), 50 to color(RED)), refresh())
        assertFalse(waits)
    }

    @Test
    fun `a rule that asks for more than the author waits for what Discord tells`() {
        facts.signedIn(USER)
        show(rows(test("bot"), 1), rows(test(not = listOf(test("bot"))), 2), rows(test("self"), 3))

        assertEquals(mapOf(10 to color(3)), restyle(headed(10, 100, USER), headed(30, 101, STRANGER), chat(10, 30)))
        assertTrue(waits)

        message(101, STRANGER, bot = true)
        assertEquals(mapOf(30 to color(1)), refresh())
        message(100, USER)
        assertEquals(emptyMap(), refresh(), "The rule for the user's own messages still wins")
        assertFalse(waits)
    }

    @Test
    fun `what Discord told of a message wins over the picture beside it`() {
        facts.signedIn(USER)
        message(100, STRANGER)
        show(rows(test("self")))

        assertEquals(emptyMap(), restyle(headed(10, 100, USER), chat(10)))
        assertEquals(STRANGER, facts.of(100)?.author)
    }

    @Test
    fun `a picture that comes later tells the author then`() {
        facts.signedIn(USER)
        show(rows(test("self")))
        assertEquals(emptyMap(), restyle(headed(10, 100), chat(10)))

        assertEquals(mapOf(10 to color(RED)), restyle(listOf(UiOp.Update(13, props(picture(USER))))))
    }

    @Test
    fun `the address of another kind of view tells nothing`() {
        facts.signedIn(USER)
        show(rows(test("self")))

        restyle(headed(10, 100), chat(10), listOf(UiOp.Update(12, props(picture(USER)))))

        assertTrue(waits)
        assertNull(facts.of(100))
    }

    @Test
    fun `rows wait for the user who is signed in`() {
        message(100, ME)
        show(rows(test("self")), rows(test("bot"), 1))

        assertEquals(emptyMap(), restyle(headed(10, 100), chat(10)))
        assertTrue(waits, "The rule for own messages can't be decided yet")

        facts.signedIn(ME)

        assertEquals(mapOf(10 to color(RED)), refresh())
        assertFalse(waits)
    }

    @Test
    fun `a row that is used again for another message follows that message`() {
        facts.signedIn(ME)
        message(100, ME)
        message(101, OTHER)
        message(102, ME)
        show(rows(test("self")), texts(test("self")))
        assertEquals(mapOf(10 to color(RED), 19 to text(GREEN)), restyle(headed(10, 100), chat(10)))

        // The list shows another message in the same views
        val other = restyle(
            listOf(
                rename(12, "message.avatar:101"),
                rename(16, "message.author:101"),
                rename(17, "message.timestamp:101"),
                rename(18, "message.content:101"),
            ),
        )
        assertEquals(mapOf(10 to none, 19 to mapOf<String, WireValue>("color" to WireValue.Null)), other)

        val own = restyle(listOf(rename(12, "message.avatar:102"), rename(18, "message.content:102")))
        assertEquals(mapOf(10 to color(RED), 19 to text(GREEN)), own)
    }

    @Test
    fun `a row that loses the parts of its message loses the style`() {
        facts.signedIn(ME)
        message(100, ME)
        show(rows(test("self")))
        restyle(plain(10, 100), chat(10))

        // The column with the text goes, as for a message whose text was taken away
        val bytes = UiOps.encode(listOf(UiOp.Delete(intArrayOf(14, 18, 19))))
        val added = updates(styler.restyle(bytes, bytes.size), bytes)

        assertEquals(mapOf(10 to none), added)
    }

    @Test
    fun `a part that comes into a row later tells the row its message`() {
        facts.signedIn(ME)
        message(100, ME)
        show(rows(test("self")))
        assertEquals(emptyMap(), restyle(listOf(named(10, "message-row"), create(11), children(10, 11)), chat(10)))

        val added = restyle(listOf(named(18, "message.content:100"), create(14), children(14, 18), children(11, 14)))

        assertEquals(mapOf(10 to color(RED)), added)
    }

    @Test
    fun `the first part of a row tells its message`() {
        facts.signedIn(ME)
        message(100, ME)
        message(555, OTHER)
        show(rows(test("self")))

        // A reply shows a piece of another message below the header
        val row = headed(10, 100) + listOf(named(25, "message.content:555"), children(14, 15, 18, 25))

        assertEquals(mapOf(10 to color(RED)), restyle(row, chat(10)))
    }

    @Test
    fun `a view that shows no message passes no message rule`() {
        facts.signedIn(ME)
        message(100, ME)
        show(rows(test("self")), texts(test("self")), part("author", test("self")))

        val added = restyle(
            listOf(
                named(10, "message-row"),
                create(11),
                named(12, "message.actions.root"),
                named(13, "message.content:"),
                named(14, "message.content:abc"),
                named(15, "message.content:12345678901234567890"),
                named(16, "message.author:0", "text"),
                create(17, "text"),
                children(13, 17),
                children(10, 11, 12, 13, 14, 15, 16),
            ),
            chat(10),
        )

        assertEquals(emptyMap(), added)
        assertFalse(waits, "Nothing here waits for a message")
    }

    @Test
    fun `a rule without a question about the message holds for every row`() {
        show(rows(null), texts(null))

        val added = restyle(headed(10, 100), plain(30, 101), chat(10, 30))

        assertEquals(mapOf(10 to color(RED), 19 to text(GREEN), 30 to color(RED), 39 to text(GREEN)), added)
        assertFalse(waits)
    }

    @Test
    fun `new rules reach the rows that are on screen`() {
        facts.signedIn(ME)
        message(100, ME)
        restyle(headed(10, 100), chat(10))

        show(rows(test("self")))
        assertEquals(mapOf(10 to color(RED)), refresh())

        show(rows(test("bot")))
        assertEquals(mapOf(10 to none), refresh())
    }

    @Test
    fun `rules that ask about messages hold for nothing without the table of messages`() {
        val blind = PhoenixStyler(table) { set }
        show(rows(test("self")), rows(null, 7))
        val bytes = UiOps.encode(headed(10, 100) + chat(10))

        val added = updates(blind.restyle(bytes, bytes.size), bytes)

        assertEquals(mapOf(10 to color(7)), added)
        assertFalse(blind.waitingViews > 0)
    }

    @Test
    fun `a new core starts with no rows that wait`() {
        facts.signedIn(ME)
        show(rows(test("self")))
        restyle(headed(10, 100), chat(10))
        assertTrue(waits)

        styler.reset()

        assertFalse(waits)
        message(100, ME)
        assertEquals(emptyMap(), refresh())
    }

    @Test
    fun `many rows that wait are looked at again without taking long`() {
        facts.signedIn(ME)
        show(rows(test("self")), texts(test("self")))
        val rows = (0 until 300).map { 1000 + it * 20 }
        val ops = rows.flatMapIndexed { index, row -> headed(row, 5000L + index) } + chat(*rows.toIntArray())
        assertEquals(emptyMap(), restyle(ops))

        val started = System.nanoTime()
        // News of other messages comes all the time
        repeat(200) { round ->
            message(9000L + round, OTHER)
            restyle(listOf(create(90_000 + round)))
        }
        message(5007, ME)
        val added = restyle(listOf(create(99_999)))

        assertEquals(setOf(rows[7], rows[7] + 9), added.keys)
        assertTrue(System.nanoTime() - started < 10_000_000_000L)
    }

    private companion object {
        const val USER = 123456789012345678L
        const val STRANGER = 223456789012345678L
        const val ME = 7L
        const val OTHER = 8L
        const val CHANNEL = 56L
        const val RED = 0xFF0000
        const val GREEN = 0x00FF00
        const val BLUE = 0x0000FF
    }
}
