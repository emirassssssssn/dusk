package app.duskcord.launcher

import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class DiscordVersionsTest {
    // As the servers had them on December 20, 2026, with names from the APKs themselves.
    private val tested = DiscordVersion("352.6 - Alpha", 352206)
    private val stable = DiscordVersion("359.24 - Stable", 359024)
    private val beta = DiscordVersion("359.23 - Beta", 359123)
    private val alpha = DiscordVersion("360.9 - Alpha", 360209)
    private val latest = mapOf(DiscordChannel.STABLE to stable, DiscordChannel.BETA to beta, DiscordChannel.ALPHA to alpha)
    private val older = discordVersionOf(351201)!!
    private val file = ReleaseFile("https://example.com", 1, "00")

    @Test
    fun `version codes have the names of the APKs`() {
        for (version in listOf(tested, stable, beta, alpha)) assertEquals(version, discordVersionOf(version.code))
        assertEquals(DiscordChannel.ALPHA, alpha.channel)
        assertEquals(DiscordChannel.BETA, beta.channel)
        assertEquals(DiscordChannel.STABLE, stable.channel)
        assertEquals("360.9", alpha.number)
        assertEquals("360.9 Alpha", alpha.label)
        // There is no fourth channel, and the codes have six digits.
        assertNull(discordVersionOf(352306))
        assertNull(discordVersionOf(99_999))
        assertNull(discordVersionOf(1_000_000))
    }

    @Test
    fun `only six digits are a version code`() {
        assertEquals(tested, parseDiscordVersion("352206"))
        assertEquals(tested, parseDiscordVersion(" 352206 "))
        for (text in listOf("", "35220", "3522060", "352.20", "-52206", "abcdef", "352 206", "３５２２０６")) {
            assertNull(parseDiscordVersion(text), text)
        }
    }

    @Test
    fun `the servers' list is read carefully`() {
        assertEquals(latest, readLatest("""{"latest":{"alpha":360209,"beta":359123,"stable":359024}}"""))
        // A version on the wrong channel, and what the launcher doesn't know.
        assertEquals(
            mapOf(DiscordChannel.STABLE to stable),
            readLatest("""{"latest":{"alpha":359024,"stable":359024,"canary":361300},"other":1}"""),
        )
        val broken = listOf("""{"latest":{}}""", """{"latest":{"alpha":12}}""", """{"latest":{"alpha":"x"}}""", "<html>", "")
        for (text in broken) {
            assertEquals(Problem.DOWNLOAD_INVALID, assertFailsWith<ProblemException> { readLatest(text) }.problem, text)
        }
    }

    @Test
    fun `the second server answers when the first one doesn't`() {
        TestServer().use { first ->
            TestServer().use { second ->
                val index = """{"latest":{"alpha":360209,"beta":359123,"stable":359024}}"""
                first.pages[INDEX] = TestServer.Page(ByteArray(0), status = 500)
                second.pages[INDEX] = TestServer.Page(index.toByteArray())
                val both = listOf(first.address, second.address)
                assertEquals(latest, first.open.fetchLatest(both))

                // Neither works: what went wrong with the first is what the user hears about.
                first.pages.remove(INDEX)
                second.pages[INDEX] = TestServer.Page("<html>".toByteArray())
                val failure = assertFailsWith<ProblemException> { first.open.fetchLatest(both) }
                assertEquals(Problem.DOWNLOAD_UNREACHABLE, failure.problem)
                assertEquals(listOf(Problem.DOWNLOAD_INVALID), failure.suppressed.map { (it as ProblemException).problem })

                second.pages[INDEX] = TestServer.Page(ByteArray(100_000) { '1'.code.toByte() })
                val large = assertFailsWith<ProblemException> { first.open.fetchLatest(listOf(second.address)) }
                assertEquals(Problem.DOWNLOAD_INVALID, large.problem)
            }
        }
    }

    @Test
    fun `what was known is kept as text`() {
        assertEquals(latest, latestOfText(latestToText(latest)))
        assertEquals(emptyMap(), latestOfText(null))
        assertEquals(mapOf(DiscordChannel.BETA to beta), latestOfText("beta=359123,alpha=359024,stable=x,=1,canary=361300"))
    }

    @Test
    fun `each track wants its own version`() {
        assertEquals(tested, DiscordTrack.TESTED.pick(tested, latest))
        assertEquals(stable, DiscordTrack.STABLE.pick(tested, latest))
        assertEquals(beta, DiscordTrack.BETA.pick(tested, latest))
        assertEquals(alpha, DiscordTrack.ALPHA.pick(tested, latest))
        assertEquals(alpha, DiscordTrack.NEWEST.pick(tested, latest))
        assertEquals(beta, DiscordTrack.NEWEST.pick(tested, latest - DiscordChannel.ALPHA))
        assertNull(DiscordTrack.ALPHA.pick(tested, emptyMap()))
        assertNull(DiscordTrack.NEWEST.pick(tested, emptyMap()))
        assertEquals(tested, DiscordTrack.TESTED.pick(tested, emptyMap()))

        assertEquals(DiscordTrack.TESTED, DiscordTrack.named(null))
        assertEquals(DiscordTrack.ALPHA, DiscordTrack.named("ALPHA"))
        assertEquals(DiscordTrack.TESTED, DiscordTrack.named("CANARY"))
    }

    @Test
    fun `the launcher never goes back to an older Discord on its own`() {
        assertEquals(alpha, discordTarget(DiscordTrack.ALPHA, tested, latest, installed = tested))
        assertEquals(alpha, discordTarget(DiscordTrack.ALPHA, tested, latest, installed = null))
        // Stable is older than the Alpha that is installed.
        assertEquals(alpha, discordTarget(DiscordTrack.STABLE, tested, latest, installed = alpha))
        assertEquals(alpha, discordTarget(DiscordTrack.TESTED, tested, latest, installed = alpha))
        assertEquals(tested, discordTarget(DiscordTrack.TESTED, tested, latest, installed = older))
        // Before the servers have answered.
        assertEquals(tested, discordTarget(DiscordTrack.ALPHA, tested, emptyMap(), installed = null))
        assertEquals(older, discordTarget(DiscordTrack.ALPHA, tested, emptyMap(), installed = older))
    }

    private fun installed(version: DiscordVersion, ours: Boolean = true) =
        Installed(version, ApkInfo(MODULE_PACKAGE, 11100, "1.11.0", null), ours)

    @Test
    fun `the main button offers what the user follows`() {
        val offer = Offer(tested, "1.11.0", 11100)
        val state = State(installed(tested), offer, latest = Latest(latest))
        assertEquals(Situation.INSTALLED, state.situation)
        assertEquals(tested, state.target!!.discord)
        assertEquals(tested, state.tested)

        val following = state.copy(track = DiscordTrack.ALPHA)
        assertEquals(Situation.OUTDATED, following.situation)
        assertEquals(Offer(alpha, "1.11.0", 11100), following.target)
        assertEquals(alpha, following.downloading)
        // Until the servers answer, there is nothing to update to.
        assertEquals(Situation.INSTALLED, following.copy(latest = Latest()).situation)

        // Once it's installed, going back to the tested one doesn't take it away.
        val back = following.copy(installed = installed(alpha), track = DiscordTrack.TESTED)
        assertEquals(Situation.INSTALLED, back.situation)
        assertEquals(alpha, back.target!!.discord)

        // A new Duskcord comes on the Discord that the user follows, and names the one it's tested with.
        val update = Update.Parts("1.12.0", 11200, tested, file, file)
        assertEquals(Offer(alpha, "1.12.0", 11200), following.copy(update = update).target)
        assertEquals(tested, following.copy(update = update).tested)
    }

    @Test
    fun `an installation keeps to the version that it was started with`() {
        val state = State(installed(tested), Offer(tested, "1.11.0", 11100), track = DiscordTrack.ALPHA, latest = Latest(latest))
        val run = Run(Run.Kind.DOWNLOAD, Instant.EPOCH)
        assertEquals(stable, state.copy(run = run, building = stable).downloading)
        assertEquals(alpha, state.copy(building = stable).downloading)
        assertEquals(alpha, state.copy(run = run).downloading)
    }

    @Test
    fun `an older Discord needs the app removed first`() {
        val ready = ReadyInstall(tested.name, tested.code, "1.11.0", listOf("base.apk"))
        val state = State(installed(alpha), Offer(tested, "1.11.0", 11100), ready)
        assertTrue(state.needsRemoval)
        assertEquals(Situation.NEEDS_REMOVAL, state.situation)
        assertEquals(Situation.READY, state.copy(installed = installed(older)).situation)
    }

    private companion object {
        const val INDEX = "/tracker/index"
    }
}
