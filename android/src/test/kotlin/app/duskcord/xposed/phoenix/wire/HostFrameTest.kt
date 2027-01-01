package app.duskcord.xposed.phoenix.wire

import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class HostFrameTest {
    private fun frame(kind: Int, module: Int, method: Int, args: ByteArray, body: ByteArray) = WireWriter().apply {
        u8(kind)
        u8(0)
        u16(module)
        u16(method)
        u16(0)
        i32(9)
        i32(args.size)
        bytes(args)
        bytes(body)
    }.toByteArray()

    @Test
    fun `reads the head of a call`() {
        val frame = frame(HostFrame.CALL, 43, 168, byteArrayOf(0), "body".toByteArray())
        val head = assertNotNull(HostFrame.read(frame))

        assertEquals(HostFrame.CALL, head.kind)
        assertEquals(43, head.module)
        assertEquals(168, head.method)
        assertEquals(16, head.argsStart)
        assertEquals(17, head.argsEnd)
        assertTrue(head.hasArgs)
        assertTrue(HostFrame.calls(frame, 43, 168))
        assertFalse(HostFrame.calls(frame, 43, 167))
        assertFalse(HostFrame.calls(frame, 44, 168))
    }

    @Test
    fun `an event is no call`() {
        val frame = frame(HostFrame.EVENT, 0, 378, ByteArray(0), "{}".toByteArray())

        assertFalse(HostFrame.calls(frame, 0, 378))
        val head = assertNotNull(HostFrame.read(frame))
        assertEquals(HostFrame.EVENT, head.kind)
        assertFalse(head.hasArgs)
    }

    @Test
    fun `a batch of views, a short frame and a wrong length are no frame of a module`() {
        assertNull(HostFrame.read(ByteArray(40)))
        assertNull(HostFrame.read(byteArrayOf(1, 0, 1, 0)))
        assertNull(HostFrame.read(frame(9, 1, 1, ByteArray(0), ByteArray(0))))
        val long = frame(HostFrame.CALL, 1, 1, ByteArray(4), ByteArray(0)).also { it[12] = 5 }
        assertNull(HostFrame.read(long))
        val negative = frame(HostFrame.CALL, 1, 1, ByteArray(4), ByteArray(0)).also { it[15] = 0x80.toByte() }
        assertNull(HostFrame.read(negative))
        assertFalse(HostFrame.calls(byteArrayOf(1, 0, 1, 0, 1, 0), 1, 1))
    }

    @Test
    fun `a frame is built again with other arguments and another body`() {
        val frame = frame(HostFrame.CALL, 43, 168, byteArrayOf(0), "old".toByteArray())
        val out = HostFrame.rebuild(frame, byteArrayOf(1, 2, 3), "new body".toByteArray())

        assertContentEquals(frame(HostFrame.CALL, 43, 168, byteArrayOf(1, 2, 3), "new body".toByteArray()), out)
    }

    @Test
    fun `a name's place in the table is its number`() {
        val names = HostNames(listOf("-", "Networking", "", "", "Networking.request", "@ws", "url"))

        assertEquals(5, names.size)
        assertEquals(1, names.number("Networking"))
        assertEquals(5, names.number("@ws"))
        assertEquals(1 to 4, names.method("Networking.request"))
        assertNull(names.number("Storage"))
        assertNull(names.method("Storage.get"))
        assertNull(names.method("Networking.upload"))
        assertNull(names.number(""))
    }

    @Test
    fun `a table is known by a name that Duskcord needs`() {
        assertTrue(HostNames(listOf("-", "WebSocket", "WebSocket.open")).known)
        assertTrue(HostNames(listOf("Networking.request")).known)
        assertFalse(HostNames(listOf("padding", "width", "height")).known)
        assertFalse(HostNames(emptyList()).known)
        // The pieces that the search looks for are names with the line breaks of the text around them
        for (anchor in HostNames.ANCHORS) assertTrue(anchor.startsWith("\n") && anchor.endsWith("\n") && anchor.trim().isNotEmpty())
    }

    @Test
    fun `a name with two places counts as unknown`() {
        val names = HostNames(listOf("url", "id", "url"))

        assertNull(names.number("url"))
        assertEquals(1, names.number("id"))
    }

    @Test
    fun `a value is passed without reading it`() {
        val values = listOf(
            WireValue.Null,
            WireValue.of(true),
            WireValue.of(7),
            WireValue.I64(1L shl 40),
            WireValue.F64(1.5),
            WireValue.of("text ğ"),
            WireValue.Arr(listOf(WireValue.of(1), WireValue.Arr(listOf(WireValue.of("x"))))),
            WireValue.Obj(listOf(3 to WireValue.of("a"), 4 to WireValue.Null)),
            WireValue.Rect(1f, 2f, 3f, 4f),
            WireValue.Dict(listOf("key" to WireValue.of(1), "more" to WireValue.Arr(emptyList()))),
            WireValue.Words(intArrayOf(1, 2, 3)),
            WireValue.WordPatch(2, listOf(1 to 5, 2 to 6)),
        )
        val bytes = WireWriter().apply {
            values.forEach(::value)
            u8(0)
        }.toByteArray()

        val reader = WireReader(bytes)
        for (value in values) {
            val tag = reader.peek()
            val from = reader.pos
            reader.skip()
            // As far as reading it goes
            assertEquals(value, WireReader(bytes, from).value(), "tag $tag")
            assertEquals(WireReader(bytes, from).also { it.value() }.pos, reader.pos, "tag $tag")
        }
        assertEquals(0, reader.peek())
        reader.skip()
        assertTrue(reader.atEnd)
        assertFailsWith<WireException> { reader.peek() }
    }

    @Test
    fun `a value that ends early can't be passed`() {
        val bytes = WireWriter().apply { value(WireValue.Arr(listOf(WireValue.of("abc"), WireValue.of(1)))) }.toByteArray()

        for (cut in 1 until bytes.size) {
            assertFailsWith<WireException>("cut at $cut") { WireReader(bytes, 0, cut).skip() }
        }
        assertFailsWith<WireException> { WireReader(byteArrayOf(99)).skip() }
    }
}
