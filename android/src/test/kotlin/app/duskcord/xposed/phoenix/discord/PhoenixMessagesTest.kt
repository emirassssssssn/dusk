package app.duskcord.xposed.phoenix.discord

import app.duskcord.xposed.phoenix.wire.HostNames
import java.io.File
import java.nio.file.Files
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertSame
import kotlin.test.assertTrue

class PhoenixMessagesTest {
    private val dir: File = Files.createTempDirectory("messages").toFile()
    private val ends = HashMap<Int, Boolean?>()
    private val calls = ArrayList<Pair<String, List<Any?>>>()
    private val released = ArrayList<ByteArray>()
    private val timers = ArrayList<Pair<Long, () -> Unit>>()
    private val lines = ArrayList<String>()
    private var now = 0L
    private var reachable = true

    private fun guard(pid: Int = 1) = MessagesGuard(dir, "1.0.0", pid) { ends[it] }

    private fun messages() = PhoenixMessages(
        info = { lines += it },
        warn = { lines += it },
        clock = { now },
        release = { released += it },
        later = { ms, work -> timers += ms to work },
        work = { it() },
    )

    private fun started(guard: MessagesGuard = guard().also { it.start() }, names: HostNames = Frames.names) = messages().apply {
        start(names, guard) { method, args ->
            check(reachable) { "The scripts don't run" }
            calls += method to args
            true
        }
        wants(mapOf("sent" to true, "edits" to true, "events" to true))
    }

    private val event = Frames.names.number("@ws")!!

    private fun created(n: Int = 1) = """{"t":"MESSAGE_CREATE","s":$n,"op":0,"d":{"id":"$n"}}""".toByteArray()

    @AfterTest
    fun clean() {
        dir.deleteRecursively()
    }

    @Test
    fun `nothing is taken before the start`() {
        val messages = messages()

        assertFalse(messages.takesCalls)
        assertFalse(messages.takesEvents)
        assertFalse(messages.call(Frames.request()))
        messages.event(event, created())
        assertTrue(calls.isEmpty())
    }

    @Test
    fun `nothing is taken until the scripts want it`() {
        val messages = started()
        assertEquals(mapOf("messages" to true, "events" to true), messages.wants(null))

        assertFalse(messages.takesCalls)
        assertFalse(messages.call(Frames.request()))
        // Only the gateway's first message is looked at, and kept
        assertTrue(messages.takesEvents)
        messages.event(event, created())
        assertTrue(calls.isEmpty())

        messages.wants(mapOf("sent" to true))
        assertTrue(messages.takesCalls)
        messages.event(event, created())
        assertTrue(calls.isEmpty())
    }

    @Test
    fun `a message goes to the layer and leaves with its answer`() {
        val messages = started()

        assertTrue(messages.call(Frames.request()))

        val (method, args) = calls.single()
        assertEquals("outgoing", method)
        assertEquals(listOf<Any?>(1.0, false, "123", null), args.take(4))
        assertEquals("hello", (args[4] as Map<*, *>)["content"])

        messages.answer(1, mapOf("action" to "send", "content" to "changed", "flags" to 4096.0))
        assertEquals("""{"content":"changed","nonce":"99","tts":false,"flags":4096}""", Frames.body(released.single()))
    }

    @Test
    fun `the answers of the layer keep a message, let it wait or let it go`() {
        val messages = started()
        val frame = Frames.request()

        messages.call(frame)
        messages.answer(1, mapOf("action" to "keep"))
        assertFalse(Frames.contains(released.single(), Frames.secret))

        messages.call(Frames.request(body = """{"content":"b","nonce":"2"}"""))
        messages.answer(2, mapOf("action" to "wait"))
        timers.filter { it.first == OutgoingMessages.ANSWER_MS }.forEach { it.second() }
        assertEquals(1, released.size)

        // An answer that Duskcord doesn't know lets the message go as it came
        val third = Frames.request(body = """{"content":"c","nonce":"3"}""")
        messages.call(third)
        messages.answer(3, mapOf("action" to "something new"))
        assertSame(third, released.last())
        messages.answer(99, null)
    }

    @Test
    fun `a message of the gateway goes to the layer, and other events go by`() {
        val messages = started()

        messages.event(event, created())
        messages.event(event + 1, created(2))
        messages.event(Frames.names.number("@http")!!, created(3))

        assertEquals(listOf("event" to listOf<Any?>("MESSAGE_CREATE", String(created()))), calls)
    }

    @Test
    fun `the gateway's first message goes to the layer in three parts`() {
        val messages = started()

        messages.event(event, """{"t":"READY","s":1,"op":0,"d":{"user":{"id":"1","username":"dusk"},"guilds":[{"id":"10"}],"private_channels":[]}}""".toByteArray())

        val (method, args) = calls.single()
        assertEquals("ready", method)
        assertEquals(mapOf<String, Any?>("id" to "1", "username" to "dusk"), args[0])
        assertEquals(listOf(mapOf("id" to "10", "name" to null, "member_count" to null)), args[1])
        assertEquals(emptyList<Any?>(), args[2])
    }

    @Test
    fun `the gateway's first message is kept until the scripts ask for events`() {
        val messages = messages().apply {
            start(Frames.names, guard().also { it.start() }) { method, args ->
                calls += method to args
                true
            }
        }
        assertTrue(messages.takesEvents)

        messages.event(event, """{"t":"READY","s":1,"op":0,"d":{"user":{"id":"1"},"guilds":[],"private_channels":[]}}""".toByteArray())
        messages.event(event, created())
        assertTrue(calls.isEmpty())

        messages.wants(mapOf("events" to true))
        assertEquals("ready", calls.single().first)
    }

    @Test
    fun `a Discord with other names gets what it has`() {
        val noRequests = started(names = HostNames(listOf("@ws", "id")))
        assertEquals(mapOf("messages" to false, "events" to true), noRequests.wants(mapOf("sent" to true, "events" to true)))
        assertFalse(noRequests.call(Frames.request()))
        noRequests.event(0, created())
        assertEquals(1, calls.size)

        val noGateway = started(names = HostNames(listOf("-", "Networking", "", "", "Networking.request", "", "", "id", "method", "url", "headers")))
        assertEquals(mapOf("messages" to true, "events" to false), noGateway.wants(mapOf("sent" to true, "events" to true)))
        noGateway.event(-1, created())
        assertEquals(1, calls.size)
        assertTrue(lines.any { "another way" in it })
    }

    @Test
    fun `scripts that can't be reached get nothing, and messages go by`() {
        val messages = started()
        reachable = false

        assertFalse(messages.call(Frames.request()))
        messages.event(event, created())
        assertTrue(calls.isEmpty())
        assertTrue(released.isEmpty())
    }

    @Test
    fun `a stop lets the messages that wait go and takes nothing more`() {
        val messages = started()
        val frame = Frames.request()
        messages.call(frame)

        messages.stop()

        assertSame(frame, released.single())
        assertTrue(messages.stopped)
        assertFalse(messages.takesCalls)
        assertFalse(messages.takesEvents)
        assertFalse(messages.call(Frames.request()))
        assertEquals(mapOf("messages" to false, "events" to false), messages.wants(mapOf("sent" to true, "events" to true)))
        assertFalse(messages.takesCalls)
    }

    @Test
    fun `a crash while messages first go to the scripts turns that off`() {
        val messages = started()
        messages.event(event, created())
        assertTrue(File(dir, MessagesGuard.TRIAL_FILE).exists())

        ends[1] = true
        assertEquals(MessagesGuard.Start.TURNED_OFF, guard(2).start())
        assertEquals(MessagesGuard.Start.OFF, guard(3).start())
    }

    @Test
    fun `messages that went well for a while are trusted`() {
        val guard = guard().also { it.start() }
        val messages = started(guard)

        repeat(PhoenixMessages.TRIAL_USES) { messages.event(event, created(it)) }
        assertFalse(guard.proven)

        now = PhoenixMessages.TRIAL_MS
        messages.event(event, created(50))
        assertTrue(guard.proven)
        assertFalse(File(dir, MessagesGuard.TRIAL_FILE).exists())

        // A crash for another reason changes nothing then
        ends[1] = true
        assertEquals(MessagesGuard.Start.ALLOWED, guard(2).start())
    }

    @Test
    fun `no trial starts while nothing went to the scripts`() {
        started()

        assertFalse(File(dir, MessagesGuard.TRIAL_FILE).exists())
    }

    @Test
    fun `the guard forgets a crash with the next version`() {
        guard(1).apply { start() }.enter()
        ends[1] = true
        assertEquals(MessagesGuard.Start.TURNED_OFF, guard(2).start())

        val next = MessagesGuard(dir, "1.0.1", 3) { ends[it] }
        assertEquals(MessagesGuard.Start.ALLOWED, next.start())
    }

    @Test
    fun `an end that was no crash, or that Android doesn't tell of, turns nothing off`() {
        guard(1).apply { start() }.enter()
        ends[1] = false
        assertEquals(MessagesGuard.Start.ALLOWED, guard(2).start())

        guard(2).enter()
        assertEquals(MessagesGuard.Start.ALLOWED, guard(3).start())
    }
}
