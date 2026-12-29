package app.duskcord.launcher

import java.io.File
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import org.junit.Assume.assumeTrue

/** Runs the real patches with the real Duskcord APK. */
class PatchTest {
    private val root = createTempDirectory("duskcord").toFile()
    private val signer by lazy { TestSigner(File(root, "discord-key")) }
    private val key = SigningKey(File(root, "key"))
    private val arm64 = listOf("arm64-v8a", "armeabi-v7a")

    @AfterTest
    fun cleanUp() {
        root.deleteRecursively()
    }

    private fun directory(name: String) = File(root, name).apply { mkdirs() }

    /** The small app in place of Discord, in [version]. The fixture has the tested one and 360.9 - Alpha. */
    private fun small(name: String = "original", version: DiscordVersion = testParts.discord) = listOf(
        smallDiscord(File(directory(name), "base.apk"), signer, version.code),
        split(name, "config.arm64_v8a", version),
        split(name, "config.en", version),
    )

    private fun split(directory: String, split: String, version: DiscordVersion) = testApk(
        File(directory(directory), "$split.apk"),
        signer,
        versionCode = version.code.toInt(),
        split = split,
    )

    /** Checks what Android and the launcher need to be right. */
    private fun assertModded(original: List<File>, modded: List<File>, version: DiscordVersion = testParts.discord) {
        assertEquals(original.map { it.name }.toSet(), modded.map { it.name }.toSet())
        assertEquals("base.apk", modded.first().name)
        for (apk in modded) {
            assertEquals(setOf(key.certificate()), verifiedSigners(apk), apk.name)
            // Android needs the same package and version to install them together.
            val info = readApkInfo(apk)
            assertEquals(DUSKCORD_PACKAGE, info.packageName, apk.name)
            assertEquals(version.code, info.versionCode, apk.name)
        }
        assertEquals(version.name, readApkInfo(modded.first()).versionName)

        assertEquals(testParts.moduleInfo, embeddedModule(modded.first()))
        ZipFile(modded.first()).use { zip ->
            val entry = zip.getEntry("assets/lspatch/modules/${testParts.moduleInfo.packageName}.apk")
            assertContentEquals(testParts.module.readBytes(), zip.getInputStream(entry).readBytes())
            for (abi in listOf("arm64-v8a", "armeabi-v7a", "x86_64")) {
                assertTrue(zip.getEntry("assets/lspatch/so/$abi/liblspatch.so").size > 0, abi)
            }
        }
    }

    @Test
    fun `the patches say which Discord they are for`() {
        val info = readApkInfo(small().first())
        // If this fails, run launcher/src/test/fixture/build.sh.
        assertEquals(DiscordVersion(info.versionName!!, info.versionCode), testParts.discord)
    }

    @Test
    fun `patches of someone else are refused`() {
        val problem = assertFailsWith<ProblemException> { readTarget(testParts.patches, "ab".repeat(32)) }.problem
        assertEquals(Problem.UPDATE_INVALID, problem)

        val text = File(root, "text.reseam").apply { writeText("Hello") }
        assertFailsWith<ProblemException> { readTarget(text, testParts.publicKey) }
    }

    /** The signature covers a list of digests. The engine compares the files with it before it runs them. */
    @Test
    fun `changed patches never run`() {
        val changed = File(root, "changed.reseam")
        ZipFile(testParts.patches).use { from ->
            ZipOutputStream(changed.outputStream()).use { to ->
                for (entry in from.entries()) {
                    var bytes = from.getInputStream(entry).readBytes()
                    if (entry.name.endsWith(".jar")) {
                        // Adds a comment of one byte to the archive, so that everything in it still works.
                        bytes[bytes.size - 2] = 1
                        bytes += 0
                    }
                    to.add(entry.name, bytes)
                }
            }
        }
        val parts = Parts(testParts.module, changed, testParts.publicKey)
        val failure = assertFailsWith<ProblemException> { patch(small(), parts, key, arm64, directory("modded")) { _, _ -> } }
        assertEquals(Problem.PATCH_FAILED, failure.problem)
        assertContains(failure.message!!, "hash mismatch for discord-patches.jar")
        assertEquals(emptyList(), directory("modded").list()!!.toList())
    }

    @Test
    fun `a small app becomes Duskcord`() {
        val progress = mutableListOf<Pair<Int, Int>>()
        val original = small()
        val modded = patch(original, testParts, key, arm64, directory("modded")) { done, all -> progress += done to all }
        assertModded(original, modded)
        // One after the other, with the same number of them all the time. The engine leaves out those with nothing to do.
        val steps = progress.map { it.first }
        val all = progress.map { it.second }.distinct().single()
        assertEquals(steps.sorted().distinct(), steps)
        assertTrue(steps.size > all / 2, "$steps")
        assertEquals(all - 1, steps.last())
    }

    @Test
    fun `an update is signed like the first time`() {
        patch(small(), testParts, key, arm64, directory("first")) { _, _ -> }
        val certificate = key.certificate()
        val again = patch(small("again"), testParts, SigningKey(File(root, "key")), arm64, directory("second")) { _, _ -> }
        assertEquals(setOf(certificate), verifiedSigners(again.first()))
        assertNotEquals(signer.certificate, certificate)
    }

    @Test
    fun `half a key is replaced`() {
        assertNull(key.certificate())
        File(directory("key"), "duskcord.pk8").writeText("Broken")
        assertNull(key.certificate())
        key.identity()
        assertFalse(File(root, "key/duskcord.pk8").exists())
    }

    @Test
    fun `another Discord version fails`() {
        val old = listOf(testApk(File(directory("old"), "base.apk"), signer, versionCode = 351000))
        val failure = assertFailsWith<ProblemException> { patch(old, testParts, key, arm64, directory("modded")) { _, _ -> } }
        assertEquals(Problem.PATCH_FAILED, failure.problem)

        val newer = small("newer", OTHER)
        val refused = assertFailsWith<ProblemException> { patch(newer, testParts, key, arm64, directory("modded")) { _, _ -> } }
        assertEquals(Problem.PATCH_FAILED, refused.problem)
    }

    @Test
    fun `another Discord version becomes Duskcord when the user chose it`() {
        val original = small("newer", OTHER)
        assertEquals(OTHER, readApkInfo(original.first()).run { DiscordVersion(versionName!!, versionCode) })
        assertModded(original, patch(original, testParts, key, arm64, directory("modded"), anyVersion = true) { _, _ -> }, OTHER)
    }

    @Test
    fun `a broken module fails`() {
        val broken = File(root, "broken.apk").apply { writeText("Not an APK") }
        assertEquals(Problem.NOT_AN_APK, assertFailsWith<ProblemException> { Parts(broken, testParts.patches, testParts.publicKey) }.problem)
    }

    /** Does all that the launcher does, with the real servers. Only runs with a folder for the downloads. */
    @Test
    fun `the real Discord becomes Duskcord`() {
        val downloads = System.getProperty("duskcord.downloads")
        assumeTrue("DUSKCORD_TEST_DOWNLOADS isn't set", downloads != null)

        val original = DiscordDownload(File(downloads!!, "discord")).get(testParts.discord, arm64) {}
        assertEquals(4, original.size)
        assertEquals(original, checkedApks(original, testParts.discord))
        assertModded(original, patch(original, testParts, key, arm64, directory("modded")) { _, _ -> })
    }

    /**
     * Same with the newest Discord of all channels, as the servers say it, which a user can choose. Also shows that
     * the servers' list and the names that the launcher gives the versions are right.
     */
    @Test
    fun `the newest real Discord becomes Duskcord when the user chose it`() {
        val downloads = System.getProperty("duskcord.downloads")
        assumeTrue("DUSKCORD_TEST_DOWNLOADS isn't set", downloads != null)

        val latest = https.fetchLatest()
        assertEquals(DiscordChannel.entries.toSet(), latest.keys)
        val newest = DiscordTrack.NEWEST.pick(testParts.discord, latest)!!
        assumeTrue("The newest Discord is the tested one", newest != testParts.discord)
        // Its own folder, as a download deletes those of other versions.
        val download = DiscordDownload(File(downloads!!, "discord-newest"))
        val size = download.find(newest, arm64)
        val original = download.get(newest, arm64) {}
        assertEquals(size, original.sumOf { it.length() })
        assertEquals(original, checkedApks(original, newest))
        assertEquals(newest.name, readApkInfo(original.first()).versionName)
        assertModded(original, patch(original, testParts, key, arm64, directory("modded"), anyVersion = true) { _, _ -> }, newest)
    }

    private companion object {
        /** The version of the fixture's second app, discord-360209.apk. */
        val OTHER = DiscordVersion("360.9 - Alpha", 360209)
    }
}
