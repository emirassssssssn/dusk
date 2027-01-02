package app.duskcord.xposed.phoenix.discord

import app.duskcord.xposed.phoenix.wire.HostFrame
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

class OutgoingMessagesTest {
    private class Asked(val id: Int, val edit: Boolean, val channel: String, val message: String?, val fields: Map<String, Any?>)

    private val asked = ArrayList<Asked>()
    private val released = ArrayList<ByteArray>()

    /** The core that each message of [released] leaves for. */
    private val cores = ArrayList<Any?>()
    private val timers = ArrayList<Pair<Long, () -> Unit>>()
    private val lines = ArrayList<String>()
    private var reachable = true

    private val outgoing = OutgoingMessages(
        toScripts = { id, edit, channel, message, fields ->
            if (reachable) asked += Asked(id, edit, channel, message, fields)
            reachable
        },
        release = { frame, from ->
            released += frame
            cores += from
        },
        later = { ms, work -> timers += ms to work },
        info = { lines += it },
        warn = { lines += it },
    ).apply {
        keys = Frames.keys
        wantsSent = true
        wantsEdits = true
    }

    /** Lets the time pass for the timers that wait this long. */
    private fun ring(ms: Long) = timers.filter { it.first == ms }.also { timers.removeAll(it) }.forEach { it.second() }

    private fun url(frame: ByteArray) = RequestArgs.read(frame, HostFrame.read(frame)!!, Frames.keys)!!.url

    @Test
    fun `a message waits for the scripts, which get its text and its channel`() {
        val frame = Frames.request()

        assertTrue(outgoing.take(frame))

        val message = asked.single()
        assertFalse(message.edit)
        assertEquals("123", message.channel)
        assertNull(message.message)
        assertEquals("hello", message.fields["content"])
        assertEquals("99", message.fields["nonce"])
        assertEquals(1, outgoing.waiting)
        assertTrue(released.isEmpty())
        // Nothing of the headers
        assertFalse(message.fields.values.any { it == Frames.secret })
    }

    @Test
    fun `a message that the scripts leave alone leaves as the very frame that came`() {
        val frame = Frames.request()
        outgoing.take(frame)

        outgoing.send(asked.single().id, null, null)

        assertSame(frame, released.single())
        assertEquals(0, outgoing.waiting)
    }

    @Test
    fun `a message leaves with the text of the scripts`() {
        outgoing.take(Frames.request())

        outgoing.send(asked.single().id, "rolled 4", null)

        val out = released.single()
        assertEquals("""{"content":"rolled 4","nonce":"99","tts":false,"flags":0}""", Frames.body(out))
        assertEquals(Frames.SEND, url(out))
        assertTrue(Frames.contains(out, Frames.secret))
    }

    @Test
    fun `flags of the scripts come into the message`() {
        outgoing.take(Frames.request())

        outgoing.send(asked.single().id, "quiet", MessageBody.SILENT)

        assertEquals("""{"content":"quiet","nonce":"99","tts":false,"flags":4096}""", Frames.body(released.single()))
    }

    @Test
    fun `an edit goes to the scripts with the message it changes`() {
        val frame = Frames.request(method = "PATCH", url = Frames.SEND + "/456", body = """{"content":"fixed"}""")

        assertTrue(outgoing.take(frame))

        val edit = asked.single()
        assertTrue(edit.edit)
        assertEquals("123", edit.channel)
        assertEquals("456", edit.message)
        assertEquals("fixed", edit.fields["content"])
    }

    @Test
    fun `an edit without a text is none for the scripts`() {
        assertFalse(outgoing.take(Frames.request(method = "PATCH", url = Frames.SEND + "/456", body = """{"flags":4}""")))
        assertTrue(asked.isEmpty())
    }

    @Test
    fun `other calls and other requests go by`() {
        val passing = listOf(
            Frames.request(method = "GET"),
            Frames.request(url = Frames.SEND + "?limit=50", method = "GET"),
            Frames.request(url = "https://discord.com/api/v9/channels/123/typing"),
            Frames.request(url = "https://discord.com/api/v9/channels/123/messages/456"),
            Frames.request(method = "PATCH"),
            Frames.request(url = "https://discord.com/api/v9/channels/123/messages/456/reactions/x/@me", method = "PUT"),
            Frames.request(url = "http://discord.com/api/v9/channels/123/messages"),
            Frames.request(url = "https://example.com/channels/123/messages"),
            Frames.request(body = "--boundary\r\nContent-Disposition: form-data"),
            Frames.request(headers = Frames.headers("content-encoding" to "gzip")),
            Frames.request(call = Frames.names.number("Networking.cancel")!!),
            Frames.request(module = Frames.names.number("Timing")!!),
            ByteArray(64),
            ByteArray(3),
        )

        for (frame in passing) assertFalse(outgoing.take(frame))
        assertTrue(asked.isEmpty())
        assertTrue(released.isEmpty())
    }

    @Test
    fun `nothing waits while no script wants messages or the numbers are unknown`() {
        outgoing.wantsSent = false
        assertFalse(outgoing.take(Frames.request()))
        assertTrue(outgoing.take(Frames.request(method = "PATCH", url = Frames.SEND + "/1", body = """{"content":"x"}""")))

        outgoing.wantsSent = true
        outgoing.wantsEdits = false
        assertFalse(outgoing.take(Frames.request(method = "PATCH", url = Frames.SEND + "/1", body = """{"content":"x"}""")))

        outgoing.keys = null
        assertFalse(outgoing.take(Frames.request()))
    }

    @Test
    fun `a message goes by when the scripts can't get it`() {
        reachable = false

        assertFalse(outgoing.take(Frames.request()))
        assertEquals(0, outgoing.waiting)
        assertTrue(timers.isEmpty())
    }

    @Test
    fun `a message that a script keeps back fails for Phoenix, without the sign-in`() {
        outgoing.take(Frames.request())

        outgoing.keep(asked.single().id)

        val out = released.single()
        assertEquals(RequestArgs.NOWHERE, url(out))
        assertFalse(Frames.contains(out, Frames.secret))
        assertFalse(Frames.contains(out, "hello"))
    }

    @Test
    fun `Phoenix tries a kept message again, and it fails again without a second question`() {
        outgoing.take(Frames.request())
        outgoing.keep(asked.single().id)
        released.clear()

        assertTrue(outgoing.take(Frames.request()))

        assertEquals(1, asked.size)
        assertEquals(RequestArgs.NOWHERE, url(released.single()))
        // Another message is asked about
        assertTrue(outgoing.take(Frames.request(body = """{"content":"other","nonce":"100"}""")))
        assertEquals(2, asked.size)
    }

    @Test
    fun `scripts that say nothing lose the message, which leaves as it came`() {
        val frame = Frames.request()
        outgoing.take(frame)

        ring(OutgoingMessages.ANSWER_MS)

        assertSame(frame, released.single())
        assertEquals(0, outgoing.waiting)
        assertFalse(outgoing.off)
        // A late answer changes nothing
        outgoing.send(asked.single().id, "late", null)
        assertEquals(1, released.size)
    }

    @Test
    fun `an answer in time stops the clock`() {
        outgoing.take(Frames.request())
        outgoing.send(asked.single().id, "x", null)

        ring(OutgoingMessages.ANSWER_MS)

        assertEquals(1, released.size)
        assertFalse(lines.any { "didn't answer" in it })
    }

    private fun lose(n: Int) {
        assertTrue(outgoing.take(Frames.request(body = """{"content":"m","nonce":"$n"}""")))
        ring(OutgoingMessages.ANSWER_MS)
    }

    @Test
    fun `after three lost messages in a row the scripts get no more until they answer`() {
        repeat(OutgoingMessages.MAX_SILENT, ::lose)
        assertTrue(outgoing.off)
        assertFalse(outgoing.take(Frames.request()))
        assertEquals(OutgoingMessages.MAX_SILENT, released.size)

        // The scripts were busy and answer now, too late for their messages
        outgoing.send(asked.first().id, "late", null)
        assertFalse(outgoing.off)
        assertEquals(OutgoingMessages.MAX_SILENT, released.size)
        assertTrue(outgoing.take(Frames.request(body = """{"content":"m","nonce":"50"}""")))
        outgoing.send(asked.last().id, null, null)
        assertEquals(1, lines.count { "answer again, so" in it })
    }

    @Test
    fun `slow answers now and then don't add up`() {
        repeat(OutgoingMessages.MAX_SILENT * 2) { n ->
            lose(n)
            assertTrue(outgoing.take(Frames.request(body = """{"content":"m","nonce":"1$n"}""")))
            outgoing.send(asked.last().id, null, null)
        }
        assertFalse(outgoing.off)
        assertEquals(1, lines.count { "didn't answer" in it }, "$lines")
    }

    @Test
    fun `messages that are lost at the same time count once`() {
        repeat(OutgoingMessages.MAX_SILENT + 1) { n ->
            assertTrue(outgoing.take(Frames.request(body = """{"content":"m","nonce":"$n"}""")))
        }
        ring(OutgoingMessages.ANSWER_MS)

        assertEquals(OutgoingMessages.MAX_SILENT + 1, released.size)
        assertFalse(outgoing.off)
    }

    @Test
    fun `a script that asks the user gets time, and a yes sends the message`() {
        val frame = Frames.request()
        outgoing.take(frame)
        val id = asked.single().id

        outgoing.wait(id)
        ring(OutgoingMessages.ANSWER_MS)
        assertTrue(released.isEmpty())

        outgoing.send(id, null, null)
        assertSame(frame, released.single())
        ring(OutgoingMessages.ASKING_MS)
        assertEquals(1, released.size)
    }

    @Test
    fun `a question that the user never answers keeps the message back`() {
        outgoing.take(Frames.request())
        outgoing.wait(asked.single().id)

        ring(OutgoingMessages.ASKING_MS)

        assertEquals(RequestArgs.NOWHERE, url(released.single()))
        assertFalse(outgoing.off)
    }

    private fun message(nonce: Any) = Frames.request(body = """{"content":"m","nonce":"$nonce"}""")

    @Test
    fun `messages that wait leave as they came and in their order when the scripts stop`() {
        // Some came and went before, as the order of a few first numbers would hold in any list
        repeat(14) { n ->
            outgoing.take(message(n))
            outgoing.send(asked.last().id, null, null)
        }
        released.clear()
        val frames = (20..25).map(::message).onEach { assertTrue(outgoing.take(it)) }

        outgoing.letGo()

        assertEquals(frames, released.toList())
        assertEquals(0, outgoing.waiting)
    }

    @Test
    fun `a message that a script asks the user about stays back when the scripts stop`() {
        outgoing.take(message(1))
        outgoing.take(message(2))
        outgoing.wait(asked[0].id)

        outgoing.letGo()

        assertEquals(listOf(RequestArgs.NOWHERE, Frames.SEND), released.map(::url))
        // A yes that comes now finds nothing to send
        outgoing.send(asked[0].id, null, null)
        assertEquals(2, released.size)
    }

    @Test
    fun `a message that was kept back stays back whatever the scripts do`() {
        outgoing.take(message(1))
        outgoing.keep(asked.single().id)

        // The scripts don't want messages anymore, and then they are lost for them
        outgoing.wantsSent = false
        outgoing.wantsEdits = false
        assertTrue(outgoing.take(message(1)))
        assertFalse(outgoing.take(message(2)), "Nobody kept this one back")
        outgoing.wantsSent = true
        repeat(OutgoingMessages.MAX_SILENT) { n -> lose(n + 10) }
        assertTrue(outgoing.off)
        released.clear()

        assertTrue(outgoing.take(message(1)))
        assertEquals(RequestArgs.NOWHERE, url(released.single()))
        assertEquals(1, asked.count { it.fields["nonce"] == "1" }, "The scripts aren't asked twice")
        assertFalse(outgoing.take(Frames.request(method = "PATCH", url = Frames.SEND + "/1", body = """{"content":"m"}""")))
    }

    @Test
    fun `a message leaves for the core that it came from, whichever way it leaves`() {
        fun take(nonce: Int, core: String) = assertTrue(outgoing.take(message(nonce), core))
        take(1, "as it came")
        outgoing.send(asked.last().id, null, null)
        take(2, "changed")
        outgoing.send(asked.last().id, "other", null)
        take(3, "kept")
        outgoing.keep(asked.last().id)
        take(3, "tried again")
        take(4, "lost")
        ring(OutgoingMessages.ANSWER_MS)
        take(5, "let go")
        outgoing.letGo()

        assertEquals(listOf<Any?>("as it came", "changed", "kept", "tried again", "lost", "let go"), cores.toList())
    }

    @Test
    fun `a message that left while the scripts were told of it doesn't leave twice`() {
        val frame = message(1)
        lateinit var stopping: OutgoingMessages
        stopping = OutgoingMessages(
            // The scripts end right now: everything that waits leaves, and then they can't get the message
            toScripts = { _, _, _, _, _ ->
                stopping.letGo()
                false
            },
            release = { left, _ -> released += left },
            later = { _, _ -> },
            info = {},
            warn = {},
        ).apply {
            keys = Frames.keys
            wantsSent = true
        }

        assertTrue(stopping.take(frame), "The caller must not send it as well")
        assertSame(frame, released.single())
    }

    @Test
    fun `no more than a few messages wait at once`() {
        repeat(OutgoingMessages.MAX_HELD) { n -> assertTrue(outgoing.take(Frames.request(body = """{"content":"m","nonce":"$n"}"""))) }

        assertFalse(outgoing.take(Frames.request(body = """{"content":"one more","nonce":"x"}""")))
    }

    @Test
    fun `the log lines hold nothing of a message`() {
        outgoing.take(Frames.request())
        outgoing.send(asked[0].id, "changed text", null)
        outgoing.take(Frames.request(body = """{"content":"second secret","nonce":"5"}"""))
        outgoing.keep(asked[1].id)
        outgoing.take(Frames.request(body = """{"content":"third","nonce":"6"}"""))
        ring(OutgoingMessages.ANSWER_MS)

        assertNotNull(lines.firstOrNull())
        val all = lines.joinToString("\n")
        for (private in listOf("hello", "changed text", "second secret", "third", Frames.secret, "123", "99")) {
            assertFalse(private in all, private)
        }
    }

    @Test
    fun `tells a message from an edit by the method and the address`() {
        assertNull(MessageTarget.of("POST", "https://discord.com/api/v9/channels/1/messages/2"))
        assertNull(MessageTarget.of("PATCH", "https://discord.com/api/v9/channels/1/messages"))
        assertNull(MessageTarget.of("DELETE", "https://discord.com/api/v9/channels/1/messages/2"))
        assertNull(MessageTarget.of("POST", "https://discord.com/api/v9/channels/abc/messages"))
        assertNull(MessageTarget.of("POST", "https://discord.com/api/v9/guilds/1/channels/1/messages"))
        assertNull(MessageTarget.of("POST", "https://discord.com/api/v9/channels/1/messages" + "?".padEnd(400, 'x')))

        val sent = assertNotNull(MessageTarget.of("POST", "https://canary.discord.com/api/v10/channels/1/messages?x=1"))
        assertEquals("1", sent.channel)
        assertFalse(sent.edit)
        val edit = assertNotNull(MessageTarget.of("PATCH", "https://discord.com/api/v9/channels/1/messages/2"))
        assertEquals("2", edit.message)
    }
}
