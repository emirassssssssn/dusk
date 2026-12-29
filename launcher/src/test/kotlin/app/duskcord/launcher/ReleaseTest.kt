package app.duskcord.launcher

import java.io.ByteArrayOutputStream
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class ReleaseTest {
    private val certificate = "ab".repeat(32)

    private fun release(
        format: Int = 1,
        certificate: String = this.certificate,
        launcher: Long = 10100,
        patches: String = "duskcord.reseam",
        version: Long = 10400,
    ) = """
        {
          "format": $format,
          "package": "app.duskcord.xposed",
          "versionName": "${version / 10000}.${version / 100 % 100}.${version % 100}",
          "versionCode": $version,
          "certificateSha256": "$certificate",
          "discord": { "versionName": "353.0 - Alpha", "versionCode": 353200 },
          "launcher": { "versionName": "1.2.0", "versionCode": $launcher },
          "files": {
            "app-release.apk": { "url": "https://example.com/a", "size": 5, "sha256": "00" },
            "duskcord-launcher.apk": { "url": "https://example.com/l", "size": 6, "sha256": "01" },
            "$patches": { "url": "https://example.com/r", "size": 7, "sha256": "02" }
          }
        }
    """.trimIndent()

    private fun assertInvalid(block: () -> Unit) {
        assertEquals(Problem.UPDATE_INVALID, assertFailsWith<ProblemException>(block = block).problem)
    }

    @Test
    fun `only newer versions are updates`() {
        val update = assertIs<Update.Parts>(findUpdate(release(), 10300, 10100, certificate))
        assertEquals("1.4.0", update.versionName)
        assertEquals(DiscordVersion("353.0 - Alpha", 353200), update.discord)
        assertEquals("https://example.com/a", update.module.url)
        assertEquals("https://example.com/r", update.patches.url)

        assertNull(findUpdate(release(), 10400, 10100, certificate))
        assertNull(findUpdate(release(), 10500, 10200, certificate))
    }

    @Test
    fun `the list of changes for the app is left alone`() {
        // Duskcord's Updates page reads these two fields. Every launcher has to live with them.
        val changes = """
            "date": "2026-12-25",
            "changes": {
              "en": { "new": ["A"], "improved": ["B"], "fixed": ["C"] },
              "tr": { "new": ["D"] }
            },
        """.trimIndent()
        val text = release().replaceFirst("\"certificateSha256\"", "$changes \"certificateSha256\"")
        check(text.contains("\"changes\""))

        val update = assertIs<Update.Parts>(findUpdate(text, 10300, 10100, certificate))
        assertEquals("1.4.0", update.versionName)
        assertEquals("https://example.com/a", update.module.url)
        assertNull(findUpdate(text, 10400, 10100, certificate))
    }

    @Test
    fun `a new launcher comes first`() {
        val text = release(launcher = 10200)
        val update = assertIs<Update.Launcher>(findUpdate(text, 10300, 10100, certificate))
        assertEquals("https://example.com/l", update.file.url)
        assertIs<Update.Parts>(findUpdate(text, 10300, 10200, certificate))
        assertNull(findUpdate(text, 10400, 10200, certificate))
    }

    @Test
    fun `releases that can't be trusted are refused`() {
        assertInvalid { findUpdate(release(format = 2), 10300, 10100, certificate) }
        assertInvalid { findUpdate(release(certificate = "cd".repeat(32)), 10300, 10100, certificate) }
        assertInvalid { findUpdate(release(patches = "other"), 10300, 10100, certificate) }
        assertInvalid { findUpdate("<html>", 10300, 10100, certificate) }
        assertInvalid { findUpdate("{}", 10300, 10100, certificate) }
    }

    @Test
    fun `a test build is only taken when it is newer than the latest release`() {
        val stable = release()
        val newer = release(version = 10401)

        val test = assertNotNull(chooseRelease(stable, newer, certificate))
        assertEquals(Channel.TEST, test.channel)
        assertEquals(newer, test.text)
        val update = assertIs<Update.Parts>(findUpdate(test.text, 10400, 10100, certificate, test.channel))
        assertEquals("1.4.1", update.versionName)
        assertEquals(Channel.TEST, update.channel)

        // The latest release wins a tie, as a test build becomes the latest release when it is good.
        for (other in listOf(release(), release(version = 10300), null)) {
            val chosen = assertNotNull(chooseRelease(stable, other, certificate))
            assertEquals(Channel.STABLE, chosen.channel)
            assertEquals(stable, chosen.text)
        }
        assertEquals(Channel.STABLE, assertIs<Update.Parts>(findUpdate(stable, 10300, 10100, certificate)).channel)

        // Before the first release
        assertEquals(Channel.TEST, chooseRelease(null, newer, certificate)?.channel)
        assertNull(chooseRelease(null, null, certificate))
    }

    @Test
    fun `a test build that can't be trusted never stops the latest release`() {
        val stable = release()
        val broken = listOf(
            release(version = 10401, certificate = "cd".repeat(32)),
            release(version = 10401, format = 2),
            release(version = 10401, patches = "other"),
            "<html>",
            "{}",
            "",
        )
        for (test in broken) {
            val chosen = assertNotNull(chooseRelease(stable, test, certificate), test)
            assertEquals(Channel.STABLE, chosen.channel)
            assertIs<Update.Parts>(findUpdate(chosen.text, 10300, 10100, certificate, chosen.channel))
            assertNull(chooseRelease(null, test, certificate))
        }
    }

    @Test
    fun `a latest release that can't be trusted is still refused with test builds`() {
        for (stable in listOf(release(certificate = "cd".repeat(32)), "<html>")) {
            val chosen = assertNotNull(chooseRelease(stable, release(version = 10401), certificate))
            assertEquals(Channel.STABLE, chosen.channel)
            assertInvalid { findUpdate(chosen.text, 10300, 10100, certificate, chosen.channel) }
        }
    }

    @Test
    fun `a new launcher of a test build is a test build too`() {
        val test = release(version = 10401, launcher = 10200)
        val update = assertIs<Update.Launcher>(findUpdate(test, 10400, 10100, certificate, Channel.TEST))
        assertEquals(Channel.TEST, update.channel)
    }

    @Test
    fun `releases are read without throwing`() {
        assertEquals(10401, readRelease(release(version = 10401), certificate)?.versionCode)
        assertEquals("1.4.1", readRelease(release(version = 10401), certificate.uppercase())?.versionName)
        assertNull(readRelease(release(certificate = "cd".repeat(32)), certificate))
        assertNull(readRelease(release(format = 2), certificate))
        assertNull(readRelease(release(patches = "other"), certificate))
        assertNull(readRelease("""{"format": 1}""", certificate))
        assertNull(readRelease("[]", certificate))
    }

    @Test
    fun `downloads have an exact size`() {
        val data = ByteArray(100_000) { it.toByte() }
        fun copy(size: Long): Pair<ByteArray, String> {
            val output = ByteArrayOutputStream()
            val digest = data.inputStream().copyExactly(size, output::write) {}
            return output.toByteArray() to digest
        }

        val (copied, digest) = copy(data.size.toLong())
        assertContentEquals(data, copied)
        assertEquals(sha256(data), digest)
        assertInvalid { copy(data.size - 1L) }
        assertInvalid { copy(data.size + 1L) }

        assertContentEquals(data, data.inputStream().readAtMost(data.size))
        assertNull(data.inputStream().readAtMost(data.size - 1))
    }

    @Test
    fun `addresses have to be HTTPS`() {
        assertInvalid { https.open("http://example.com/update.json") }
        assertInvalid { https.open("file:/update.json") }
    }

    @Test
    fun `changes are read from GitHub's answer`() {
        // Without the parts of the real answer that the launcher skips.
        val text = """
            [
              {
                "sha": "7fd1a60b01f91b314f59955a4e4d4e80d8edf11d",
                "commit": {
                  "author": { "name": "The Octocat", "email": "octocat@nowhere.com", "date": "2012-03-06T23:06:50Z" },
                  "message": "Merge pull request #6\n\nNew line at end of file."
                },
                "html_url": "https://github.com/octocat/Hello-World/commit/7fd1a60b01f91b314f59955a4e4d4e80d8edf11d",
                "author": { "login": "octocat", "id": 583231 }
              },
              {
                "sha": "553c2077f0edc3d5dc5d17262f6aa498e69d6f8e",
                "commit": { "author": { "name": "cameronmcefee", "date": "2011-01-26T19:06:08Z" }, "message": "first commit" },
                "html_url": "https://github.com/octocat/Hello-World/commit/553c2077f0edc3d5dc5d17262f6aa498e69d6f8e",
                "author": null
              }
            ]
        """.trimIndent()
        val (first, second) = parseCommits(text)
        assertEquals(listOf("octocat", "7fd1a60", "Merge pull request #6"), listOf(first.author, first.shortId, first.title))
        assertEquals("New line at end of file.", first.body)
        assertEquals("2012-03-06T23:06:50Z", first.time.toString())
        assertEquals("cameronmcefee", second.author)
        assertEquals("", second.body)
    }
}
