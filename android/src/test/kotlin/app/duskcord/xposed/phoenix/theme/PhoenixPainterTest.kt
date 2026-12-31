package app.duskcord.xposed.phoenix.theme

import app.duskcord.xposed.phoenix.js.FakePhoenix
import app.duskcord.xposed.phoenix.js.JsViews
import app.duskcord.xposed.phoenix.ui.NodeIds
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.WireValue
import app.duskcord.xposed.phoenix.wire.WireWriter
import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PhoenixPainterTest {
    private val table = FakePhoenix.phoenixTable()
    private val directory = createTempDirectory("painter").toFile()
    private val lines = ArrayList<String>()
    private val warnings = ArrayList<String>()
    private var now = 1_000L
    private var painter = PhoenixPainter(lines::add, warnings::add, { now })

    /** The views of Phoenix's Java side: the colors of each view by the name of the prop. */
    private val views = HashMap<Int, HashMap<String, WireValue>>()

    /** How many batches reached Phoenix's Java side. */
    private var applied = 0

    @AfterTest
    fun cleanUp() {
        directory.deleteRecursively()
    }

    private fun key(name: String) = table.key(name)

    private fun color(argb: Int) = WireValue.color(argb.toLong())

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

    private fun WireWriter.delete(vararg ids: Int) {
        u8(4)
        ints(ids)
    }

    private fun WireWriter.props(vararg props: Pair<String, WireValue>) {
        u16(props.size)
        for ((name, value) in props) {
            u16(key(name))
            value(value)
        }
    }

    /** What Phoenix's Java side does with a batch. It passes over a change of a view it doesn't have. */
    private fun apply(bytes: ByteArray) {
        applied++
        for (op in UiOps.decode(bytes).map { it.op }) {
            when (op) {
                is UiOp.Create -> views[op.id] = HashMap(op.props.associate { table.name(it.key)!! to it.value })
                is UiOp.Update -> views[op.id]?.let { view -> op.props.forEach { view[table.name(it.key)!!] = it.value } }
                is UiOp.Delete -> op.ids.forEach(views::remove)
                else -> Unit
            }
        }
    }

    /** A batch comes from Phoenix's core, through the painter, to Phoenix's Java side. Returns what the painter made. */
    private fun core(bytes: ByteArray): Painted? {
        val painted = painter.paint(bytes, bytes.size)
        painted?.before?.forEach(::apply)
        apply(painted?.batch ?: bytes)
        return painted
    }

    private fun flush() = painter.flush().forEach(::apply)

    private fun shown(id: Int, prop: String): Int? = when (val value = views[id]?.get(prop)) {
        is WireValue.I64 -> value.value.toInt()
        is WireValue.I32 -> value.value
        else -> null
    }

    /** A screen of the dark base: a page with a text and a row. */
    private fun darkScreen() = batch {
        create(1, "background" to color(TestColors.DARK_BACK))
        create(2, "color" to color(TestColors.DARK_TEXT), "text" to WireValue.Str("Hi"))
        create(3, "background" to color(TestColors.DARK_CARD), "borderColor" to WireValue.I32(TestColors.DARK_LINE))
        create(4, "tint" to color(TestColors.DARK_TEXT), "background" to color(TestColors.DARK_KEPT))
    }

    private fun lightScreen() = batch {
        update(1, "background" to color(TestColors.LIGHT_BACK))
        update(2, "color" to color(TestColors.LIGHT_TEXT))
        update(3, "background" to color(TestColors.LIGHT_CARD), "borderColor" to WireValue.Null)
        update(4, "tint" to color(TestColors.LIGHT_TEXT), "background" to color(TestColors.WHITE))
    }

    @Test
    fun `a batch stays as it came without a theme`() {
        painter.start(table)
        painter.colors = TestColors.plain()
        assertNull(core(darkScreen()))
        assertEquals(TestColors.DARK_BACK, shown(1, "background"))
        assertEquals("darker", painter.base)
    }

    @Test
    fun `shows the colors of the theme, and nothing else changes`() {
        painter.start(table)
        painter.colors = TestColors.themed()
        val bytes = darkScreen()
        val before = bytes.copyOf()
        val painted = assertNotNull(core(bytes))

        assertEquals(TestColors.NEW_DARK_BACK, shown(1, "background"))
        assertEquals(TestColors.NEW_DARK_TEXT, shown(2, "color"))
        assertEquals(TestColors.NEW_DARK_CARD, shown(3, "background"))
        assertEquals(TestColors.NEW_DARK_LINE, shown(3, "borderColor"))
        assertEquals(TestColors.NEW_DARK_ICON, shown(4, "tint"))
        assertEquals(TestColors.DARK_KEPT, shown(4, "background"))
        assertEquals(WireValue.Str("Hi"), views[2]!!["text"])

        // Phoenix's own bytes stay, and the painted batch is as long as they are
        assertContentEquals(before, bytes)
        assertEquals(bytes.size, painted.batch!!.size)
        // A color keeps its kind of number
        assertEquals(WireValue.I32(TestColors.NEW_DARK_LINE), views[3]!!["borderColor"])
        assertTrue(views[1]!!["background"] is WireValue.I64)
        assertTrue(painted.before.isEmpty())
    }

    @Test
    fun `a batch without colors of the theme stays as it came`() {
        painter.start(table)
        painter.colors = TestColors.themed()
        core(darkScreen())
        assertNull(core(batch { update(4, "background" to color(TestColors.DARK_KEPT), "width" to WireValue.I32(TestColors.DARK_BACK)) }))
        assertEquals(WireValue.I32(TestColors.DARK_BACK), views[4]!!["width"])
    }

    @Test
    fun `a new theme reaches the views that are on screen`() {
        painter.start(table)
        painter.colors = TestColors.plain()
        core(darkScreen())
        assertEquals(TestColors.DARK_BACK, shown(1, "background"))

        painter.colors = TestColors.themed()
        applied = 0
        flush()
        assertEquals(1, applied)
        assertEquals(TestColors.NEW_DARK_BACK, shown(1, "background"))
        assertEquals(TestColors.NEW_DARK_TEXT, shown(2, "color"))
        assertEquals(TestColors.NEW_DARK_LINE, shown(3, "borderColor"))
        assertEquals(TestColors.DARK_KEPT, shown(4, "background"))
        assertEquals(WireValue.Str("Hi"), views[2]!!["text"])

        // Nothing is left to do
        flush()
        assertEquals(1, applied)

        // And Discord's own colors come back without the theme
        painter.colors = TestColors.plain()
        flush()
        assertEquals(TestColors.DARK_BACK, shown(1, "background"))
        assertEquals(TestColors.DARK_TEXT, shown(2, "color"))
        assertEquals(TestColors.DARK_TEXT, shown(4, "tint"))
        assertEquals(WireValue.I32(TestColors.DARK_LINE), views[3]!!["borderColor"])
    }

    @Test
    fun `a new theme comes before the next batch`() {
        painter.start(table)
        painter.colors = TestColors.plain()
        core(darkScreen())

        painter.colors = TestColors.themed()
        val painted = assertNotNull(core(batch { create(5, "color" to color(TestColors.DARK_TEXT)) }))
        assertEquals(1, painted.before.size)
        assertEquals(TestColors.NEW_DARK_BACK, shown(1, "background"))
        assertEquals(TestColors.NEW_DARK_TEXT, shown(5, "color"))
    }

    @Test
    fun `a view only gets the colors that Phoenix's core gave it last`() {
        painter.start(table)
        painter.colors = TestColors.plain()
        core(darkScreen())
        core(batch {
            update(2, "color" to color(0xFF010203.toInt()))
            update(3, "background" to WireValue.Null)
            delete(4)
        })

        painter.colors = TestColors.themed()
        flush()
        assertEquals(0xFF010203.toInt(), shown(2, "color"))
        assertEquals(WireValue.Null, views[3]!!["background"])
        assertEquals(TestColors.NEW_DARK_LINE, shown(3, "borderColor"))
        assertNull(views[4])
    }

    @Test
    fun `a view that Phoenix's core made again starts anew`() {
        painter.start(table)
        painter.colors = TestColors.plain()
        core(darkScreen())
        core(batch { create(3, "color" to color(TestColors.DARK_TEXT)) })

        painter.colors = TestColors.themed()
        flush()
        assertEquals(TestColors.NEW_DARK_TEXT, shown(3, "color"))
        assertNull(views[3]!!["background"])
    }

    @Test
    fun `tells the base from the colors and paints for it`() {
        val bases = ArrayList<String>()
        painter.onBase = bases::add
        painter.start(table)
        painter.colors = TestColors.themed()
        painter.guess = "light"

        core(darkScreen())
        assertEquals("darker", painter.base)
        assertEquals(TestColors.NEW_DARK_BACK, shown(1, "background"))

        // The user chooses Discord's light theme, and Phoenix's core sends every view its new colors
        val painted = assertNotNull(core(lightScreen()))
        assertEquals("light", painter.base)
        assertEquals(listOf("darker", "light"), bases)
        assertEquals(TestColors.NEW_LIGHT_BACK, shown(1, "background"))
        assertEquals(TestColors.NEW_LIGHT_TEXT, shown(2, "color"))
        assertEquals(TestColors.NEW_LIGHT_WHITE, shown(4, "background"))
        assertTrue(painted.before.isEmpty())
    }

    @Test
    fun `tells the base from the views that are on screen when the colors come after them`() {
        val bases = ArrayList<String>()
        painter.onBase = bases::add
        painter.start(table)
        // The first start of this version: nothing told the app the colors of Discord yet
        assertNull(
            core(batch {
                create(1, "background" to color(TestColors.LIGHT_BACK))
                create(2, "color" to color(TestColors.LIGHT_TEXT), "text" to WireValue.Str("Hi"))
                create(3, "background" to color(TestColors.LIGHT_CARD))
            }),
        )
        assertNull(painter.base)

        // Duskcord's scripts start a little later and send them, with a theme
        painter.colors = TestColors.themed()
        flush()
        assertEquals("light", painter.base)
        assertEquals(listOf("light"), bases)
        assertEquals(TestColors.NEW_LIGHT_BACK, shown(1, "background"))
        assertEquals(TestColors.NEW_LIGHT_TEXT, shown(2, "color"))
    }

    @Test
    fun `keeps colors again after there were too many views`() {
        // Room for five colors
        painter = PhoenixPainter(lines::add, warnings::add, { now }, ColorMirror(maxBytes = 600))
        painter.start(table)
        painter.colors = TestColors.plain()
        core(batch { for (id in 1..6) create(id, "background" to color(TestColors.DARK_BACK)) })
        assertEquals(1, warnings.size)
        core(batch { create(7, "background" to color(TestColors.DARK_BACK)) })

        painter.colors = TestColors.themed()
        flush()
        // The view that came after is kept, so the theme reaches it
        assertEquals(TestColors.NEW_DARK_BACK, shown(7, "background"))
        // The ones from before get the theme when Phoenix's core sends their colors again
        assertEquals(TestColors.DARK_BACK, shown(1, "background"))
        core(batch { update(1, "background" to color(TestColors.DARK_BACK)) })
        assertEquals(TestColors.NEW_DARK_BACK, shown(1, "background"))
        assertEquals(1, warnings.size)
    }

    @Test
    fun `a new base reaches the colors that two bases share`() {
        painter.start(table)
        painter.colors = TestColors.themed()
        // White is a text color of the dark base and a background of the light one
        core(darkScreen())
        core(batch { create(9, "color" to color(TestColors.WHITE), "background" to color(TestColors.WHITE)) })
        assertEquals(TestColors.NEW_DARK_WHITE, shown(9, "color"))
        assertEquals(TestColors.WHITE, shown(9, "background"))

        val painted = assertNotNull(core(lightScreen()))
        assertEquals(1, painted.before.size)
        assertEquals(TestColors.WHITE, shown(9, "color"))
        assertEquals(TestColors.NEW_LIGHT_WHITE, shown(9, "background"))
    }

    @Test
    fun `a few colors of another base don't change the base`() {
        painter.start(table)
        painter.colors = TestColors.themed()
        core(darkScreen())

        // A light picture frame on a dark screen
        core(batch {
            create(20, "background" to color(TestColors.LIGHT_BACK))
            create(21, "color" to color(TestColors.LIGHT_TEXT))
            create(22, "background" to color(TestColors.DARK_BACK))
            create(23, "background" to color(TestColors.DARK_CARD))
        })
        assertEquals("darker", painter.base)
        // Its colors still change as in their own base
        assertEquals(TestColors.NEW_LIGHT_BACK, shown(20, "background"))
        assertEquals(TestColors.NEW_LIGHT_TEXT, shown(21, "color"))
    }

    @Test
    fun `Duskcord's own pages are painted for the theme they are drawn in`() {
        painter.start(table)
        painter.colors = TestColors.themed()
        core(lightScreen())
        assertEquals("light", painter.base)

        val own = NodeIds.FIRST + 5
        core(batch { create(own, "color" to color(TestColors.WHITE), "background" to color(TestColors.DARK_BACK)) })
        assertEquals(TestColors.NEW_DARK_WHITE, shown(own, "color"))
        assertEquals(TestColors.NEW_DARK_BACK, shown(own, "background"))

        // The pages follow Phoenix to its light theme with their next batch
        painter.lightPages = true
        flush()
        assertEquals(TestColors.WHITE, shown(own, "color"))
    }

    @Test
    fun `the views that Duskcord's scripts draw keep their colors`() {
        painter.start(table)
        painter.colors = TestColors.themed()
        val js = JsViews.FIRST_ID + 5
        assertNull(core(batch { create(js, "color" to color(TestColors.DARK_TEXT), "background" to color(TestColors.DARK_BACK)) }))
        assertEquals(TestColors.DARK_TEXT, shown(js, "color"))

        painter.colors = TestColors.plain()
        applied = 0
        flush()
        assertEquals(0, applied)
        // They don't tell the base either
        assertNull(painter.base)
    }

    @Test
    fun `reads the batches that came before Phoenix's props were known`() {
        painter.colors = TestColors.themed()
        assertNull(core(darkScreen()))
        assertEquals(TestColors.DARK_BACK, shown(1, "background"))
        assertFalse(painter.ready)

        painter.start(table)
        assertTrue(painter.ready)
        flush()
        assertEquals("darker", painter.base)
        assertEquals(TestColors.NEW_DARK_BACK, shown(1, "background"))
        assertEquals(TestColors.NEW_DARK_TEXT, shown(2, "color"))
        assertTrue(lines.any { "the batch that came before" in it })
    }

    @Test
    fun `a new core of Phoenix starts from nothing`() {
        painter.start(table)
        painter.colors = TestColors.plain()
        core(darkScreen())
        painter.coreChanged()
        views.clear()

        painter.colors = TestColors.themed()
        applied = 0
        flush()
        assertEquals(0, applied)
    }

    @Test
    fun `stops at a batch it can't read and gives Discord's colors back`() {
        painter.start(table)
        painter.colors = TestColors.themed()
        core(darkScreen())
        assertEquals(TestColors.NEW_DARK_BACK, shown(1, "background"))

        // An op that this Duskcord doesn't know, as a later Discord may bring
        val unknown = batch { u8(99) }
        val painted = assertNotNull(painter.paint(unknown, unknown.size))
        assertNull(painted.batch)
        painted.before.forEach(::apply)
        assertEquals(TestColors.DARK_BACK, shown(1, "background"))
        assertEquals(TestColors.DARK_TEXT, shown(2, "color"))
        assertTrue(painter.stopped)
        assertEquals(1, warnings.size)

        // From then on every batch stays as it came
        assertNull(core(batch { create(7, "color" to color(TestColors.DARK_TEXT)) }))
        assertEquals(TestColors.DARK_TEXT, shown(7, "color"))
        assertTrue(painter.flush().isEmpty())
    }

    @Test
    fun `does nothing once it was stopped`() {
        painter.colors = TestColors.themed()
        core(darkScreen())
        painter.stop()
        painter.start(table)
        assertNull(core(darkScreen()))
        assertTrue(painter.flush().isEmpty())
        assertFalse(painter.ready)
        assertEquals(TestColors.DARK_BACK, shown(1, "background"))
    }

    @Test
    fun `a batch can be longer than its bytes say`() {
        painter.start(table)
        painter.colors = TestColors.themed()
        val bytes = darkScreen()
        val padded = bytes + ByteArray(100) { 99 }
        val painted = assertNotNull(painter.paint(padded, bytes.size))
        assertEquals(bytes.size, painted.batch!!.size)
    }

    @Test
    fun `counts a crash against themes only while they are new`() {
        val dir = File(directory, "files/duskcord/phoenix")
        val ends = HashMap<Int, Boolean>()
        fun guard(pid: Int) = PaintGuard(dir, "1.17.9", pid) { ends[it] }

        val guard = guard(100)
        assertEquals(PaintGuard.Start.ALLOWED, guard.start())
        painter.start(table, guard)
        painter.colors = TestColors.plain()
        core(darkScreen())
        // Nothing was painted yet
        assertFalse(File(dir, PaintGuard.TRIAL_FILE).exists())

        painter.colors = TestColors.themed()
        flush()
        assertEquals("100", File(dir, PaintGuard.TRIAL_FILE).readText())

        repeat(PhoenixPainter.TRIAL_BATCHES + 5) { core(batch { create(100 + it, "color" to color(TestColors.DARK_TEXT)) }) }
        // Not long enough yet
        assertFalse(guard.proven)

        now += PhoenixPainter.TRIAL_MS
        core(batch { create(500, "color" to color(TestColors.DARK_TEXT)) })
        assertTrue(guard.proven)
        assertFalse(File(dir, PaintGuard.TRIAL_FILE).exists())
        assertTrue(lines.any { "trusts them" in it })

        // A crash after that is not about themes
        ends[100] = true
        assertEquals(PaintGuard.Start.ALLOWED, guard(200).start())
    }
}
