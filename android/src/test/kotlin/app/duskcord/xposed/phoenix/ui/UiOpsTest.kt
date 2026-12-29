package app.duskcord.xposed.phoenix.ui

import app.duskcord.xposed.phoenix.wire.WireException
import app.duskcord.xposed.phoenix.wire.WireValue
import app.duskcord.xposed.phoenix.wire.WireWriter
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs
import kotlin.test.assertTrue

class UiOpsTest {
    /** A batch as Phoenix's core sends it, with the ops that Duskcord only passes on. */
    private fun coreBatch(): ByteArray = WireWriter().apply {
        u8(1)
        // Create
        u8(1); i32(7); shortText("text"); u16(1); u16(3); value(WireValue.Str("Hi"))
        // Update
        u8(2); i32(7); u16(1); u16(4); value(WireValue.Words(intArrayOf(1, 2)))
        // Children
        u8(3); i32(1); ints(intArrayOf(7, 8))
        // Delete
        u8(4); ints(intArrayOf(9))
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
        // ChildEdits: one edit that keeps 1, skips none and adds view 10
        u8(10); i32(1); i32(1); i32(1); i32(0); ints(intArrayOf(10))
        // 11 to 13
        u8(11); i32(4)
        u8(12); i32(4); ints(intArrayOf(1, 2))
        u8(13); i32(4); i32(1); bytes(ByteArray(9)); shortText("back")
    }.toByteArray()

    @Test
    fun `reads every op of Phoenix's core`() {
        val ops = UiOps.decode(coreBatch()).map { it.op }
        assertEquals(14, ops.size)

        val create = assertIs<UiOp.Create>(ops[0])
        assertEquals(7, create.id)
        assertEquals("text", create.kind)
        assertEquals(listOf(Prop(3, WireValue.Str("Hi"))), create.props)

        val update = assertIs<UiOp.Update>(ops[1])
        assertEquals(WireValue.Words(intArrayOf(1, 2)), update.props.single().value)

        assertContentEquals(intArrayOf(7, 8), assertIs<UiOp.Children>(ops[2]).ids)
        assertContentEquals(intArrayOf(9), assertIs<UiOp.Delete>(ops[3]).ids)

        val edits = assertIs<UiOp.ChildEdits>(ops[10])
        assertEquals(1, edits.edits.single().keep)
        assertEquals(0, edits.edits.single().del)
        assertContentEquals(intArrayOf(10), edits.edits.single().ins)

        assertEquals(listOf(5, 6, 6, 7, 8, 9, 11, 12, 13), ops.filterIsInstance<UiOp.Other>().map { it.code })
    }

    @Test
    fun `an op that is kept keeps its bytes`() {
        val batch = coreBatch()
        val builder = BatchBuilder(batch)
        UiOps.decode(batch).forEach(builder::keep)
        assertContentEquals(batch, builder.build())
    }

    @Test
    fun `reads only the given length`() {
        val batch = coreBatch() + byteArrayOf(99, 99, 99)
        assertEquals(14, UiOps.decode(batch, batch.size - 3).size)
        assertFailsWith<WireException> { UiOps.decode(batch) }
    }

    @Test
    fun `Duskcord's ops come back as they went`() {
        val ops = listOf(
            UiOp.Create(0x5000_0000, "view", listOf(Prop(1, WireValue.Arr(listOf(WireValue.Str("press")))))),
            UiOp.Update(0x5000_0000, listOf(Prop(2, WireValue.I32(1)))),
            UiOp.Children(1, intArrayOf(2, 0x5000_0000)),
            UiOp.Delete(intArrayOf(0x5000_0000)),
            UiOp.ChildEdits(1, listOf(ChildEdit(1, 2, intArrayOf(3)))),
        )
        val again = UiOps.decode(UiOps.encode(ops)).map { it.op }
        assertEquals(0x5000_0000, assertIs<UiOp.Create>(again[0]).id)
        assertEquals(ops[0].let { (it as UiOp.Create).props }, (again[0] as UiOp.Create).props)
        assertEquals((ops[1] as UiOp.Update).props, (again[1] as UiOp.Update).props)
        assertContentEquals(intArrayOf(2, 0x5000_0000), (again[2] as UiOp.Children).ids)
        assertContentEquals(intArrayOf(0x5000_0000), (again[3] as UiOp.Delete).ids)
        assertEquals(2, (again[4] as UiOp.ChildEdits).edits.single().del)
    }

    @Test
    fun `Duskcord's ops carry no word lists`() {
        val words = UiOp.Create(1, "view", listOf(Prop(1, WireValue.Arr(listOf(WireValue.Words(intArrayOf(1)))))))
        assertFailsWith<IllegalArgumentException> { UiOps.encode(listOf(words)) }
        assertFailsWith<IllegalArgumentException> { UiOps.encode(listOf(UiOp.Other(8))) }
    }

    @Test
    fun `refuses what it doesn't know`() {
        assertFailsWith<WireException> { UiOps.decode(byteArrayOf(2)) }
        assertFailsWith<WireException> { UiOps.decode(byteArrayOf(1, 14)) }
        assertFailsWith<WireException> { UiOps.decode(byteArrayOf(1, 3, 1, 0)) }
        assertTrue(UiOps.decode(byteArrayOf(1)).isEmpty())
    }

    @Test
    fun `the prop table finds keys by name`() {
        val table = PropTable(listOf("absolute", "text", "text", "on"))
        assertEquals(1, table.key("text"))
        assertEquals("on", table.name(3))
        assertEquals(null, table.keyOrNull("color"))
        assertEquals(listOf("color"), table.missing(listOf("on", "color")))
        assertFailsWith<NoSuchElementException> { table.key("color") }
    }
}
