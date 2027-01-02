package app.duskcord.xposed.phoenix.discord

import app.duskcord.xposed.phoenix.wire.HostFrame
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChannelHintsTest {
    private val told = ArrayList<Pair<String, String>>()
    private val lines = ArrayList<String>()
    private var reachable = true
    private var now = 0L

    private fun hints(on: Boolean = true) = ChannelHints(
        toScripts = { kind, channel ->
            if (reachable) told += kind to channel
            reachable
        },
        info = { lines += it },
        warn = { lines += it },
        clock = { now },
    ).also {
        it.keys = Frames.keys
        it.on = on
    }

    private fun kind(method: String, url: String) = ChatRequest.of(method, url)?.let { it.kind to it.channel }

    private val api = "https://discord.com/api/v9/channels"

    @Test
    fun `the requests of a chat name what they do and their channel`() {
        assertEquals("load" to "123", kind("GET", "$api/123/messages"))
        assertEquals("load" to "123", kind("GET", "$api/123/messages?limit=50"))
        assertEquals("load" to "123", kind("GET", "$api/123/messages?limit=50&around=456"))
        assertEquals("send" to "123", kind("POST", "$api/123/messages"))
        assertEquals("typing" to "123", kind("POST", "$api/123/typing"))
        assertEquals("read" to "123", kind("POST", "$api/123/messages/456/ack"))
        // Another host of Discord, and another version of its API
        assertEquals("typing" to "77", kind("POST", "https://canary.discord.com/api/v10/channels/77/typing"))
        assertEquals("load" to "12345678901234567890", kind("GET", "$api/12345678901234567890/messages"))
    }

    @Test
    fun `every other request is none of a chat`() {
        // Other methods
        assertNull(kind("DELETE", "$api/123/messages"))
        assertNull(kind("GET", "$api/123/typing"))
        assertNull(kind("GET", "$api/123/messages/456/ack"))
        assertNull(kind("PATCH", "$api/123/messages"))
        // One message, its reactions, the pins and the search are no sign of an open chat
        assertNull(kind("GET", "$api/123/messages/456"))
        assertNull(kind("PATCH", "$api/123/messages/456"))
        assertNull(kind("DELETE", "$api/123/messages/456"))
        assertNull(kind("PUT", "$api/123/messages/456/reactions/x/@me"))
        assertNull(kind("GET", "$api/123/messages/pins"))
        assertNull(kind("GET", "$api/123/messages/search?content=x"))
        assertNull(kind("POST", "$api/123/messages/ack"))
        assertNull(kind("POST", "$api/123/messages/456/ack/more"))
        assertNull(kind("GET", "$api/123"))
        assertNull(kind("POST", "https://discord.com/api/v9/read-states/ack-bulk"))
        assertNull(kind("GET", "https://discord.com/api/v9/users/@me/channels"))
        // What is no number, or too long for an id
        assertNull(kind("POST", "$api/abc/typing"))
        assertNull(kind("POST", "$api/123456789012345678901/typing"))
        assertNull(kind("POST", "$api//typing"))
        // Not Discord's API over a safe connection
        assertNull(kind("POST", "http://discord.com/api/v9/channels/123/typing"))
        assertNull(kind("POST", "https://discord.com/channels/123/typing"))
        assertNull(kind("POST", "https://discord.com/api/channels/123/typing"))
        assertNull(kind("POST", "https://discord.com/x?u=https://discord.com/api/v9/channels/123/typing"))
        assertNull(kind("POST", "$api/123/typing#part"))
        assertNull(kind("GET", "$api/123/messages?" + "a".repeat(400)))
        assertNull(kind("POST", ""))
    }

    @Test
    fun `a request of a chat tells the scripts its kind and the channel`() {
        val hints = hints()

        hints.take(Frames.request(method = "POST", url = "$api/123/typing", body = ""))

        assertEquals(listOf("typing" to "123"), told)
    }

    @Test
    fun `nothing is looked at before the numbers are known or while no script asks`() {
        val frame = Frames.request(method = "POST", url = "$api/123/typing")

        hints(on = false).take(frame)
        hints().also { it.keys = null }.take(frame)

        assertTrue(told.isEmpty())
    }

    @Test
    fun `other calls of the core go by`() {
        val hints = hints()
        val keys = Frames.keys

        hints.take(Frames.request(url = "$api/123/typing", module = keys.module + 1))
        hints.take(Frames.request(url = "$api/123/typing", call = keys.request + 1))
        hints.take(Frames.frame(HostFrame.EVENT, keys.module, keys.request, null, ByteArray(0)))
        hints.take(ByteArray(3))
        hints.take(Frames.request(url = "https://discord.com/api/v9/users/@me"))

        assertTrue(told.isEmpty())
        assertFalse(hints.off)
    }

    @Test
    fun `what Phoenix repeats is told once, and every change is told`() {
        val hints = hints()
        fun typing(channel: String) = hints.take(Frames.request(url = "$api/$channel/typing"))
        fun read(channel: String) = hints.take(Frames.request(url = "$api/$channel/messages/9/ack"))

        typing("1")
        typing("1")
        typing("1")
        read("1")
        read("1")
        typing("1")
        typing("2")
        typing("1")

        assertEquals(listOf("typing" to "1", "read" to "1", "typing" to "1", "typing" to "2", "typing" to "1"), told)
    }

    @Test
    fun `the same is told again after a moment, as the user can have opened the chat anew`() {
        val hints = hints()
        fun load() = hints.take(Frames.request(method = "GET", url = "$api/1/messages?limit=50"))

        load()
        now += ChannelHints.REPEAT_MS - 1
        load()
        assertEquals(1, told.size)

        now += 1
        load()
        load()
        assertEquals(listOf("load" to "1", "load" to "1"), told)
    }

    @Test
    fun `a hint that the scripts could not get is told with the next request`() {
        val hints = hints()
        val frame = Frames.request(url = "$api/1/typing")

        reachable = false
        hints.take(frame)
        assertTrue(told.isEmpty())

        reachable = true
        hints.take(frame)
        assertEquals(listOf("typing" to "1"), told)
    }

    @Test
    fun `the headers and the body of a request are never needed`() {
        val hints = hints()

        // Headers of a shape that no reader of them would take
        hints.take(Frames.request(method = "GET", url = "$api/5/messages?limit=50", headers = WireValue.of(Frames.secret), body = ""))
        hints.take(Frames.request(method = "POST", url = "$api/6/messages", headers = WireValue.Arr(listOf(WireValue.of(1), WireValue.of(true))), body = "no json"))

        assertEquals(listOf("load" to "5", "send" to "6"), told)
    }

    @Test
    fun `arguments of another shape tell nothing and break nothing`() {
        val hints = hints()
        val keys = Frames.keys

        hints.take(Frames.frame(HostFrame.CALL, keys.module, keys.request, null, ByteArray(0)))
        hints.take(Frames.frame(HostFrame.CALL, keys.module, keys.request, WireValue.of("text"), ByteArray(0)))
        hints.take(Frames.frame(HostFrame.CALL, keys.module, keys.request, WireValue.Obj(listOf(keys.url to WireValue.of("$api/1/typing"))), ByteArray(0)))
        val number = WireValue.Obj(listOf(keys.method to WireValue.of("POST"), keys.url to WireValue.of(7)))
        hints.take(Frames.frame(HostFrame.CALL, keys.module, keys.request, number, ByteArray(0)))
        // The length says less than the record needs
        val cut = Frames.request(url = "$api/1/typing")
        val shorter = HostFrame.read(cut)!!.argsEnd - HostFrame.HEADER - 9
        cut[12] = shorter.toByte()
        cut[13] = (shorter shr 8).toByte()
        hints.take(cut)

        assertTrue(told.isEmpty())
        assertFalse(hints.off)
        assertTrue(lines.isEmpty())

        hints.take(Frames.request(url = "$api/1/typing"))
        assertEquals(listOf("typing" to "1"), told)
    }

    @Test
    fun `the log names the kinds and never a channel`() {
        val hints = hints()
        val channel = "4455667788"

        hints.take(Frames.request(method = "GET", url = "$api/$channel/messages"))
        hints.take(Frames.request(url = "$api/$channel/typing"))
        hints.take(Frames.request(url = "$api/$channel/messages"))
        hints.take(Frames.request(url = "$api/$channel/messages/321321321/ack"))
        hints.take(Frames.request(url = "$api/99/typing"))
        hints.take(Frames.request(method = "GET", url = "$api/98/messages"))

        assertEquals(4, lines.size)
        for (kind in listOf("load", "typing", "send", "read")) assertEquals(1, lines.count { "kind $kind)" in it }, kind)
        assertTrue(lines.none { line -> line.any(Char::isDigit) }, "A line has a number: $lines")
        assertTrue(lines.none { "discord.com" in it })
    }

    @Test
    fun `a failure turns the hints off for the run and says so without the address`() {
        val hints = ChannelHints(
            toScripts = { _, _ -> error("the scripts broke at https://discord.com/api/v9/channels/4455667788/typing") },
            info = { lines += it },
            warn = { lines += it },
            clock = { now },
        ).also {
            it.keys = Frames.keys
            it.on = true
        }

        hints.take(Frames.request(url = "$api/4455667788/typing"))
        hints.take(Frames.request(url = "$api/4455667788/typing"))

        assertTrue(hints.off)
        val line = assertNotNull(lines.singleOrNull())
        assertTrue("IllegalStateException" in line, line)
        assertFalse("4455667788" in line)
        assertFalse("discord.com" in line)
    }
}
