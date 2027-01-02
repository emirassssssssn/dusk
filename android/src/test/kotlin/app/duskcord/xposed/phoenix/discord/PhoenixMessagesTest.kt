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
        release = { frame, _ -> released += frame },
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
    private val reply = Frames.names.number("@http")!!

    private fun created(n: Int = 1) = """{"t":"MESSAGE_CREATE","s":$n,"op":0,"d":{"id":"$n"}}""".toByteArray()

    /** What the core got of messages that waited, and `dropped` for one that it never got. */
    private val core = ArrayList<String>()

    private val way = object : Delivery {
        override fun pass(body: ByteArray) {
            core += String(body)
        }

        override fun drop() {
            core += "dropped"
        }

        override fun add(body: ByteArray) {
            core += "added " + String(body)
        }
    }

    private fun PhoenixMessages.gateway(body: ByteArray) = event(event, body, delivery = { way })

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
    fun `a message of the gateway waits for the scripts while a plugin has its hand on its kind`() {
        val messages = started()
        assertFalse(messages.gateway(created(1)), "No plugin has its hand on it")
        assertEquals("event" to listOf<Any?>("MESSAGE_CREATE", String(created(1))), calls.last())

        messages.wants(mapOf("events" to true, "holds" to listOf("MESSAGE_CREATE", 5, "READY")))
        assertTrue(messages.gateway(created(2)))
        assertEquals("event" to listOf<Any?>("MESSAGE_CREATE", String(created(2)), 1.0), calls.last())
        assertTrue(messages.gateway("""{"t":"TYPING_START","s":3,"op":0,"d":{}}""".toByteArray()), "It waits for its turn")
        assertTrue(core.isEmpty())

        messages.settle(1, mapOf("action" to "drop"))
        assertEquals(listOf("dropped", """{"t":"TYPING_START","s":3,"op":0,"d":{}}"""), core)

        assertTrue(messages.add("MESSAGE_DELETE", """{"id":"1"}"""))
        assertEquals("""added {"t":"MESSAGE_DELETE","s":3,"op":0,"d":{"id":"1"}}""", core.last())

        // Without a way to hold the message in this Discord, it only goes by
        assertFalse(messages.event(event, created(4)))
        assertEquals(2, calls.last().second.size)
    }

    @Test
    fun `a message of the gateway goes on when the scripts can't get it or stop`() {
        val messages = started()
        messages.wants(mapOf("events" to true, "holds" to listOf("MESSAGE_CREATE")))
        reachable = false
        assertTrue(messages.gateway(created(1)))
        assertEquals(listOf(String(created(1))), core)

        reachable = true
        assertTrue(messages.gateway(created(2)))
        assertEquals(1, core.size)
        messages.stop()
        assertEquals(listOf(String(created(1)), String(created(2))), core)
        assertFalse(messages.gateway(created(3)), "Nothing waits after the stop")
        assertFalse(messages.add("MESSAGE_DELETE", """{"id":"1"}"""))
    }

    @Test
    fun `what comes after a stop keeps its turn behind the messages that waited`() {
        val worker = ArrayDeque<() -> Unit>()
        val messages = PhoenixMessages(
            info = { lines += it },
            warn = { lines += it },
            clock = { now },
            release = { frame, _ -> released += frame },
            later = { ms, work -> timers += ms to work },
            work = { it() },
            hand = { worker += it },
        )
        messages.start(Frames.names, guard().also { it.start() }) { method, args -> calls.add(method to args) }
        messages.wants(mapOf("events" to true, "holds" to listOf("MESSAGE_CREATE")))
        assertTrue(messages.gateway(created(1)))

        messages.stop()
        calls.clear()
        assertTrue(messages.takesEvents, "The first message is still on its way")
        assertTrue(messages.gateway(created(2)))
        messages.event(reply, "[]".toByteArray()) { intArrayOf(11, 200) }
        assertTrue(core.isEmpty())

        while (true) (worker.removeFirstOrNull() ?: break)()
        assertEquals(listOf(String(created(1)), String(created(2))), core)
        assertFalse(messages.takesEvents)
        assertFalse(messages.gateway(created(3)))
        assertTrue(calls.isEmpty(), "The scripts hear of nothing after the stop")
    }

    @Test
    fun `nothing waits while the scripts want no events`() {
        val messages = started()
        messages.wants(mapOf("events" to false, "holds" to listOf("MESSAGE_CREATE")))

        assertFalse(messages.gateway(created(1)))
        assertTrue(calls.none { it.first == "event" })
    }

    @Test
    fun `nothing goes to the scripts until they want it`() {
        val messages = started()
        assertEquals(mapOf("messages" to true, "events" to true, "loaded" to true, "channel" to true), messages.wants(null))

        // The calls are looked at for the requests of a chat, whose replies tell the rules of style sheets who wrote
        // a message. No call waits.
        assertTrue(messages.takesCalls)
        assertFalse(messages.call(Frames.request()))
        // The gateway's first message is looked at, and kept
        assertTrue(messages.takesEvents)
        messages.event(event, created())
        assertTrue(calls.isEmpty())

        messages.wants(mapOf("sent" to true))
        assertTrue(messages.takesCalls)
        messages.event(event, created())
        assertTrue(calls.isEmpty())
    }

    @Test
    fun `the messages that Phoenix loads tell who wrote them, and go to the layer once it asks`() {
        val messages = started()
        messages.wants(null)
        val list = "[" + Frames.message("900", "56", "7") + "," + Frames.message("901", "56", "8", bot = true) + "]"

        // The request goes on to Discord as it came, and its reply stays as it is
        assertFalse(messages.call(Frames.load("56", id = 11)))
        messages.event(reply, list.toByteArray()) { intArrayOf(11, 200) }

        assertEquals(7L, messages.facts.of(900)?.author)
        assertTrue(messages.facts.of(901)!!.bot)
        assertTrue(calls.isEmpty(), "Nobody asked for the messages")

        // The layer gets the reply from before first
        messages.wants(mapOf("loaded" to true))
        assertEquals(listOf("loaded" to listOf<Any?>("load", "56", list, mapOf<String, Any>("limit" to 50.0))), calls.toList())
        calls.clear()

        messages.call(Frames.load("56", id = 12, query = "?before=900&limit=50"))
        messages.event(reply, list.toByteArray()) { intArrayOf(12, 200) }

        val page = mapOf<String, Any>("before" to "900", "limit" to 50.0)
        assertEquals(listOf("loaded" to listOf<Any?>("load", "56", list, page)), calls.toList())
        assertTrue(lines.none { Frames.TEXT in it || "900" in it || "56" in it }, "Nothing of a message is in the log")
    }

    @Test
    fun `the gateway tells who wrote a message whether scripts ask or not`() {
        val messages = started()
        messages.wants(null)
        val created = """{"t":"MESSAGE_CREATE","s":3,"op":0,"d":""" + Frames.message("77", "5", "9", guild = "400") + "}"

        messages.event(event, created.toByteArray())

        assertEquals(9L, messages.facts.of(77)?.author)
        assertEquals(400L, messages.facts.guildOf(5))
        assertTrue(calls.isEmpty())
    }

    @Test
    fun `the gateway's first message tells the user and the servers of the channels`() {
        val messages = started()
        messages.wants(null)
        val ready = """{"t":"READY","s":1,"op":0,"d":{"user":{"id":"7","username":"me","email":"a@b.c"},""" +
            """"guilds":[{"id":"400","channels":[{"id":"5","type":0,"name":"general"}]}],"private_channels":[{"id":"6","type":1}]}}"""

        messages.event(event, ready.toByteArray())

        assertEquals(7L, messages.facts.me)
        assertEquals(400L, messages.facts.guildOf(5))
        assertEquals(0L, messages.facts.guildOf(6), "A private chat is known to be in no server")
        assertEquals(null, messages.facts.guildOf(9))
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
    fun `the layer hears which voice channel this device is in, and never by which session`() {
        val messages = messages().apply {
            start(Frames.names, guard().also { it.start() }) { method, args ->
                calls += method to args
                true
            }
        }
        fun state(channel: String?) = messages.event(
            event,
            """{"t":"VOICE_STATE_UPDATE","s":3,"op":0,"d":{"user_id":"1","session_id":"abc","channel_id":${channel?.let { "\"$it\"" }}}}""".toByteArray(),
        )
        messages.event(
            event,
            """{"t":"READY","s":1,"op":0,"d":{"user":{"id":"1"},"guilds":[],"private_channels":[],"session_id":"abc"}}""".toByteArray(),
        )
        state("101")
        assertTrue(calls.isEmpty(), "No script asked yet")

        messages.wants(mapOf("events" to true))
        messages.wants(mapOf("events" to true, "sent" to true))
        state(null)
        assertEquals(listOf("ready", "voice", "voice"), calls.map { it.first })
        assertEquals(listOf(listOf<Any?>("101"), listOf<Any?>(null)), calls.drop(1).map { it.second })
        assertFalse("abc" in calls.toString())
        assertFalse(lines.any { "abc" in it })
    }

    @Test
    fun `a Discord with other names gets what it has`() {
        val noRequests = started(names = HostNames(listOf("@ws", "id", "@http")))
        assertEquals(
            mapOf("messages" to false, "events" to true, "loaded" to false, "channel" to false),
            noRequests.wants(mapOf("sent" to true, "events" to true, "channel" to true)),
        )
        assertFalse(noRequests.takesCalls)
        assertFalse(noRequests.call(Frames.request()))
        noRequests.event(0, created())
        assertEquals(1, calls.size)

        val noGateway = started(names = HostNames(listOf("-", "Networking", "", "", "Networking.request", "", "", "id", "method", "url", "headers")))
        assertEquals(
            mapOf("messages" to true, "events" to false, "loaded" to false, "channel" to true),
            noGateway.wants(mapOf("sent" to true, "events" to true)),
        )
        noGateway.event(-1, created())
        assertEquals(1, calls.size)
        assertTrue(lines.any { "another way" in it })

        // Without a number for its requests, no reply finds its request
        lines.clear()
        val noNumbers = started(
            names = HostNames(listOf("-", "Networking", "", "", "Networking.request", "@http", "@ws", "", "method", "url", "headers")),
        )
        assertEquals(
            mapOf("messages" to true, "events" to true, "loaded" to false, "channel" to true),
            noNumbers.wants(mapOf("loaded" to true)),
        )
        assertTrue(lines.any { "replies" in it && "another way" in it })
        noNumbers.call(Frames.load("56", id = 11))
        noNumbers.event(5, ("[" + Frames.message("900", "56", "7") + "]").toByteArray()) { intArrayOf(11, 200) }
        assertEquals(null, noNumbers.facts.of(900))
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
        assertEquals(
            mapOf("messages" to false, "events" to false, "loaded" to false, "channel" to false),
            messages.wants(mapOf("sent" to true, "events" to true, "loaded" to true, "channel" to true)),
        )
        assertFalse(messages.takesCalls)

        // And nothing more is read for the rules of style sheets
        messages.call(Frames.load("56", id = 11))
        messages.event(reply, ("[" + Frames.message("900", "56", "7") + "]").toByteArray()) { intArrayOf(11, 200) }
        assertEquals(null, messages.facts.of(900))
    }

    @Test
    fun `a message that was kept back stays back after a stop`() {
        val messages = started()
        val kept = Frames.request(body = """{"content":"a","nonce":"1"}""")
        messages.call(kept)
        messages.answer(calls.last { it.first == "outgoing" }.second[0].let { (it as Double).toInt() }, mapOf("action" to "keep"))

        messages.stop()

        assertTrue(messages.takesCalls)
        assertTrue(messages.call(kept), "Phoenix tries it again by itself")
        assertFalse(messages.call(Frames.request(body = """{"content":"b","nonce":"2"}""")))
        assertEquals(2, released.size)
        assertTrue(released.none { Frames.contains(it, Frames.secret) })
        assertEquals(1, calls.count { it.first == "outgoing" })
    }

    private fun PhoenixMessages.loaded(channel: String, id: Int) {
        call(Frames.load(channel, id = id))
        event(reply, ("[" + Frames.message("$id", channel, "7") + "]").toByteArray()) { intArrayOf(id, 200) }
    }

    @Test
    fun `messages that Phoenix loads before the scripts run reach them as soon as they ask`() {
        val messages = started()
        messages.loaded("56", id = 11)
        assertTrue(calls.none { it.first == "loaded" })

        messages.wants(mapOf("events" to true, "loaded" to true))

        assertEquals("56", calls.single { it.first == "loaded" }.second[1])
    }

    @Test
    fun `messages from before the scripts are forgotten after a while`() {
        val messages = started()
        messages.loaded("56", id = 11)
        timers.single { it.first == PhoenixMessages.EARLY_MS }.second()

        messages.wants(mapOf("events" to true, "loaded" to true))

        assertTrue(calls.none { it.first == "loaded" })
    }

    @Test
    fun `the requests of a chat tell the layer the open chat once it asks`() {
        val messages = started()
        val typing = Frames.request(url = "https://discord.com/api/v9/channels/55/typing", body = "")

        // Nobody asked
        assertFalse(messages.call(typing))
        assertTrue(calls.isEmpty())

        messages.wants(mapOf("channel" to true))
        assertTrue(messages.takesCalls)
        // The request goes on to Discord as it came
        assertFalse(messages.call(typing))
        assertFalse(messages.call(Frames.request(method = "GET", url = "https://discord.com/api/v9/channels/56/messages?limit=50", body = "")))

        assertEquals(listOf("channel" to listOf<Any?>("typing", "55"), "channel" to listOf<Any?>("load", "56")), calls.toList())
        assertTrue(released.isEmpty())

        messages.wants(mapOf("events" to true))
        messages.call(Frames.request(url = "https://discord.com/api/v9/channels/57/typing", body = ""))
        assertEquals(2, calls.size)
    }

    @Test
    fun `the chat of a message is told before the message`() {
        val messages = started()
        messages.wants(mapOf("sent" to true, "channel" to true))

        assertTrue(messages.call(Frames.request()))

        assertEquals(listOf("channel", "outgoing"), calls.map { it.first })
        assertEquals(listOf<Any?>("send", "123"), calls[0].second)
    }

    @Test
    fun `a stop ends the hints of the open chat`() {
        val messages = started()
        messages.wants(mapOf("channel" to true))

        messages.stop()

        assertFalse(messages.takesCalls)
        assertFalse(messages.call(Frames.request(url = "https://discord.com/api/v9/channels/55/typing")))
        assertTrue(calls.isEmpty())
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
