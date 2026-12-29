package app.duskcord.xposed.network.engine

import java.io.IOException
import java.net.UnknownHostException
import java.nio.file.Files
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.test.*
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource
import kotlin.time.measureTime
import okio.FileSystem
import okio.Path.Companion.toOkioPath

/**
 * What keeps the app connected when the network isn't as steady as the checks assume: a filter with gaps, checks that
 * fail while connections get through, DNS servers that don't answer, and connections that get lost.
 */
internal class StabilityTest : EngineTest() {
    private fun block() = with(network) {
        latencyMs = 30
        filtering = Filtering.RESET_BY_RECORD
    }

    /** Runs an engine until it has found out what works here. */
    private fun learn() = engine(Consent.GRANTED).run {
        start()
        await(EngineStatus.ACTIVE)
        stop()
    }

    private fun awaitLog(text: String) {
        val start = TimeSource.Monotonic.markNow()
        while (logs.none { text in it }) {
            if (start.elapsedNow() > 20.seconds) fail("Nothing about \"$text\" in\n$logs")
            Thread.sleep(5)
        }
    }

    /**
     * Waits for what the engine saves. It saves after it says what it found, and a look at the file at the very moment
     * that Windows replaces it finds nothing.
     */
    private fun awaitProfile(isSaved: (NetworkProfile) -> Boolean): NetworkProfile {
        val start = TimeSource.Monotonic.markNow()
        while (true) {
            val profile = store().profile("home")
            if (profile != null && isSaved(profile)) return profile
            if (start.elapsedNow() > 20.seconds) fail("The profile is $profile\n$logs")
            Thread.sleep(5)
        }
    }

    @Test
    fun `stays on when the filter lets a few connections through`() {
        block()
        learn()
        assertTrue(assertNotNull(store().profile("home")).helps)

        // A week later, it finds out whether help is still needed. One check takes three connections.
        val later = System.currentTimeMillis() + 8 * 24 * 60 * 60_000L
        network.leaks.set(3)
        val engine = engine(now = { later })
        engine.start()
        awaitLog("The direct connection only worked once")
        engine.await(EngineStatus.ACTIVE)
        assertTrue(engine.plan.engaged)
        assertEquals(0, network.leaks.get())
        // That was the check for this week.
        assertTrue(awaitProfile { it.directCheckedAt == later }.helps)
    }

    @Test
    fun `a check that the user asks for doesn't fall for a gap either`() {
        block()
        learn()
        val engine = engine()
        engine.start()
        engine.await(EngineStatus.ACTIVE)

        network.leaks.set(3)
        engine.recheck()
        awaitLog("The direct connection only worked once")
        engine.await(EngineStatus.ACTIVE)
        assertTrue(engine.plan.engaged)
        awaitProfile { it.helps }
    }

    @Test
    fun `believes a connection that gets through when the checks didn't`() {
        network.filtering = Filtering.RESET_BY_HANDSHAKE
        val engine = engine(Consent.GRANTED)
        val proxy = engine.proxy()
        engine.start()
        engine.await(EngineStatus.UNSUPPORTED_NETWORK)
        // While nothing is known to work, a connection tries everything.
        assertEquals(Strategy.entries.filter(desync::supports).toSet(), engine.strategiesFor(API_HOST).toSet())
        assertEquals(listOf(Strategy.DIRECT), engine.strategiesFor("example.org").take(1))
        assertTrue(engine.strategiesFor("example.org").size < engine.strategiesFor(API_HOST).size)

        // The next check is two seconds away. The app doesn't wait for it.
        network.filtering = Filtering.RESET_BY_RECORD
        val duration = measureTime {
            assertEquals('H'.code, proxy.request())
            engine.await(EngineStatus.ACTIVE)
        }
        assertTrue(logs.any { "A connection got through" in it }, "$logs")
        assertTrue(duration < 2.seconds, "$duration\n$logs")
        assertTrue(engine.plan.strategy.recordCuts.isNotEmpty())
        assertEquals(5, engine.strategiesFor(API_HOST).size)
    }

    @Test
    fun `checks again by itself while nothing works, half a minute apart at most`() {
        network.filtering = Filtering.RESET_BY_HANDSHAKE
        val engine = engine(Consent.GRANTED)
        engine.start()
        engine.await(EngineStatus.UNSUPPORTED_NETWORK)
        // The first one, and the one after two seconds.
        Thread.sleep(3_000)
        engine.await(EngineStatus.UNSUPPORTED_NETWORK)
        assertTrue(logs.count { it.startsWith("Checking the network") } >= 2, "$logs")
        assertTrue(logs.none { "got through" in it }, "$logs")

        assertEquals(listOf(2_000L, 4_000L, 8_000L, 16_000L, 30_000L, 30_000L), List(6, NetworkEngine::retryDelay))
        assertEquals(30_000L, NetworkEngine.retryDelay(1_000))
    }

    @Test
    fun `reaches a server of Discord that no DNS server knows, over the address of another one`() {
        block()
        network.poisonedDns = true
        network.silentBlockPage = true
        network.wellKnown = true
        val engine = engine(Consent.GRANTED)
        val proxy = engine.proxy()
        engine.start()
        engine.await(EngineStatus.ACTIVE)
        assertTrue(engine.plan.secureDns)

        network.secureDnsSilent = true
        val duration = measureTime { assertEquals('H'.code, proxy.request("new.test")) }
        // Not the four seconds that a lookup may take.
        assertTrue(duration < 3.seconds, "$duration\n$logs")
        assertEquals(1, logs.count { "another one of Discord's servers" in it }, "$logs")
        assertEquals('H'.code, proxy.request("newer.test"))
        assertEquals(1, logs.count { "another one of Discord's servers" in it }, "$logs")
        assertTrue(logs.none { ".test" in it }, "$logs")
        assertEquals(EngineStatus.ACTIVE, engine.report().status)
    }

    @Test
    fun `uses the address of another server of Discord when all lookups are down`() {
        network.wellKnown = true
        val engine = engine(Consent.GRANTED)
        engine.start()
        engine.await(EngineStatus.DISABLED)

        network.systemDnsDown = true
        network.secureDnsDown = true
        assertEquals(listOf("127.0.0.1"), engine.resolve("new.test").mapNotNull { it.hostAddress })
        assertEquals("new.test", engine.resolve("new.test").single().hostName)
        // That's only for Discord.
        assertFailsWith<UnknownHostException> { engine.resolve("example.org") }
        // Asking for other addresses means the real ones.
        assertNull(engine.resolveOtherwise("new.test", 200))
    }

    @Test
    fun `changes no lookups without the user's consent`() {
        network.wellKnown = true
        val engine = engine()
        engine.start()
        engine.await(EngineStatus.DISABLED)
        network.systemDnsDown = true
        assertFailsWith<UnknownHostException> { engine.resolve("new.test") }
        assertNull(engine.lookup("new.test"))
        assertNull(engine.correctLookup("new.test", null))
    }

    @Test
    fun `a lost connection costs a third of a second`() {
        block()
        learn()
        val engine = engine()
        val proxy = engine.proxy()
        engine.start()
        engine.await(EngineStatus.ACTIVE)
        assertEquals('H'.code, proxy.request())

        fun median(lost: Int): Duration = List(5) {
            network.lost.set(lost)
            measureTime { assertEquals('H'.code, proxy.request()) }
        }.sorted()[2]

        val usual = median(0)
        val cost = median(1) - usual
        // It was half a second and more. A busy computer adds some to both.
        assertTrue(cost > 250.milliseconds && cost < 480.milliseconds, "$cost on top of $usual\n$logs")
        assertEquals(0, engine.report().failedConnections)
        // Getting lost isn't the method's fault.
        assertEquals(EngineStatus.ACTIVE, engine.report().status)
        val inUse = engine.report().methods.single { it.id == engine.plan.strategy.id }
        assertTrue(inUse.score > 0, "${inUse.score}")
        assertEquals(0, inUse.unanswered)
        assertTrue(inUse.answered >= 6, "${inUse.answered}")
    }

    @Test
    fun `says how each method did`() {
        network.filtering = Filtering.RESET_BY_RECORD
        val engine = engine(Consent.GRANTED)
        engine.start()
        engine.await(EngineStatus.ACTIVE)
        assertEquals(Strategy.RECORD, engine.plan.strategy)
        engine.onAnswer(API_HOST, Strategy.RECORD_SPLIT, setOf(Strategy.SPLIT))
        // Others' servers don't count.
        engine.onAnswer("example.org", Strategy.RECORD_URGENT, setOf(Strategy.RECORD))

        val report = engine.report()
        val methods = report.methods.associateBy { it.id }
        assertEquals(Strategy.entries.filter(desync::supports).map { it.id }.toSet(), methods.keys)
        assertTrue(methods.getValue("record").score > 0)
        // On a busy computer, the checks also try "split" and others before "record" passes them. That changes
        // their scores. A connection without an answer takes 2 off, and one with an answer adds 1.
        val split = methods.getValue("split").score
        val recordSplit = methods.getValue("record-split").score
        assertTrue(split <= -2, "$split")
        assertTrue(recordSplit >= 1, "$recordSplit")
        assertEquals(1, methods.getValue("record-split").answered)
        assertEquals(1, methods.getValue("split").unanswered)
        assertEquals(0, methods.getValue("record-urgent").answered)
        assertEquals(0, methods.getValue("record").unanswered)

        val text = report.toText()
        assertTrue("Methods\n" in text.replace("\r\n", "\n"), text)
        assertTrue("record-split: works ($recordSplit), 1 answered, 0 not" in text, text)
        assertTrue("split: fails ($split), 0 answered, 1 not" in text, text)
        assertTrue("turned away by the proxy" in text, text)
    }

    @Test
    fun `the counts are about one network`() {
        network.filtering = Filtering.RESET_BY_RECORD
        val engine = engine(Consent.GRANTED)
        engine.start()
        engine.await(EngineStatus.ACTIVE)
        engine.onAnswer(API_HOST, Strategy.RECORD_SPLIT, setOf(Strategy.SPLIT))

        network.state = network.state.copy(id = "work")
        network.statuses.clear()
        engine.onNetworkChanged()
        while (EngineStatus.ACTIVE !in network.statuses) Thread.sleep(5)
        assertTrue(engine.report().methods.all { it.answered == 0 && it.unanswered == 0 })
    }

    @Test
    fun `the proxy counts whom it turns away, and goes on`() {
        val engine = engine(Consent.GRANTED)
        engine.start()
        engine.await(EngineStatus.DISABLED)
        val foreign = AtomicBoolean()
        val proxy = engine.proxy { _, _ -> !foreign.get() }
        assertEquals('H'.code, proxy.request())
        assertEquals(0, proxy.refused)

        foreign.set(true)
        assertFailsWith<IOException> { proxy.request() }
        assertEquals(1, proxy.refused)
        foreign.set(false)
        assertEquals('H'.code, proxy.request())
        // Nothing ended it.
        assertFalse(proxy.revive())
        proxy.close()
        assertFalse(proxy.revive())
    }
}

class EngineJournalTest {
    private val directory = Files.createTempDirectory("duskcord-journal").toFile()
    private val errors = mutableListOf<Throwable>()

    @AfterTest
    fun cleanup() {
        directory.deleteRecursively()
    }

    private fun store(journal: Boolean = true) = directory.toOkioPath().let {
        NetworkStore(
            FileSystem.SYSTEM, it / "network.json", it / "profiles.json", it / "addresses.json", onError = errors::add,
            journalFile = if (journal) it / "journal.json" else null,
        )
    }

    @Test
    fun `lasts longer than the app's process`() {
        val first = EngineLog(now = { 1 }, keep = store()::saveJournal)
        first.info("One")
        first.warn("Two at 162.159.128.233")

        val second = EngineLog(now = { 2 }, previous = store().loadJournal(), keep = store()::saveJournal)
        second.info("Three")
        val entries = store().loadJournal()
        assertEquals(listOf("One", "Two at <address>", "Three"), entries.map { it.message })
        assertEquals(listOf(1L, 1L, 2L), entries.map { it.time })
        assertEquals(listOf("info", "warn", "info"), entries.map { it.level })
        assertEquals(entries.map { it.message }, second.snapshot().map { it.message })
        assertFalse("162.159" in directory.resolve("journal.json").readText())
        assertTrue(errors.isEmpty(), "$errors")
    }

    @Test
    fun `writes once for entries that come together`() {
        val tasks = mutableListOf<() -> Unit>()
        val kept = mutableListOf<List<String>>()
        val log = EngineLog(keep = { entries -> kept += entries.map { it.message } }, later = { _, task -> tasks += task })
        repeat(5) { log.info("$it") }
        assertEquals(1, tasks.size)
        assertTrue(kept.isEmpty())

        tasks.removeFirst()()
        assertEquals(listOf(listOf("0", "1", "2", "3", "4")), kept)
        log.info("5")
        assertEquals(1, tasks.size)
        tasks.removeFirst()()
        assertEquals(6, kept.last().size)
    }

    @Test
    fun `goes on when nothing can be written`() {
        val log = EngineLog(keep = { }, later = { _, _ -> throw java.util.concurrent.RejectedExecutionException() })
        log.info("One")
        log.info("Two")
        assertEquals(2, log.snapshot().size)
    }

    @Test
    fun `keeps a limited number of entries from before`() {
        val previous = List(EngineLog.MAX_ENTRIES + 100) { LogEntry(it.toLong(), "info", "$it") }
        val log = EngineLog(previous = previous)
        assertEquals(EngineLog.MAX_ENTRIES, log.snapshot().size)
        assertEquals("100", log.snapshot().first().message)
        log.info("New")
        assertEquals(EngineLog.MAX_ENTRIES, log.snapshot().size)
        assertEquals(listOf("${EngineLog.MAX_ENTRIES + 99}", "New"), log.snapshot(2).map { it.message })
    }

    @Test
    fun `starts empty without a file, and with a broken one`() {
        assertTrue(store().loadJournal().isEmpty())
        assertTrue(errors.isEmpty())
        directory.resolve("journal.json").writeText("{")
        assertTrue(store().loadJournal().isEmpty())
        assertEquals(1, errors.size)

        // Without a place for it, it's only in memory.
        store(journal = false).saveJournal(listOf(LogEntry(1, "info", "One")))
        assertTrue(store(journal = false).loadJournal().isEmpty())
        assertEquals("{", directory.resolve("journal.json").readText())
    }

    @Test
    fun `the report says which day an entry is from`() {
        val day = 24 * 60 * 60_000L
        val log = listOf(LogEntry(10 * day, "info", "Earlier"), LogEntry(11 * day, "warn", "Later"), LogEntry(11 * day + 1, "info", "Then"))
        val text = NetworkReport(
            status = EngineStatus.ACTIVE, reason = "Reason", consent = Consent.GRANTED, secureDnsAllowed = true,
            strategy = "record", alternatives = emptyList(),
            methods = listOf(MethodReport("record", 4, 12, 0), MethodReport("split", 0, 0, 0)),
            dnsServer = null, network = "Wi-Fi", startedAt = null, initDurationMs = null, firstConnectionMs = null,
            checkedAt = null, lookup = null, api = null, gateway = null, cdn = null, lastSuccessAt = null,
            proxy = ProxyStatus.ON, connections = 3, proxiedConnections = 3, adjustedConnections = 3,
            retriedConnections = 0, failedConnections = 0, refusedConnections = 2, log = log,
        ).toText().lines()

        val at = text.indexOf("Log")
        assertTrue(at > 0, "$text")
        val days = java.text.DateFormat.getDateInstance()
        assertEquals(days.format(java.util.Date(10 * day)), text[at + 1])
        assertTrue(text[at + 2].endsWith(" Earlier"), "$text")
        assertEquals(days.format(java.util.Date(11 * day)), text[at + 3])
        assertTrue(text[at + 4].endsWith(" Later"), "$text")
        assertTrue(text[at + 5].endsWith(" Then"), "$text")
        assertTrue("record: works (4), 12 answered, 0 not" in text, "$text")
        assertTrue("split: unknown (0), 0 answered, 0 not" in text, "$text")
        assertTrue(text.any { "2 turned away by the proxy" in it }, "$text")
    }
}

class DiscordEndpointsTest {
    private val endpoints = DiscordEndpoints()

    @Test
    fun `knows whose addresses a host can borrow`() {
        assertEquals("gateway.discord.gg", endpoints.siblingOf("gateway-us-east1-b.discord.gg"))
        assertEquals("discord.com", endpoints.siblingOf("ptb.discord.com"))
        assertEquals("media.discordapp.net", endpoints.siblingOf("images-ext-1.discordapp.net"))
        // Nothing else in its own domain, so any other one.
        assertEquals("gateway.discord.gg", endpoints.siblingOf("discord.com"))
        assertEquals("discord.com", endpoints.siblingOf("cdn.discordapp.com"))
    }

    @Test
    fun `lends nothing to voice servers and to others`() {
        assertNull(endpoints.siblingOf("rotterdam123.discord.media"))
        assertNull(endpoints.siblingOf("discord.media"))
        assertNull(endpoints.siblingOf("example.org"))
        assertNull(endpoints.siblingOf("notdiscord.com"))
        assertNull(DiscordEndpoints(addresses = emptyMap()).siblingOf("ptb.discord.com"))
    }

    @Test
    fun `asks servers by address only`() {
        val literal = Regex("""\d{1,3}(\.\d{1,3}){3}|[0-9a-f:]+""")
        assertTrue(SecureDns.DEFAULT_SERVERS.all { literal.matches(it.address) })
        assertEquals(SecureDns.DEFAULT_SERVERS.size, SecureDns.DEFAULT_SERVERS.distinctBy { it.address }.size)
        // The same three that the user agreed to.
        assertEquals(setOf("Cloudflare", "Google", "AdGuard (unfiltered)"), SecureDns.DEFAULT_SERVERS.map { it.name }.toSet())
    }
}
