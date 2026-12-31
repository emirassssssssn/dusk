package app.duskcord.xposed.phoenix.theme

import app.duskcord.xposed.phoenix.js.FakePhoenix
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.WireException
import app.duskcord.xposed.phoenix.wire.WireValue
import app.duskcord.xposed.phoenix.wire.WireWriter
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class BatchScanTest {
    private val table = FakePhoenix.phoenixTable()
    private val props = ColorProps(table)
    private val scan = BatchScan()

    private fun key(name: String) = table.key(name)

    private fun batch(write: WireWriter.() -> Unit): ByteArray = WireWriter().apply {
        u8(UiOps.VERSION)
        write()
    }.toByteArray()

    private fun WireWriter.create(id: Int, vararg props: Pair<String, WireValue>) {
        u8(1)
        i32(id)
        shortText("view")
        props(*props)
    }

    private fun WireWriter.update(id: Int, vararg props: Pair<String, WireValue>) {
        u8(2)
        i32(id)
        props(*props)
    }

    private fun WireWriter.props(vararg props: Pair<String, WireValue>) {
        u16(props.size)
        for ((name, value) in props) {
            u16(key(name))
            value(value)
        }
    }

    private fun obj(vararg fields: Pair<String, WireValue>) = WireValue.Obj(fields.map { (name, value) -> key(name) to value })

    private fun color(argb: Long) = WireValue.color(argb)

    /** The colors that the scan found, with their uses. */
    private fun found() = (0 until scan.sites).map { ColorUse.entries[scan.siteUse[it].toInt()] to scan.siteColor[it] }

    private fun kinds() = (0 until scan.events).map { scan.eventKind[it] to scan.eventNode[it] }

    @Test
    fun `knows the props of Phoenix that hold colors`() {
        assertEquals(34, props.size)
        assertEquals(ColorUse.TEXT, props.rule(key("color"))!!.use)
        assertEquals(ColorUse.ICON, props.rule(key("tint"))!!.use)
        assertEquals(ColorShape.SPANS, props.rule(key("spans"))!!.shape)
        assertEquals(null, props.rule(key("width")))
        assertEquals(null, props.rule(60000))
    }

    @Test
    fun `finds a color of either kind of number`() {
        val bytes = batch {
            create(7, "width" to WireValue.I32(0x1F97979F), "background" to WireValue.I32(0x1F97979F), "color" to color(0xFFEFEFF1))
            update(7, "tint" to WireValue.I32(0xFF121214.toInt()), "borderColor" to WireValue.I64(0x1_0000_0000L))
        }
        scan.scan(bytes, bytes.size, props)

        assertEquals(
            listOf(ColorUse.BACKGROUND to 0x1F97979F, ColorUse.TEXT to 0xFFEFEFF1.toInt(), ColorUse.ICON to 0xFF121214.toInt()),
            found(),
        )
        // Each site is at the tag of its number
        assertEquals(3, bytes[scan.siteAt[0]].toInt())
        assertEquals(4, bytes[scan.siteAt[1]].toInt())
        assertEquals(3, bytes[scan.siteAt[2]].toInt())
        assertEquals(
            listOf(
                BatchScan.CREATED to 7,
                BatchScan.PROP to 7,
                BatchScan.PROP to 7,
                BatchScan.PROP to 7,
                // A number too large for a color is none, so the prop holds no color
                BatchScan.PROP to 7,
            ),
            kinds(),
        )
        assertEquals(0, scan.eventSites[4])
    }

    @Test
    fun `finds the colors inside gradients, shadows, blurs and pieces of text`() {
        val bytes = batch {
            create(
                1,
                "backgroundGradient" to WireValue.Arr(listOf(color(0xFF000001), color(0xFF000002))),
                "textGradient" to obj("angle" to WireValue.F64(90.0), "colors" to WireValue.Arr(listOf(color(0xFF000003)))),
                "shadow" to obj("radius" to WireValue.F64(4.0), "color" to color(0xFF000004)),
                "textShadow" to WireValue.Arr(listOf(obj("color" to color(0xFF000005)), obj("color" to color(0xFF000006)))),
                "blur" to obj("tint" to color(0xFF000007), "fallback" to color(0xFF000008), "radius" to WireValue.I32(0xFF0000)),
                "spans" to WireValue.Arr(
                    listOf(
                        obj("text" to WireValue.Str("Hi "), "color" to color(0xFF000009)),
                        obj("text" to WireValue.Str("there"), "bg" to color(0xFF00000A), "color" to WireValue.Null),
                    ),
                ),
            )
        }
        scan.scan(bytes, bytes.size, props)

        assertEquals(
            listOf(
                ColorUse.BACKGROUND to 0xFF000001.toInt(),
                ColorUse.BACKGROUND to 0xFF000002.toInt(),
                ColorUse.TEXT to 0xFF000003.toInt(),
                ColorUse.OTHER to 0xFF000004.toInt(),
                ColorUse.OTHER to 0xFF000005.toInt(),
                ColorUse.OTHER to 0xFF000006.toInt(),
                ColorUse.BACKGROUND to 0xFF000007.toInt(),
                ColorUse.BACKGROUND to 0xFF000008.toInt(),
                ColorUse.TEXT to 0xFF000009.toInt(),
                ColorUse.BACKGROUND to 0xFF00000A.toInt(),
            ),
            found(),
        )
        // Each prop knows its own colors, and where its value is
        val spans = (0 until scan.events).single { scan.eventKey[it] == key("spans") && scan.eventKind[it] == BatchScan.PROP }
        assertEquals(2, scan.eventSites[spans])
        assertEquals(8, scan.eventSite[spans])
        assertEquals(7, bytes[scan.eventStart[spans]].toInt())
        assertEquals(bytes.size, scan.eventEnd[spans])
    }

    @Test
    fun `passes over everything else of a batch`() {
        val bytes = batch {
            create(7, "text" to WireValue.Str("Hi"), "padding" to WireValue.Rect(1f, 2f, 3f, 4f))
            update(7, "style" to WireValue.Dict(listOf("a" to WireValue.I32(1))), "enabled" to WireValue.Bool(true))
            // Children
            u8(3); i32(1); ints(intArrayOf(7, 8))
            // Delete
            u8(4); ints(intArrayOf(9, 10))
            // Root
            u8(5); i32(1)
            // Focus, with and without a view
            u8(6); u8(1); i32(7)
            u8(6); u8(0)
            // ScrollTo
            u8(7); i32(1); value(WireValue.F64(3.0))
            // RequestFrame
            u8(8)
            // Motion
            u8(9); ints(intArrayOf(5, 6, 7))
            // ChildEdits
            u8(10); i32(1); i32(1); i32(1); i32(0); ints(intArrayOf(10))
            // 11 to 13
            u8(11); i32(4)
            u8(12); i32(4); ints(intArrayOf(1, 2))
            u8(13); i32(4); i32(1); bytes(ByteArray(9)); shortText("back")
            update(11, "color" to color(0xFF112233))
        }
        scan.scan(bytes, bytes.size, props)

        assertEquals(listOf(ColorUse.TEXT to 0xFF112233.toInt()), found())
        assertEquals(
            listOf(BatchScan.CREATED to 7, BatchScan.DELETED to 9, BatchScan.DELETED to 10, BatchScan.PROP to 11),
            kinds().filterNot { (kind, node) -> kind == BatchScan.PROP && node == 7 },
        )
    }

    @Test
    fun `a prop that holds another kind of value holds no color`() {
        val bytes = batch {
            create(
                7,
                "color" to WireValue.Str("red"),
                "background" to WireValue.Null,
                "shadow" to WireValue.I32(5),
                "spans" to WireValue.Arr(listOf(WireValue.Str("x"), obj("color" to WireValue.F64(1.0)))),
                "backgroundGradient" to obj("colors" to WireValue.Str("x")),
            )
        }
        scan.scan(bytes, bytes.size, props)

        assertEquals(0, scan.sites)
        assertEquals(6, scan.events)
        assertEquals(List(5) { 0 }, (1..5).map { scan.eventSites[it] })
    }

    @Test
    fun `a value with a word list stays as it came`() {
        val bytes = batch {
            u8(2); i32(7); u16(2)
            u16(key("spans"))
            value(WireValue.Arr(listOf(obj("color" to color(0xFF000001)), WireValue.Words(intArrayOf(1, 2)))))
            u16(key("color"))
            value(color(0xFF000002))
        }
        scan.scan(bytes, bytes.size, props)

        assertEquals(listOf(ColorUse.TEXT to 0xFF000002.toInt()), found())
        assertEquals(0, scan.eventSites[0])
        assertEquals(1, scan.eventSites[1])
        assertEquals(0, scan.eventSite[1])
    }

    @Test
    fun `new text without pieces takes the pieces away`() {
        val bytes = batch {
            update(7, "text" to WireValue.Str("Hi"))
            update(8, "text" to WireValue.Str("Hi"), "spans" to WireValue.Arr(listOf(obj("color" to color(0xFF000001)))))
            update(9, "value" to WireValue.Str("Hi"))
        }
        scan.scan(bytes, bytes.size, props)

        val events = (0 until scan.events).map { Triple(scan.eventNode[it], scan.eventKey[it], scan.eventSites[it]) }
        assertEquals(listOf(Triple(7, key("spans"), 0), Triple(8, key("spans"), 1), Triple(9, key("valueSpans"), 0)), events)
    }

    @Test
    fun `reads only the bytes of the batch`() {
        val whole = batch { update(7, "color" to color(0xFF000001)) }
        val padded = whole + batch { update(8, "color" to color(0xFF000002)) }
        scan.scan(padded, whole.size, props)
        assertEquals(listOf(ColorUse.TEXT to 0xFF000001.toInt()), found())
    }

    @Test
    fun `refuses bytes that are no batch`() {
        val good = batch { update(7, "color" to color(0xFF000001)) }
        scan.scan(good, good.size, props)
        assertEquals(1, scan.sites)

        assertFailsWith<WireException> { scan.scan(good, good.size - 3, props) }
        // Nothing of a batch that broke is left
        assertEquals(0, scan.sites)
        assertEquals(0, scan.events)

        assertFailsWith<WireException> { scan.scan(good, good.size + 1, props) }
        assertFailsWith<WireException> { scan.scan(byteArrayOf(2), 1, props) }
        assertFailsWith<WireException> { scan.scan(byteArrayOf(1, 99), 2, props) }
        val badTag = batch { u8(2); i32(7); u16(1); u16(key("color")); u8(77) }
        assertFailsWith<WireException> { scan.scan(badTag, badTag.size, props) }
        val longList = batch { u8(4); i32(1000) }
        assertFailsWith<WireException> { scan.scan(longList, longList.size, props) }
        val negative = batch { u8(2); i32(7); u16(1); u16(key("spans")); u8(7); i32(-1) }
        assertFailsWith<WireException> { scan.scan(negative, negative.size, props) }

        var deep: WireValue = WireValue.Null
        repeat(200) { deep = WireValue.Arr(listOf(deep)) }
        val nested = batch { update(7, "width" to deep) }
        assertFailsWith<WireException> { scan.scan(nested, nested.size, props) }
    }

    @Test
    fun `reads the same as the decoder of the pages`() {
        val bytes = batch {
            create(7, "color" to color(0xFFEFEFF1), "text" to WireValue.Str("Hi"))
            u8(3); i32(1); ints(intArrayOf(7))
            update(7, "background" to WireValue.I32(0x1F97979F))
        }
        scan.scan(bytes, bytes.size, props)
        val ops = UiOps.decode(bytes)
        assertEquals(3, ops.size)
        assertContentEquals(intArrayOf(0xFFEFEFF1.toInt(), 0x1F97979F), scan.siteColor.copyOf(scan.sites))
        // The value of the last prop ends where the batch ends
        assertEquals(ops.last().end, scan.eventEnd[scan.events - 1])
    }

    @Test
    fun `holds many colors`() {
        val bytes = batch { repeat(1000) { update(it, "color" to color(0xFF000000 + it)) } }
        scan.scan(bytes, bytes.size, props)
        assertEquals(1000, scan.sites)
        assertEquals(1000, scan.events)
        assertEquals(0xFF0003E7.toInt(), scan.siteColor[999])
        assertEquals(999, scan.eventNode[999])
    }
}
