package app.duskcord.xposed.phoenix.discord

import app.duskcord.xposed.phoenix.wire.HostFrame
import app.duskcord.xposed.phoenix.wire.WireValue
import java.io.ByteArrayOutputStream
import java.util.zip.GZIPOutputStream
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class MessageRepliesTest {
    private val facts = MessageFacts()
    private val told = ArrayList<List<String>>()
    private val pages = ArrayList<Map<String, Any>>()
    private val lines = ArrayList<String>()
    private var reachable = true
    private var onTold: () -> Unit = {}

    private val replies = MessageReplies(
        facts = facts,
        toScripts = { kind, channel, text, page ->
            if (reachable) {
                told += listOf(kind, channel, text)
                pages += page
                onTold()
            }
            reachable
        },
        info = { lines += it },
        warn = { lines += it },
    ).apply {
        keys = Frames.keys
        event = Frames.names.number("@http")!!
    }

    private val list = "[" + Frames.message("900", "56", "7") + "," + Frames.message("901", "56", "8") + "]"

    private fun answer(id: Int, status: Int = 200, body: String = list) = replies.answered(intArrayOf(id, status), body.toByteArray())

    @Test
    fun `the reply of a request for messages tells the messages`() {
        replies.asked(Frames.load("56", id = 11))
        answer(11)

        assertEquals(7L, facts.of(900)?.author)
        assertEquals(8L, facts.of(901)?.author)
        assertEquals(1, replies.read)
        assertTrue(told.isEmpty(), "The scripts didn't ask")
    }

    @Test
    fun `the scripts get the reply as it came once they ask`() {
        replies.want(true)
        replies.asked(Frames.load("56", id = 11, query = "?around=900&limit=50"))
        answer(11)

        assertEquals(listOf(listOf("load", "56", list)), told)
        assertEquals(mapOf<String, Any>("around" to "900", "limit" to 50.0), pages.single())
    }

    private fun load(channel: String, id: Int, body: String = "[" + Frames.message("$id", channel, "7") + "]") {
        replies.asked(Frames.load(channel, id))
        answer(id, body = body)
    }

    @Test
    fun `replies from before the scripts ran reach them first and once`() {
        load("56", id = 11)
        load("57", id = 12)
        assertTrue(told.isEmpty())

        replies.want(true)
        assertEquals(listOf("56", "57"), told.map { it[1] })
        assertTrue(replies.wanted)

        // What the layer says again changes nothing
        replies.want(true)
        load("58", id = 13)
        assertEquals(listOf("56", "57", "58"), told.map { it[1] })
        assertEquals(1, lines.count { "from 2 replies" in it }, "$lines")
    }

    @Test
    fun `a reply that comes while the scripts get the ones from before comes after them`() {
        load("56", id = 11)
        var order: List<String> = emptyList()
        onTold = {
            if (told.size == 1) load("57", id = 12)
            order = told.map { it[1] }
        }

        replies.want(true)

        assertEquals(listOf("56", "57"), order)
        assertEquals(2, told.size)
    }

    @Test
    fun `only a few replies wait for the scripts`() {
        repeat(MessageReplies.MAX_EARLY + 3) { n -> load("${100 + n}", id = 20 + n) }

        replies.want(true)

        assertEquals(List(MessageReplies.MAX_EARLY) { n -> "${100 + n}" }, told.map { it[1] })
    }

    @Test
    fun `replies that are too long together don't wait for the scripts`() {
        val long = "[" + Frames.message("900", "56", "7") + """,{"id":"1","content":"${"x".repeat(MessageReplies.MAX_EARLY_SIZE)}"}]"""
        load("56", id = 11, body = long)
        load("57", id = 12)

        replies.want(true)

        assertEquals(listOf("57"), told.map { it[1] })
    }

    @Test
    fun `no reply waits for scripts that never run`() {
        load("56", id = 11)
        replies.forget()
        load("57", id = 12)

        replies.want(true)
        assertTrue(told.isEmpty())
        load("58", id = 13)
        assertEquals(listOf("58"), told.map { it[1] })
    }

    @Test
    fun `scripts that want no messages anymore get none, and none waits for them`() {
        replies.want(true)
        replies.want(false)
        load("56", id = 11)

        replies.want(true)

        assertTrue(told.isEmpty())
    }

    @Test
    fun `the scripts get which page Phoenix asked for, and nothing else of the address`() {
        replies.want(true)
        fun page(query: String): Map<String, Any> {
            replies.asked(Frames.load("56", id = 11, query = query))
            answer(11)
            return pages.last()
        }

        assertEquals(mapOf<String, Any>("limit" to 50.0, "before" to "123456789012345678"), page("?limit=50&before=123456789012345678"))
        assertEquals(mapOf<String, Any>("after" to "900"), page("?after=900"))
        assertEquals(emptyMap(), page(""))
        assertEquals(emptyMap(), page("?limit=fifty&before=&after=12x&unafter=5&secret=77"))
    }

    @Test
    fun `the reply of a message that was sent tells that message and the user`() {
        replies.want(true)
        val sent = Frames.message("950", "123", "7")
        replies.asked(Frames.request(id = 12))
        answer(12, body = sent)

        assertEquals(7L, facts.of(950)?.author)
        assertEquals(7L, facts.me)
        assertEquals(listOf(listOf("send", "123", sent)), told)
        assertEquals(emptyMap(), pages.single())
    }

    @Test
    fun `a reply tells its request by the number, in either place`() {
        replies.asked(Frames.load("56", id = 11))
        replies.asked(Frames.load("57", id = 12))
        replies.want(true)

        // The status first, as another Discord could write it
        replies.answered(intArrayOf(200, 12), list.toByteArray())
        assertEquals("57", told.single()[1])

        replies.answered(intArrayOf(11, 200), list.toByteArray())
        assertEquals("56", told.last()[1])

        // Each request has one reply
        replies.answered(intArrayOf(11, 200), list.toByteArray())
        assertEquals(2, told.size)
    }

    @Test
    fun `a request with the number 200 is not taken for a status`() {
        replies.want(true)
        replies.asked(Frames.load("56", id = 200))

        // Another request failed with a status that is no number of a request that waits
        replies.answered(intArrayOf(31, 404), "{}".toByteArray())
        assertTrue(told.isEmpty())
        // A reply of a request that nobody remembered, with the status 200
        replies.answered(intArrayOf(31, 200), list.toByteArray())
        assertTrue(told.isEmpty())

        replies.answered(intArrayOf(200, 200), list.toByteArray())
        assertEquals("56", told.single()[1])
    }

    @Test
    fun `replies of other requests, and replies that Discord refused, go by`() {
        replies.want(true)
        replies.asked(Frames.request(method = "GET", url = "https://discord.com/api/v9/users/@me/guilds", body = "", id = 11))
        replies.asked(Frames.request(url = "https://discord.com/api/v9/channels/56/typing", body = "", id = 12))
        replies.asked(Frames.request(method = "PATCH", url = "https://discord.com/api/v9/channels/56/messages/900", id = 13))
        replies.asked(Frames.load("56", id = 14))
        for (id in 11..13) answer(id)
        answer(14, status = 403, body = """{"message":"Missing Access","code":50001}""")
        answer(14, status = 0)
        answer(99)

        assertEquals(0, facts.size)
        assertTrue(told.isEmpty())
        assertEquals(0, replies.read)
        assertFalse(replies.off)
    }

    @Test
    fun `a reply that is no list of messages tells nothing`() {
        replies.want(true)
        for ((id, body) in listOf(11 to "", 12 to "<html>", 13 to "[]", 14 to """{"retry_after":1.5}""")) {
            replies.asked(Frames.load("56", id = id))
            answer(id, body = body)
        }
        replies.asked(Frames.load("56", id = 15))
        replies.answered(intArrayOf(15, 200), byteArrayOf(0x1f, 0x8b.toByte(), 8, 0, 1, 2, 3))

        assertEquals(0, facts.size)
        assertTrue(told.isEmpty())
        assertFalse(replies.off)
    }

    private fun zipped(bytes: ByteArray) = ByteArrayOutputStream().also { out -> GZIPOutputStream(out).use { it.write(bytes) } }.toByteArray()

    @Test
    fun `a reply that came packed is unpacked for Duskcord, and stays packed for Phoenix`() {
        replies.want(true)
        replies.asked(Frames.load("56", id = 11))
        val packed = zipped(list.toByteArray())
        val before = packed.copyOf()

        replies.answered(intArrayOf(11, 200), packed)

        assertEquals(7L, facts.of(900)?.author)
        assertEquals(listOf(listOf("load", "56", list)), told)
        assertTrue(before.contentEquals(packed))
    }

    @Test
    fun `a reply that Duskcord can't unpack gets one note`() {
        replies.asked(Frames.load("56", id = 11))
        replies.asked(Frames.load("56", id = 12))
        replies.asked(Frames.load("56", id = 13))

        replies.answered(intArrayOf(11, 200), byteArrayOf(0x28, 0xB5.toByte(), 0x2F, 0xFD.toByte(), 1, 2, 3))
        replies.answered(intArrayOf(12, 200), zipped(list.toByteArray()).copyOf(30))
        assertEquals(1, lines.count { "packed" in it })
        assertEquals(0, facts.size)

        // The next one may come plain
        answer(13)
        assertEquals(2, facts.size)
    }

    @Test
    fun `a small reply that unpacks to far too much goes by`() {
        replies.asked(Frames.load("56", id = 11))
        val big = ByteArray(MessageReplies.MAX_BYTES + 1) { ' '.code.toByte() }
        list.toByteArray().copyInto(big)

        replies.answered(intArrayOf(11, 200), zipped(big))

        assertEquals(0, facts.size)
    }

    @Test
    fun `a reply that is far too big goes by`() {
        replies.want(true)
        replies.asked(Frames.load("56", id = 11))
        val big = ByteArray(MessageReplies.MAX_BYTES + 1) { ' '.code.toByte() }
        list.toByteArray().copyInto(big)

        replies.answered(intArrayOf(11, 200), big)

        assertEquals(0, facts.size)
        assertTrue(told.isEmpty())
    }

    @Test
    fun `nothing is read before the numbers of this Discord are known`() {
        val blind = MessageReplies(facts, { _, _, _, _ -> error("Nothing goes to the scripts") }, { lines += it }, { lines += it })
        assertFalse(blind.on)

        blind.asked(Frames.load("56", id = 11))
        blind.answered(intArrayOf(11, 200), list.toByteArray())

        // The event is known, but no field tells the number of a request
        blind.event = 5
        blind.keys = RequestKeys(Frames.keys.module, Frames.keys.request, Frames.keys.method, Frames.keys.url, Frames.keys.headers)
        assertFalse(blind.on)
        blind.asked(Frames.load("56", id = 11))
        blind.answered(intArrayOf(11, 200), list.toByteArray())

        assertEquals(0, facts.size)
        assertTrue(lines.isEmpty())
    }

    @Test
    fun `a request without a number is not remembered`() {
        val args = WireValue.Obj(
            listOf(
                Frames.keys.method to WireValue.of("GET"),
                Frames.keys.url to WireValue.of("https://discord.com/api/v9/channels/56/messages"),
                Frames.keys.headers to Frames.headers(),
                // A number that is a text tells nothing
                Frames.ID to WireValue.of("11"),
            ),
        )
        replies.asked(Frames.frame(HostFrame.CALL, Frames.keys.module, Frames.keys.request, args, ByteArray(0)))
        answer(11)

        assertEquals(0, facts.size)
        assertFalse(replies.off)
    }

    @Test
    fun `an event of another shape turns the replies off with one note`() {
        replies.asked(Frames.load("56", id = 11))

        replies.answered(intArrayOf(11, 200, 3), list.toByteArray())
        replies.answered(null, list.toByteArray())
        replies.answered(intArrayOf(11, 200), list.toByteArray())

        assertTrue(replies.off)
        assertFalse(replies.on)
        assertEquals(0, facts.size)
        assertEquals(1, lines.count { "another way" in it })
    }

    @Test
    fun `scripts that can't be reached change nothing for the rules`() {
        replies.want(true)
        reachable = false
        replies.asked(Frames.load("56", id = 11))
        answer(11)

        assertEquals(7L, facts.of(900)?.author)
        assertFalse(replies.off)
    }

    @Test
    fun `only so many requests wait for their reply`() {
        for (id in 1..80) replies.asked(Frames.load("56", id = id))
        replies.want(true)

        answer(3)
        assertTrue(told.isEmpty(), "The oldest requests were forgotten")
        answer(80)
        assertEquals(1, told.size)
    }

    @Test
    fun `the log says that messages came by and nothing of them`() {
        replies.want(true)
        replies.asked(Frames.load("56", id = 11))
        answer(11)
        replies.asked(Frames.load("56", id = 12))
        answer(12)

        assertEquals(1, lines.size, "One note for the first reply")
        val line = lines.single()
        assertTrue("first messages" in line)
        assertFalse(Frames.TEXT in line)
        assertFalse(line.any { it.isDigit() }, "No id and no count of a chat")
        assertFalse("http" in line)
        assertFalse(Frames.secret in line)
    }

    @Test
    fun `a failure turns the replies off and says no more than its kind`() {
        val broken = MessageReplies(facts, { _, _, _, _ -> throw IllegalStateException("secret text of a message") }, { lines += it }, { lines += it })
        broken.keys = Frames.keys
        broken.event = 5
        broken.want(true)
        broken.asked(Frames.load("56", id = 11))

        broken.answered(intArrayOf(11, 200), list.toByteArray())

        assertTrue(broken.off)
        val line = lines.last()
        assertTrue("IllegalStateException" in line)
        assertFalse("secret text" in line)
        // What the rules need was read before the scripts failed
        assertEquals(7L, facts.of(900)?.author)
        assertNull(facts.of(999))
    }
}
