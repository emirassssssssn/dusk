package app.duskcord.xposed.phoenix.discord

import app.duskcord.xposed.phoenix.wire.HostFrame
import app.duskcord.xposed.phoenix.wire.WireReader
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class RequestArgsTest {
    private fun read(frame: ByteArray) = RequestArgs.read(frame, HostFrame.read(frame)!!, Frames.keys)

    private fun args(frame: ByteArray): WireValue {
        val head = HostFrame.read(frame)!!
        return WireReader(frame, head.argsStart, head.argsEnd).value()
    }

    private fun headerNames(frame: ByteArray): List<String> =
        (args(frame).field(Frames.keys.headers) as WireValue.Arr).items.map { ((it as WireValue.Arr).items[0] as WireValue.Str).value }

    @Test
    fun `reads the method, the address and the body of a request`() {
        val frame = Frames.request(body = """{"content":"x"}""")
        val args = assertNotNull(read(frame))

        assertEquals("POST", args.method)
        assertEquals(Frames.SEND, args.url)
        assertEquals("""{"content":"x"}""", String(args.body()))
        assertFalse(args.packed)
    }

    @Test
    fun `another body leaves every other byte of the frame as it came`() {
        val frame = Frames.request(body = """{"content":"x"}""")
        val out = read(frame)!!.withBody("""{"content":"longer than before"}""".toByteArray())

        assertEquals("""{"content":"longer than before"}""", Frames.body(out))
        assertEquals(args(frame), args(out))
        // The head too, but for nothing, as the arguments are as long as before
        assertContentEquals(frame.copyOf(HostFrame.HEADER), out.copyOf(HostFrame.HEADER))
        assertTrue(Frames.contains(out, Frames.secret))
    }

    @Test
    fun `the length of the old body goes, and the other headers stay as they came`() {
        val frame = Frames.request(headers = Frames.headers("Content-Length" to "15", "x-super" to "abc"))
        val out = read(frame)!!.withBody("{}".toByteArray())

        assertEquals(listOf("authorization", "content-type", "x-super"), headerNames(out))
        assertTrue(Frames.contains(out, Frames.secret))
        assertEquals("{}", Frames.body(out))
        // The frame still reads as a request
        val again = assertNotNull(read(out))
        assertEquals("POST", again.method)
        assertEquals(Frames.SEND, again.url)
    }

    @Test
    fun `a request that is held back has no header, no body and an address on the phone`() {
        val frame = Frames.request()
        val out = read(frame)!!.heldBack()

        assertFalse(Frames.contains(out, Frames.secret))
        assertFalse(Frames.contains(out, "discord.com"))
        assertFalse(Frames.contains(out, "hello"))
        assertEquals(emptyList(), headerNames(out))
        assertEquals("", Frames.body(out))
        val again = assertNotNull(read(out))
        assertEquals(RequestArgs.NOWHERE, again.url)
        assertEquals("POST", again.method)
        // The number of the request stays, so Phoenix knows which one failed
        assertEquals(WireValue.of(42), args(out).field(Frames.ID))
    }

    @Test
    fun `a packed body is told`() {
        assertTrue(read(Frames.request(headers = Frames.headers("Content-Encoding" to "gzip")))!!.packed)
    }

    @Test
    fun `headers of another shape are never copied into a request that is held back`() {
        val frame = Frames.request(headers = WireValue.of(Frames.secret))
        val args = assertNotNull(read(frame))

        assertFalse(Frames.contains(args.heldBack(), Frames.secret))
        // With another body they stay as they came
        assertTrue(Frames.contains(args.withBody("{}".toByteArray()), Frames.secret))
    }

    @Test
    fun `the method and the address are read without the headers`() {
        fun line(frame: ByteArray) = RequestArgs.line(frame, HostFrame.read(frame)!!, Frames.keys)

        val line = assertNotNull(line(Frames.request(method = "GET", url = "https://discord.com/api/v9/users/@me")))
        assertEquals("GET", line.method)
        assertEquals("https://discord.com/api/v9/users/@me", line.url)

        // The number that the core gave the request, which its reply names again
        assertEquals(42, line.id)
        assertEquals(77, assertNotNull(line(Frames.request(id = 77))).id)
        val unnumbered = RequestKeys(Frames.keys.module, Frames.keys.request, Frames.keys.method, Frames.keys.url, Frames.keys.headers)
        val frame = Frames.request()
        assertNull(assertNotNull(RequestArgs.line(frame, HostFrame.read(frame)!!, unnumbered)).id, "A Discord that names no such field")

        // Headers that no reader of headers would take are passed over as one value
        val odd = assertNotNull(line(Frames.request(headers = WireValue.Arr(listOf(WireValue.of(1), WireValue.of(Frames.secret))))))
        assertEquals("POST", odd.method)
        assertEquals(Frames.SEND, odd.url)

        val keys = Frames.keys
        assertNull(line(Frames.frame(HostFrame.CALL, keys.module, keys.request, null, ByteArray(0))))
        assertNull(line(Frames.frame(HostFrame.CALL, keys.module, keys.request, WireValue.of("text"), ByteArray(0))))
        assertNull(line(Frames.frame(HostFrame.CALL, keys.module, keys.request, WireValue.Obj(listOf(keys.url to WireValue.of("u"))), ByteArray(0))))
        val number = WireValue.Obj(listOf(keys.method to WireValue.of(1), keys.url to WireValue.of("u")))
        assertNull(line(Frames.frame(HostFrame.CALL, keys.module, keys.request, number, ByteArray(0))))

        // The length says less than the record needs
        val cut = Frames.request()
        val shorter = HostFrame.read(cut)!!.argsEnd - HostFrame.HEADER - 9
        cut[12] = shorter.toByte()
        cut[13] = (shorter shr 8).toByte()
        assertNull(line(cut))
    }

    @Test
    fun `arguments of another shape are no request`() {
        val keys = Frames.keys
        assertNull(read(Frames.frame(HostFrame.CALL, keys.module, keys.request, null, ByteArray(0))))
        assertNull(read(Frames.frame(HostFrame.CALL, keys.module, keys.request, WireValue.of("text"), ByteArray(0))))
        assertNull(read(Frames.frame(HostFrame.CALL, keys.module, keys.request, WireValue.Obj(listOf(keys.url to WireValue.of("u"))), ByteArray(0))))
        val number = WireValue.Obj(listOf(keys.method to WireValue.of(1), keys.url to WireValue.of("u")))
        assertNull(read(Frames.frame(HostFrame.CALL, keys.module, keys.request, number, ByteArray(0))))
    }

    @Test
    fun `arguments that end early are no request`() {
        val frame = Frames.request()
        val head = HostFrame.read(frame)!!
        // The length says less than the record needs
        val cut = frame.copyOf()
        val shorter = head.argsEnd - HostFrame.HEADER - 9
        cut[12] = shorter.toByte()
        cut[13] = (shorter shr 8).toByte()

        assertNull(RequestArgs.read(cut, HostFrame.read(cut)!!, Frames.keys))
    }
}
