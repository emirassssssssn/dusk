package app.duskcord.xposed.phoenix.discord

import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class IncomingMessagesTest {
    /** What the core got, in order, and `dropped` for a message that it never got. */
    private val core = ArrayList<String>()
    private val timers = ArrayList<Pair<Long, () -> Unit>>()
    private val lines = ArrayList<String>()

    private val incoming = IncomingMessages(
        hand = { it() },
        later = { ms, work -> timers += ms to work },
        info = { lines += it },
        warn = { lines += it },
    ).apply { kinds = setOf("MESSAGE_DELETE", "MESSAGE_CREATE") }

    private inner class Way(private val name: String = "") : Delivery {
        override fun pass(body: ByteArray) {
            core += name + String(body)
        }

        override fun drop() {
            core += name + "dropped"
        }

        override fun add(body: ByteArray) {
            core += name + "added " + String(body)
        }
    }

    private fun message(kind: String, n: Int, data: String = """{"id":"$n"}""") = """{"t":"$kind","s":$n,"op":0,"d":$data}"""

    private fun take(text: String, way: Delivery = Way()) = incoming.take(GatewayFeed.kindOf(text.toByteArray()), text.toByteArray(), way)

    private fun ring() = timers.toList().also { timers.clear() }.forEach { it.second() }

    @Test
    fun `a message that no plugin has its hand on goes on at once`() {
        assertEquals(IncomingMessages.PASSES, take(message("MESSAGE_UPDATE", 1)))
        assertEquals(IncomingMessages.PASSES, take("""{"t":null,"s":null,"op":11,"d":null}"""))

        incoming.kinds = emptySet()
        assertEquals(IncomingMessages.PASSES, take(message("MESSAGE_DELETE", 2)))
        assertEquals(0, incoming.waiting)
        assertTrue(core.isEmpty(), "The caller passes these on")
    }

    @Test
    fun `a message waits for the scripts, and goes on, changes or stays away as they say`() {
        val first = take(message("MESSAGE_DELETE", 1))
        assertTrue(first > 0)
        assertTrue(core.isEmpty())
        incoming.answer(first, mapOf("action" to "pass"))
        assertEquals(listOf(message("MESSAGE_DELETE", 1)), core)

        incoming.answer(take(message("MESSAGE_DELETE", 2)), mapOf("action" to "drop"))
        assertEquals("dropped", core.last())

        incoming.answer(take(message("MESSAGE_CREATE", 3)), mapOf("action" to "change", "data" to """{"id":"3","content":"ş"}"""))
        assertEquals(message("MESSAGE_CREATE", 3, """{"id":"3","content":"ş"}"""), core.last())

        // An answer that Duskcord doesn't know lets it go as it came
        incoming.answer(take(message("MESSAGE_CREATE", 4)), null)
        assertEquals(message("MESSAGE_CREATE", 4), core.last())
        assertEquals(0, incoming.waiting)
    }

    @Test
    fun `what comes after a message that waits keeps its turn`() {
        val create = take(message("MESSAGE_CREATE", 1))
        assertEquals(0, take(message("MESSAGE_UPDATE", 2)), "It waits for its turn and for no script")
        assertEquals(0, take("""{"t":null,"s":null,"op":11,"d":null}"""))
        val delete = take(message("MESSAGE_DELETE", 3))
        assertEquals(0, take(message("TYPING_START", 4)))

        // The second answer comes first
        incoming.answer(delete, mapOf("action" to "drop"))
        assertTrue(core.isEmpty())
        assertEquals(5, incoming.waiting)

        incoming.answer(create, mapOf("action" to "pass"))
        assertEquals(
            listOf(
                message("MESSAGE_CREATE", 1),
                message("MESSAGE_UPDATE", 2),
                """{"t":null,"s":null,"op":11,"d":null}""",
                "dropped",
                message("TYPING_START", 4),
            ),
            core,
        )
        assertEquals(IncomingMessages.PASSES, take(message("TYPING_START", 5)), "Nothing waits anymore")
    }

    @Test
    fun `a message goes on by itself when the scripts say nothing`() {
        val id = take(message("MESSAGE_DELETE", 1))
        assertEquals(listOf(IncomingMessages.ANSWER_MS), timers.map { it.first })
        ring()
        assertEquals(listOf(message("MESSAGE_DELETE", 1)), core)

        // Too late
        incoming.answer(id, mapOf("action" to "drop"))
        assertEquals(1, core.size)
        assertFalse(incoming.off)
        assertEquals(1, lines.size)
    }

    @Test
    fun `nothing waits after the scripts lost some messages in a row, until they answer again`() {
        repeat(IncomingMessages.MAX_SILENT - 1) {
            take(message("MESSAGE_DELETE", it))
            ring()
        }
        // An answer in time starts the count anew
        incoming.answer(take(message("MESSAGE_DELETE", 7)), null)
        ring()
        assertFalse(incoming.off)

        val lost = List(IncomingMessages.MAX_SILENT) { n -> take(message("MESSAGE_DELETE", 10 + n)).also { ring() } }
        assertTrue(incoming.off)
        assertEquals(0, incoming.waiting)
        assertEquals(IncomingMessages.PASSES, take(message("MESSAGE_DELETE", 20)))
        assertEquals(IncomingMessages.MAX_SILENT * 2, core.size)
        // A plugin that tells something is there
        assertTrue(incoming.add("MESSAGE_DELETE", """{"id":"1"}"""))

        // The scripts were busy and answer now, too late for their messages
        incoming.answer(lost.first(), mapOf("action" to "drop"))
        assertFalse(incoming.off)
        assertEquals(IncomingMessages.MAX_SILENT * 2 + 1, core.size)
        incoming.answer(take(message("MESSAGE_DELETE", 21)), mapOf("action" to "drop"))
        assertEquals("dropped", core.last())

        // The log tells each of it once
        repeat(IncomingMessages.MAX_SILENT) { n -> take(message("MESSAGE_DELETE", 30 + n)).also { ring() } }
        incoming.answer(1, null)
        assertEquals(1, lines.count { "times in a row" in it })
        assertEquals(1, lines.count { "answer again, so" in it })
        assertEquals(1, lines.count { "went on as it came" in it })
    }

    @Test
    fun `messages that are lost at the same time count once`() {
        repeat(IncomingMessages.MAX_SILENT + 2) { take(message("MESSAGE_DELETE", it)) }
        ring()

        assertFalse(incoming.off, "The scripts were busy once")
        assertEquals(IncomingMessages.MAX_SILENT + 2, core.size)
        assertTrue(take(message("MESSAGE_DELETE", 10)) > 0)
    }

    @Test
    fun `too many messages that wait go on together`() {
        take(message("MESSAGE_DELETE", 1))
        repeat(IncomingMessages.MAX_WAITING) { take(message("TYPING_START", it)) }

        assertTrue(incoming.off)
        assertEquals(0, incoming.waiting)
        assertEquals(IncomingMessages.MAX_WAITING + 1, core.size)
        assertEquals(message("MESSAGE_DELETE", 1), core.first())
    }

    @Test
    fun `too many messages that wait are told once`() {
        val work = ArrayDeque<() -> Unit>()
        val slow = IncomingMessages(hand = { work += it }, later = { _, _ -> }, info = { lines += it }, warn = { lines += it })
            .apply { kinds = setOf("MESSAGE_DELETE") }
        fun take(text: String) = slow.take(GatewayFeed.kindOf(text.toByteArray()), text.toByteArray(), Way())

        val id = take(message("MESSAGE_DELETE", 1))
        repeat(IncomingMessages.MAX_WAITING + 20) { take(message("TYPING_START", it)) }
        assertTrue(slow.off && slow.busy)
        assertEquals(1, lines.size, "$lines")

        while (true) (work.removeFirstOrNull() ?: break)()
        assertFalse(slow.busy)
        assertEquals(IncomingMessages.MAX_WAITING + 21, core.size)
        slow.answer(id, null)
        assertFalse(slow.off)
    }

    @Test
    fun `messages that have their answer and wait for the worker don't count as too many`() {
        val work = ArrayDeque<() -> Unit>()
        val slow = IncomingMessages(hand = { work += it }, later = { _, _ -> }, info = { lines += it }, warn = { lines += it })
            .apply { kinds = setOf("MESSAGE_DELETE") }
        fun take(text: String) = slow.take(GatewayFeed.kindOf(text.toByteArray()), text.toByteArray(), Way())

        slow.answer(take(message("MESSAGE_DELETE", 1)), null)
        repeat(IncomingMessages.MAX_WAITING + 20) { take(message("TYPING_START", it)) }

        // No answer is to come that would end it again
        assertFalse(slow.off)
        while (true) (work.removeFirstOrNull() ?: break)()
        assertEquals(IncomingMessages.MAX_WAITING + 21, core.size)
        assertTrue(take(message("MESSAGE_DELETE", 2)) > 0)
    }

    @Test
    fun `everything goes on when the scripts stop`() {
        take(message("MESSAGE_DELETE", 1))
        take(message("TYPING_START", 2))
        incoming.letGo()

        assertEquals(listOf(message("MESSAGE_DELETE", 1), message("TYPING_START", 2)), core)
    }

    @Test
    fun `a plugin tells Phoenix something in the way of the gateway`() {
        assertFalse(incoming.add("MESSAGE_DELETE", """{"id":"1"}"""), "The gateway didn't say anything yet")

        take(message("TYPING_START", 41))
        assertTrue(incoming.add("MESSAGE_DELETE", """{"id":"1","channel_id":"5"}"""))
        // With the number of the last message, so the gateway's count stays what it was
        assertEquals(listOf("""added {"t":"MESSAGE_DELETE","s":41,"op":0,"d":{"id":"1","channel_id":"5"}}"""), core)

        assertFalse(incoming.add("READY", "{}"), "Only messages of a chat")
        assertFalse(incoming.add("MESSAGE_CREATE", "[1]"))
        assertFalse(incoming.add("MESSAGE_CREATE", """{"id":"1"},"op":1"""), "More than an object")
        assertFalse(incoming.add("MESSAGE_CREATE", """{"id":"1" """))
        assertEquals(1, core.size)
    }

    @Test
    fun `what a plugin tells comes after what waits, through the connection of the last message`() {
        take(message("TYPING_START", 1), Way("old "))
        val id = take(message("MESSAGE_DELETE", 2), Way("new "))
        assertTrue(incoming.add("MESSAGE_UPDATE", """{"id":"2"}"""))
        assertTrue(core.isEmpty())

        incoming.answer(id, mapOf("action" to "drop"))
        assertEquals(listOf("new dropped", """new added {"t":"MESSAGE_UPDATE","s":2,"op":0,"d":{"id":"2"}}"""), core)
    }

    @Test
    fun `a change that is no JSON lets the message go as it came`() {
        incoming.answer(take(message("MESSAGE_CREATE", 1)), mapOf("action" to "change", "data" to """{"id":"""))
        incoming.answer(take(message("MESSAGE_CREATE", 2)), mapOf("action" to "change"))

        assertEquals(listOf(message("MESSAGE_CREATE", 1), message("MESSAGE_CREATE", 2)), core)
    }

    @Test
    fun `a way to the core that fails doesn't keep the others waiting`() {
        val broken = object : Delivery {
            override fun pass(body: ByteArray) = throw IllegalStateException("with the text of a message")
            override fun drop() = Unit
            override fun add(body: ByteArray) = Unit
        }
        val id = take(message("MESSAGE_DELETE", 1), broken)
        take(message("TYPING_START", 2))
        incoming.answer(id, null)

        assertEquals(listOf(message("TYPING_START", 2)), core)
        assertTrue(lines.any { "IllegalStateException" in it })
        assertTrue(lines.none { "with the text" in it })
    }

    @Test
    fun `the log names kinds and nothing of a message`() {
        incoming.answer(take(message("MESSAGE_DELETE", 1234567)), mapOf("action" to "drop"))
        incoming.answer(take(message("MESSAGE_DELETE", 1234568)), mapOf("action" to "drop"))
        incoming.answer(take(message("MESSAGE_CREATE", 1234569)), mapOf("action" to "change", "data" to """{"content":"secret"}"""))
        incoming.add("MESSAGE_DELETE", """{"id":"1234567"}""")

        assertEquals(3, lines.size, "Each thing once")
        assertTrue(lines.none { "12345" in it || "secret" in it })
    }

    @Test
    fun `the order of the gateway holds while another thread hands messages on`() {
        val worker = Executors.newSingleThreadExecutor()
        val got = ArrayList<Int>()
        val done = CountDownLatch(1)
        val many = 20_000
        val way = object : Delivery {
            override fun pass(body: ByteArray) {
                val n = GatewayText.sequenceOf(body)!!.toInt()
                // The caller's thread and the worker never hand on at the same time
                synchronized(got) { got += n }
                if (n == many) done.countDown()
            }

            override fun drop() = Unit
            override fun add(body: ByteArray) = Unit
        }
        val busy = IncomingMessages({ worker.execute(it) }, { _, _ -> }, {}, {}).apply { kinds = setOf("MESSAGE_DELETE") }
        val asked = java.util.concurrent.LinkedBlockingQueue<Int>()
        val scripts = thread {
            while (true) {
                val id = asked.take()
                if (id == 0) break
                busy.answer(id, null)
            }
        }

        for (n in 1..many) {
            val body = message(if (n % 7 == 0) "MESSAGE_DELETE" else "TYPING_START", n).toByteArray()
            when (val id = busy.take(GatewayFeed.kindOf(body), body, way)) {
                IncomingMessages.PASSES -> way.pass(body)
                0 -> Unit
                else -> asked += id
            }
            // The scripts keep up, as a few hundred messages at most may wait
            while (busy.waiting > 200) Thread.yield()
        }

        assertTrue(done.await(30, TimeUnit.SECONDS))
        asked += 0
        scripts.join()
        worker.shutdown()
        assertFalse(busy.off)
        assertEquals((1..many).toList(), got)
    }

    @Test
    fun `the text of a message of the gateway changes only where its data is`() {
        val body = """{ "d" : {"id":"1","s":9} , "t":"MESSAGE_CREATE","s": 12,"op":0}""".toByteArray()

        assertEquals("""{ "d" : {"x":1} , "t":"MESSAGE_CREATE","s": 12,"op":0}""", String(GatewayText.with(body, """{"x":1}""")!!))
        assertEquals(12, GatewayText.sequenceOf(body))
        assertNull(GatewayText.with("""{"t":"X"}""".toByteArray(), "{}"))
        assertNull(GatewayText.with("no json".toByteArray(), "{}"))
        assertNull(GatewayText.sequenceOf("""{"t":"X","s":null}""".toByteArray()))
        assertNull(GatewayText.sequenceOf("""{"t":"X","s":""".toByteArray()))
        assertContentEquals("""{"t":"X","s":null,"op":0,"d":{}}""".toByteArray(), GatewayText.of("X", null, "{}"))
    }
}
