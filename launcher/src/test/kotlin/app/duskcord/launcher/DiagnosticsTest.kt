package app.duskcord.launcher

import java.io.File
import java.io.IOException
import java.time.ZonedDateTime
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue

class DiagnosticsTest {
    private val root = createTempDirectory("duskcord").toFile()
    private val file = File(root, "log.txt")
    private val journal = Journal(file, Runnable::run) { ZonedDateTime.parse("2026-12-16T21:30:05+03:00") }

    /** Like those that the mirrors pass on to, which have the phone's IP address in them. */
    private val secret = "https://r4---sn-abc.example.com/edgedl/x.apk?ip=203.0.113.7&key=cms1&sig=ABC"

    @AfterTest
    fun cleanUp() {
        root.deleteRecursively()
    }

    @Test
    fun `addresses that are only for this phone stay out of sight`() {
        assertEquals("Broke: https://r4---sn-abc.example.com at 5", withoutSecrets("Broke: $secret at 5"))
        val mirror = "https://tracker.vendetta.rocks/tracker/download/352206/base HTTP 404"
        assertEquals(mirror, withoutSecrets(mirror))
        assertEquals("https://github.com/a/b", withoutSecrets("https://github.com/a/b?token=1#x"))
        assertEquals("HTTP 503", withoutSecrets("HTTP 503"))

        val failure = ProblemException(Problem.DOWNLOAD_UNREACHABLE, "First", IOException(secret))
        failure.addSuppressed(ProblemException(Problem.DOWNLOAD_MISSING, "Second"))
        assertEquals(
            Failure(Problem.DOWNLOAD_UNREACHABLE, "First\njava.io.IOException: https://r4---sn-abc.example.com\nSecond"),
            failure.toFailure(),
        )
    }

    @Test
    fun `the log has the time, and nothing secret`() {
        assertEquals("", journal.read())
        journal.add("Downloading")
        journal.add("Failed\n$secret")
        assertEquals(
            "2026-12-16 21:30:05  Downloading\n2026-12-16 21:30:05  Failed\n    https://r4---sn-abc.example.com\n",
            journal.read(),
        )
        journal.clear()
        assertFalse(file.exists())
    }

    @Test
    fun `the log doesn't grow forever`() {
        file.writeText("Old\n" + ("x".repeat(99) + "\n").repeat(2_000))
        journal.add("New")
        val text = journal.read()
        assertTrue(text.length < 70_000)
        assertFalse("Old" in text)
        assertTrue(text.startsWith("xxx") && text.endsWith("New\n"))
    }

    @Test
    fun `servers are reachable with any answer`() {
        TestServer().use { server ->
            val times = ArrayDeque(listOf(100L, 142L))
            val host = server.address.removePrefix("http://")
            val check = server.open.checkServer(host, "http") { times.removeFirst() }
            assertEquals(ServerCheck(host, ServerCheck.Result.Reachable(42)), check)
        }
        val broken = Opener { throw IOException("No route to $secret") }
        val result = assertIs<ServerCheck.Result.Unreachable>(broken.checkServer("example.com") { 0 }.result)
        assertFalse("sig" in result.reason)
    }

    @Test
    fun `the report has what someone needs to help`() {
        val state = State(
            installed = Installed(DiscordVersion("352.6 - Alpha", 352206), null, ours = true),
            offer = Offer(DiscordVersion("352.6 - Alpha", 352206), "1.6.0", 10600),
            check = Check(failure = Failure(Problem.UPDATE_UNREACHABLE, "HTTP 503")),
        )
        val phone = Diagnostics("2.0.0 (20000)", "16 (API 36)", "Maker Model", "arm64-v8a", 4096, 5_000_000_000)
        val report = reportOf(phone, state, listOf(ServerCheck("github.com")), "The log")
        assertContains(report, "Android 16 (API 36), Maker Model")
        assertContains(report, "Memory pages: 4 KB, free space: 5000 MB")
        assertContains(report, "Installed: Discord 352.6 - Alpha, Duskcord ?, own signature: true")
        assertContains(report, "Discord updates follow: tested, tested: 352.6 - Alpha, newest: not known")
        assertContains(report, "Last problem: UPDATE_UNREACHABLE\nHTTP 503")
        assertContains(report, "github.com: not checked")
        assertContains(report, "Test builds: off\n")
        assertTrue(report.endsWith("The log"))
    }

    @Test
    fun `the report says when test builds are in play`() {
        val discord = DiscordVersion("360.9 - Stable", 360209)
        val state = State(
            installed = Installed(discord, ApkInfo(MODULE_PACKAGE, 11702, "1.17.2", null), ours = true),
            offer = Offer(discord, "1.17.0", 11700),
            update = Update.Parts("1.17.3", 11703, discord, releaseFile, releaseFile, Channel.TEST),
            check = Check(hasRelease = true, stableCode = 11700),
            testBuilds = true,
        )
        val phone = Diagnostics("2.4.0 (20400)", "16 (API 36)", "Maker Model", "arm64-v8a", 4096, 5_000_000_000)
        val report = reportOf(phone, state, emptyList(), "")
        assertContains(report, "Newest: Discord 360.9 - Stable, Duskcord 1.17.3 (test build)\n")
        assertContains(report, "Test builds: on, the installed Duskcord is one")
        val installed = state.copy(update = null, check = Check(hasRelease = true, stableCode = 11702))
        val stable = reportOf(phone, installed, emptyList(), "")
        assertContains(stable, "Newest: Discord 360.9 - Stable, Duskcord 1.17.0\n")
        assertContains(stable, "Test builds: on\n")
    }

    private val releaseFile = ReleaseFile("https://example.com/file", 1, "0".repeat(64))
}
