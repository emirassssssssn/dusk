package app.duskcord.xposed.phoenix.js

import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

class JsViewsTest {
    private val views = JsViews()

    private fun take(text: String): JsSurface {
        val batch = JsBatch.parse(text)
        val surface = views.surfaceOf(batch)
        batch.ops.forEach { views.apply(surface, it) }
        return surface
    }

    @Test
    fun `reads a batch of JS`() {
        val batch = JsBatch.parse(
            """{"s":3,"k":"page","o":[["c",1,"view",{"gap":4}],["u",1,{"gap":null}],["k",1,[2,3]],["d",2],["r",[1]]]}""",
        )

        assertEquals(3, batch.surface)
        assertTrue(batch.page)
        assertFalse(batch.closed)
        val (create, update, children, delete, roots) = batch.ops
        assertIs<JsOp.Create>(create)
        assertEquals(1, create.id)
        assertEquals("view", create.kind)
        assertEquals(mapOf<String, Any?>("gap" to 4.0), create.props)
        assertIs<JsOp.Update>(update)
        assertEquals(mapOf<String, Any?>("gap" to null), update.props)
        assertIs<JsOp.Children>(children)
        assertContentEquals(intArrayOf(2, 3), children.ids)
        assertIs<JsOp.Delete>(delete)
        assertEquals(2, delete.id)
        assertIs<JsOp.Roots>(roots)
        assertContentEquals(intArrayOf(1), roots.ids)
    }

    @Test
    fun `reads the end of a surface, with and without ops`() {
        val end = JsBatch.parse("""{"s":2,"k":"entry","x":true}""")
        assertTrue(end.closed)
        assertFalse(end.page)
        assertEquals(emptyList(), end.ops)

        assertFalse(JsBatch.parse("""{"s":2,"k":"entry","x":false,"o":[]}""").closed)
    }

    @Test
    fun `refuses a batch that it can't read`() {
        val wrong = listOf(
            "[]", "\"text\"", "no JSON",
            // No surface, or none that JS counts
            """{"k":"page","o":[]}""", """{"s":0,"k":"page","o":[]}""", """{"s":-1,"k":"page"}""", """{"s":1.5,"k":"page"}""",
            """{"s":"1","k":"page"}""", """{"s":1e12,"k":"page"}""",
            // No kind of surface that the app has
            """{"s":1,"o":[]}""", """{"s":1,"k":"sheet","o":[]}""",
            // Ops that are none
            """{"s":1,"k":"page","o":[1]}""", """{"s":1,"k":"page","o":[["z",1]]}""", """{"s":1,"k":"page","o":[[]]}""",
            """{"s":1,"k":"page","o":[["c",1]]}""", """{"s":1,"k":"page","o":[["c",1,"view"]]}""",
            """{"s":1,"k":"page","o":[["c","1","view",{}]]}""", """{"s":1,"k":"page","o":[["c",1,7,{}]]}""",
            """{"s":1,"k":"page","o":[["u",1]]}""", """{"s":1,"k":"page","o":[["k",1]]}""",
            """{"s":1,"k":"page","o":[["k",1,[1.5]]]}""", """{"s":1,"k":"page","o":[["d"]]}""",
            """{"s":1,"k":"page","o":[["r",1]]}""",
        )
        for (text in wrong) assertFailsWith<JsonException>("for $text") { JsBatch.parse(text) }
    }

    @Test
    fun `keeps the views of a surface as JS changes them`() {
        val surface = take("""{"s":1,"k":"entry","o":[["c",1,"view",{"gap":4,"none":null}],["c",2,"text",{"text":"a"}],["k",1,[2]],["r",[1]]]}""")

        assertSame(surface, views[1])
        assertEquals(mapOf<String, Any?>("gap" to 4.0), surface.views.getValue(1).props, "a prop without a value isn't kept")
        assertContentEquals(intArrayOf(2), surface.views.getValue(1).children)
        assertContentEquals(intArrayOf(1), surface.roots)
        assertTrue(surface.hasRoots)

        take("""{"s":1,"k":"entry","o":[["u",2,{"text":"b","color":5}],["u",1,{"gap":null}],["u",9,{"gap":1}]]}""")
        assertEquals(mapOf<String, Any?>("text" to "b", "color" to 5.0), surface.views.getValue(2).props)
        assertEquals(emptyMap(), surface.views.getValue(1).props)
        assertNull(surface.views[9], "a change of a view that doesn't exist makes none")

        take("""{"s":1,"k":"entry","o":[["k",1,[]],["d",2]]}""")
        assertEquals(setOf(1), surface.views.keys)
        assertContentEquals(IntArray(0), surface.views.getValue(1).children)
    }

    @Test
    fun `a surface has something to show once a view at its top exists`() {
        val surface = take("""{"s":1,"k":"entry","o":[["r",[1]]]}""")
        assertFalse(surface.hasRoots)

        take("""{"s":1,"k":"entry","o":[["c",1,"view",{}]]}""")
        assertTrue(surface.hasRoots)

        take("""{"s":1,"k":"entry","o":[["r",[]]]}""")
        assertFalse(surface.hasRoots)
    }

    @Test
    fun `tells the section from the pages`() {
        assertNull(views.entry)
        assertTrue(views.isEmpty)

        take("""{"s":2,"k":"page","o":[["c",1,"view",{}],["r",[1]]]}""")
        val entry = take("""{"s":1,"k":"entry","o":[["c",1,"view",{}],["r",[1]]]}""")
        take("""{"s":3,"k":"page","o":[["c",1,"view",{}]]}""")
        take("""{"s":4,"k":"page","o":[["c",1,"view",{}],["r",[1]]]}""")

        assertSame(entry, views.entry)
        // Only the pages with something to show, in the order they were opened
        assertEquals(listOf(2, 4), views.pages.map { it.id })
        assertFalse(views.isEmpty)

        views.remove(2)
        assertEquals(listOf(4), views.pages.map { it.id })
        views.clear()
        assertTrue(views.isEmpty)
        assertNull(views.entry)
    }

    @Test
    fun `lists the views for Phoenix with each view after the ones inside it`() {
        val surface = take(
            """{"s":1,"k":"entry","o":[["c",1,"view",{}],["c",2,"view",{}],["c",3,"text",{}],["c",4,"text",{}],["c",5,"view",{}],
                ["c",6,"text",{}],["k",1,[2,4]],["k",2,[3]],["r",[1,5]]]}""",
        )

        // The view 6 hangs nowhere, so it isn't in the list
        assertEquals(listOf(3, 2, 4, 1, 5), surface.inOrder().map { it.id })
    }

    @Test
    fun `a loop in the views doesn't hold the app`() {
        val surface = take(
            """{"s":1,"k":"entry","o":[["c",1,"view",{}],["c",2,"view",{}],["k",1,[2,2,7]],["k",2,[1]],["r",[1,1]]]}""",
        )

        // Each view once, and the child that doesn't exist not at all
        assertEquals(listOf(2, 1), surface.inOrder().map { it.id })
    }

    @Test
    fun `a chain of views deeper than any page is cut off`() {
        val ops = StringBuilder()
        for (id in 1..1000) {
            ops.append("""["c",$id,"view",{}],""")
            if (id > 1) ops.append("""["k",${id - 1},[$id]],""")
        }
        val surface = take("""{"s":1,"k":"entry","o":[$ops["r",[1]]]}""")

        val listed = surface.inOrder()
        assertTrue(listed.size in 300..500, "listed ${listed.size}")
        assertEquals(1, listed.last().id)
    }

    @Test
    fun `gives Phoenix a new id for every view it gets`() {
        val first = views.takeId()
        val second = views.takeId()

        assertEquals(JsViews.FIRST_ID, first)
        assertEquals(first + 1, second)
        assertTrue(JsViews.isShown(first))
        // Phoenix's own ids are small, and the ones of Duskcord's Kotlin pages lie below
        assertFalse(JsViews.isShown(12))
        assertFalse(JsViews.isShown(0x5000_0000))
        assertFalse(JsViews.isShown(-1))
    }
}
