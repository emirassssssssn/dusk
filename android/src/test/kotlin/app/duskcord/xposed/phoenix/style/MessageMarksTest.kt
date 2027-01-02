package app.duskcord.xposed.phoenix.style

import app.duskcord.xposed.phoenix.ui.Prop
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** What plugins put on the rows of messages: a color behind a message and a line at its edge. */
class MessageMarksTest {
    private val table = PropTable(
        listOf("text", "accessibilityId", "background", "padding", "color", "opacity", "borderColor", "borderSides", "borderWidth"),
    )
    private var set = StyleSet.NONE
    private var marks: Map<Long, MessageMark> = emptyMap()
    private val styler = PhoenixStyler(table, null, { marks }) { set }

    private fun named(id: Int, name: String, vararg more: Pair<String, WireValue>) =
        UiOp.Create(id, "view", (listOf("accessibilityId" to WireValue.Str(name)) + more).map { (key, value) -> Prop(table.key(key), value) })

    private fun update(id: Int, vararg props: Pair<String, WireValue>) =
        UiOp.Update(id, props.map { (key, value) -> Prop(table.key(key), value) })

    /** The row [row] with the message [message], as Phoenix's core draws it. */
    private fun row(row: Int, message: Long, vararg props: Pair<String, WireValue>) = listOf(
        named(row, "message-row", *props),
        named(row + 1, "message.content:$message"),
        UiOp.Children(row, intArrayOf(row + 1)),
    )

    /** What the styles add to a batch, by the id of the view and the name of the prop. */
    private fun restyle(ops: List<UiOp>): Map<Int, Map<String, WireValue>> {
        val bytes = UiOps.encode(ops)
        return updates(styler.restyle(bytes, bytes.size), bytes)
    }

    private fun refresh() = updates(styler.refresh()?.let { it.copyOfRange(1, it.size) }, byteArrayOf(1))

    private fun updates(added: ByteArray?, batch: ByteArray): Map<Int, Map<String, WireValue>> {
        if (added == null) return emptyMap()
        return UiOps.decode(batch + added).drop(UiOps.decode(batch).size).associate { item ->
            val op = item.op as UiOp.Update
            op.id to op.props.associate { table.name(it.key)!! to it.value }
        }
    }

    private val red = WireValue.I32(0x1FF23F43)
    private val line = WireValue.color(0xFFF23F43)
    private val atLeft = WireValue.Arr(listOf(0, 0, 0, MessageMark.EDGE_WIDTH).map { WireValue.F64(it.toDouble()) })

    @Test
    fun `a mark colors the row of its message and draws the line at its edge`() {
        marks = mapOf(901L to MessageMark(0x1FF23F43, 0xFFF23F43))

        assertEquals(
            mapOf(10 to mapOf("background" to red, "borderColor" to line, "borderSides" to atLeft)),
            restyle(row(10, 901) + row(20, 902)),
        )
    }

    @Test
    fun `a mark with one of the two sets only that`() {
        marks = mapOf(901L to MessageMark(0x1FF23F43, null), 902L to MessageMark(null, 0xFFF23F43))

        assertEquals(
            mapOf(10 to mapOf("background" to red), 20 to mapOf("borderColor" to line, "borderSides" to atLeft)),
            restyle(row(10, 901) + row(20, 902)),
        )
    }

    @Test
    fun `new marks reach the rows on screen, and a row gets back what the core gave it`() {
        val gray = WireValue.color(0xFF242429)
        assertEquals(emptyMap(), restyle(row(10, 901, "background" to gray) + row(20, 902)))

        marks = mapOf(901L to MessageMark(0x1FF23F43, 0xFFF23F43))
        assertEquals(setOf(10), refresh().keys)
        assertNull(styler.refresh(), "The same marks change nothing more")

        marks = emptyMap()
        assertEquals(
            mapOf(10 to mapOf("background" to gray, "borderColor" to WireValue.Null, "borderSides" to WireValue.Null)),
            refresh(),
        )
        assertEquals(0, styler.styledViews)
    }

    @Test
    fun `a row that shows another message has the mark of that one`() {
        marks = mapOf(901L to MessageMark(0x1FF23F43, null))
        restyle(row(10, 901))

        // Phoenix shows another message in the same row
        assertEquals(
            mapOf(10 to mapOf("background" to WireValue.Null)),
            restyle(listOf(update(11, "accessibilityId" to WireValue.Str("message.content:902")))),
        )
        assertEquals(
            mapOf(10 to mapOf("background" to red)),
            restyle(listOf(UiOp.Delete(intArrayOf(11)), named(12, "message.content:901"), UiOp.Children(10, intArrayOf(12)))),
        )
    }

    @Test
    fun `a mark goes on top of a rule for the row`() {
        set = StyleRules.read(mapOf("rules" to listOf(rule(mapOf("background" to 0xFF0000FF, "opacity" to 0.5)))))
        marks = mapOf(901L to MessageMark(0x1FF23F43, null))
        val both = restyle(row(10, 901) + row(20, 902))

        assertEquals(mapOf("background" to red, "opacity" to WireValue.F64(0.5)), both[10])
        assertEquals(mapOf("background" to WireValue.color(0xFF0000FF), "opacity" to WireValue.F64(0.5)), both[20])

        marks = emptyMap()
        assertEquals(mapOf(10 to mapOf("background" to WireValue.color(0xFF0000FF))), refresh(), "The rule shows again")
    }

    @Test
    fun `a row with borders of its own gets them back`() {
        val sides = WireValue.Arr(listOf(1, 0, 0, 0).map { WireValue.I32(it) })
        val gray = WireValue.color(0xFF333338)
        marks = mapOf(901L to MessageMark(null, 0xFFF23F43))
        restyle(row(10, 901, "borderSides" to sides, "borderColor" to gray))

        marks = emptyMap()
        assertEquals(mapOf(10 to mapOf("borderSides" to sides, "borderColor" to gray)), refresh())
    }

    /** A rule for every row, with these props of a box. */
    private fun rule(box: Map<String, Any?>) = mapOf(
        "compounds" to listOf(
            mapOf(
                "kinds" to null,
                "names" to listOf(mapOf("operator" to "=", "value" to "message-row", "ignoreCase" to false)),
                "not" to emptyList<Any?>(),
                "child" to false,
            ),
        ),
        "box" to box,
        "text" to emptyMap<String, Any?>(),
        "image" to emptyMap<String, Any?>(),
    )

    private fun widths(vararg sides: Any) = WireValue.Arr(sides.map { if (it is Int) WireValue.I32(it) else WireValue.F64(it as Double) })

    @Test
    fun `a rule for one side of the border leaves the others as they are`() {
        set = StyleRules.read(mapOf("rules" to listOf(rule(mapOf("borderSides" to listOf(null, null, null, 2))))))
        val rows = restyle(
            row(10, 901) +
                row(20, 902, "borderWidth" to WireValue.I32(1)) +
                row(30, 903, "borderSides" to widths(3, 0, 0, 4)),
        )

        assertEquals(mapOf("borderSides" to widths(0, 0, 0, 2.0)), rows[10])
        assertEquals(mapOf("borderSides" to widths(1, 1, 1, 2.0)), rows[20])
        assertEquals(mapOf("borderSides" to widths(3, 0, 0, 2.0)), rows[30])
    }

    @Test
    fun `a rule for the whole border takes the place of its sides`() {
        set = StyleRules.read(
            mapOf("rules" to listOf(rule(mapOf("borderSides" to listOf(null, null, null, 2))), rule(mapOf("borderWidth" to 1)))),
        )
        val rows = restyle(row(10, 901) + row(20, 902, "borderSides" to widths(3, 0, 0, 4)))
        val whole = mapOf("borderWidth" to WireValue.F64(1.0), "borderSides" to WireValue.Null)
        assertEquals(mapOf(10 to whole, 20 to whole), rows)

        set = StyleSet.NONE
        assertEquals(
            mapOf(
                10 to mapOf("borderWidth" to WireValue.Null, "borderSides" to WireValue.Null),
                20 to mapOf("borderWidth" to WireValue.Null, "borderSides" to widths(3, 0, 0, 4)),
            ),
            refresh(),
        )
    }

    @Test
    fun `reads only marks that are built as the scripts build them`() {
        assertEquals(emptyMap(), MessageMark.read(null))
        assertEquals(emptyMap(), MessageMark.read("901"))
        assertEquals(
            mapOf(901L to MessageMark(0x1FF23F43, null), 902L to MessageMark(null, 0xFFF23F43)),
            MessageMark.read(
                listOf(
                    listOf("901", 0x1FF23F43, null),
                    listOf("902", null, 0xFFF23F43),
                    // Without a color, without an id, with something that is no color, and with no list at all
                    listOf("903", null, null),
                    listOf("a text", 1, 1),
                    listOf("904", -1, "red"),
                    listOf("905", 0x1_0000_0000, null),
                    "906",
                    null,
                ),
            ),
        )
        assertEquals(MessageMark.MAX, MessageMark.read(List(MessageMark.MAX + 5) { listOf("${it + 1}", 1, null) }).size)
    }
}
