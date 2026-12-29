package app.duskcord.xposed.phoenix.wire

import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class WireTest {
    private fun bytes(vararg values: Int) = ByteArray(values.size) { values[it].toByte() }

    private fun encode(value: WireValue) = WireWriter().apply { value(value) }.toByteArray()

    private fun decode(bytes: ByteArray) = WireReader(bytes).run { value().also { assertTrue(atEnd) } }

    @Test
    fun `every kind of value comes back as it went`() {
        val values = listOf(
            WireValue.Null,
            WireValue.Bool(false),
            WireValue.Bool(true),
            WireValue.I32(-123456),
            WireValue.I64(0x1234_5678_9ABC_DEF0L),
            WireValue.F64(-2.5),
            WireValue.Str("Ağ motoru ⚡"),
            WireValue.Arr(listOf(WireValue.Str("press"), WireValue.I32(1))),
            WireValue.Obj(listOf(3 to WireValue.Bool(true), 700 to WireValue.Str("x"))),
            WireValue.Rect(16f, 24f, -6f, 0.5f),
            WireValue.Dict(listOf("a" to WireValue.Null, "b" to WireValue.F64(1.0))),
            WireValue.Words(intArrayOf(1, -2, 3)),
            WireValue.WordPatch(2, listOf(0 to 5, 65535 to -1)),
        )
        for (value in values) assertEquals(value, decode(encode(value)), "$value")
    }

    @Test
    fun `numbers are little-endian`() {
        assertContentEquals(bytes(3, 0x78, 0x56, 0x34, 0x12), encode(WireValue.I32(0x1234_5678)))
        assertContentEquals(bytes(6, 2, 0, 0, 0, 'h'.code, 'i'.code), encode(WireValue.Str("hi")))
    }

    @Test
    fun `colors are the 32 bits of ARGB`() {
        assertEquals(WireValue.I64(0xFFFB_FBFBL), WireValue.color(0xFFFB_FBFBL))
        assertEquals(WireValue.I64(0xFF00_0000L), WireValue.color(-0x0100_0000L))
    }

    @Test
    fun `a record gives its fields by key`() {
        val record = WireValue.Obj(listOf(5 to WireValue.I32(2)))
        assertEquals(WireValue.I32(2), record.field(5))
        assertNull(record.field(6))
        assertNull(WireValue.Null.field(5))
    }

    @Test
    fun `refuses bytes that don't follow the format`() {
        // Unknown tag
        assertFailsWith<WireException> { decode(bytes(13)) }
        // A text longer than the bytes
        assertFailsWith<WireException> { decode(bytes(6, 9, 0, 0, 0, 1)) }
        // A negative count
        assertFailsWith<WireException> { decode(bytes(7, 0xFF, 0xFF, 0xFF, 0xFF)) }
        // A count that the bytes can't hold, which must not reserve memory for it
        assertFailsWith<WireException> { decode(bytes(11, 0xFF, 0xFF, 0xFF, 0x7F)) }
        // Cut off
        assertFailsWith<WireException> { decode(bytes(3, 1, 2)) }
    }

    @Test
    fun `refuses nesting deeper than Phoenix allows`() {
        // Each level is an array of one item.
        val writer = WireWriter()
        repeat(WireValue.MAX_DEPTH + 1) {
            writer.u8(7)
            writer.i32(1)
        }
        writer.u8(0)
        assertFailsWith<WireException> { decode(writer.toByteArray()) }

        val fine = WireWriter()
        repeat(WireValue.MAX_DEPTH) {
            fine.u8(7)
            fine.i32(1)
        }
        fine.u8(0)
        decode(fine.toByteArray())
    }

    @Test
    fun `reads only its range`() {
        val reader = WireReader(bytes(9, 3, 1, 0, 0, 0, 9), 1, 6)
        assertEquals(WireValue.I32(1), reader.value())
        assertTrue(reader.atEnd)
    }

    @Test
    fun `reads view events`() {
        val body = WireWriter().apply {
            u8(1)
            u8(1)
            i32(0x5000_0001)
            u16(42)
            value(WireValue.Obj(listOf(7 to WireValue.I32(0))))
        }.toByteArray()
        assertEquals(ViewEvent(0x5000_0001, 42, WireValue.Obj(listOf(7 to WireValue.I32(0)))), ViewEvent.decode(body))

        val bare = bytes(1, 1, 5, 0, 0, 0, 9, 0)
        assertEquals(ViewEvent(5, 9, WireValue.Null), ViewEvent.decode(bare))
    }

    @Test
    fun `other frames are no view events`() {
        assertNull(ViewEvent.decode(bytes(1, 1, 5, 0)))
        assertNull(ViewEvent.decode(bytes(3, 0, 5, 0, 0, 0, 9, 0)))
        // A broken value after the event
        assertNull(ViewEvent.decode(bytes(1, 1, 5, 0, 0, 0, 9, 0, 13)))
    }
}
