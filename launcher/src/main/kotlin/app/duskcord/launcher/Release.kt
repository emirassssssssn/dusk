package app.duskcord.launcher

import java.io.File
import java.io.IOException
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json

/** update.json, see docs/launcher.md. */
@Serializable
internal data class Release(
    val format: Int,
    val versionName: String,
    val versionCode: Long,
    val certificateSha256: String,
    /** The Discord version that this release is for. */
    val discord: Version,
    /** The launcher that came with this release. */
    val launcher: Version,
    val files: Map<String, ReleaseFile>,
) {
    @Serializable
    data class Version(val versionName: String, val versionCode: Long)

    companion object {
        const val FORMAT = 1
        const val MODULE = "app-release.apk"
        const val PATCHES = "duskcord.reseam"
        const val LAUNCHER = "duskcord-launcher.apk"

        /** The files that the launcher needs from a release. */
        val NAMES = listOf(MODULE, PATCHES, LAUNCHER)
    }
}

@Serializable
internal data class ReleaseFile(val url: String, val size: Long, val sha256: String)

/** Where a release comes from. */
internal enum class Channel {
    /** The latest release of the repository. GitHub never makes a pre-release the latest one. */
    STABLE,

    /** The newest test build, a pre-release for those who turned test builds on. */
    TEST,
}

/** update.json of a release, and where it came from. */
internal class ReleaseText(val text: String, val channel: Channel)

/** Something newer than what the launcher has. */
internal sealed interface Update {
    val versionName: String
    val versionCode: Long
    val channel: Channel

    /** How much there is to download, without Discord. */
    val size: Long

    data class Parts(
        override val versionName: String,
        override val versionCode: Long,
        val discord: DiscordVersion,
        val module: ReleaseFile,
        val patches: ReleaseFile,
        override val channel: Channel = Channel.STABLE,
    ) : Update {
        override val size get() = module.size + patches.size
    }

    data class Launcher(
        override val versionName: String,
        override val versionCode: Long,
        val file: ReleaseFile,
        override val channel: Channel = Channel.STABLE,
    ) : Update {
        override val size get() = file.size
    }
}

internal val json = Json { ignoreUnknownKeys = true }

/**
 * Reads update.json, and returns what is newer than [moduleVersion] and [launcherVersion], if anything.
 * A new launcher comes first, as it brings its own Duskcord with it.
 *
 * [certificate] is what the launcher itself is signed with. Only the owner of that key can make updates.
 */
internal fun findUpdate(
    text: String,
    moduleVersion: Long,
    launcherVersion: Long,
    certificate: String,
    channel: Channel = Channel.STABLE,
): Update? {
    val release = try {
        json.decodeFromString<Release>(text)
    } catch (e: SerializationException) {
        throw ProblemException(Problem.UPDATE_INVALID, "update.json can't be read", e)
    }
    if (release.format != Release.FORMAT) {
        throw ProblemException(Problem.UPDATE_INVALID, "Unknown format ${release.format}")
    }
    if (!release.certificateSha256.equals(certificate, ignoreCase = true)) {
        throw ProblemException(Problem.UPDATE_INVALID, "The release is signed with another key")
    }
    fun file(name: String) = release.files[name]
        ?: throw ProblemException(Problem.UPDATE_INVALID, "The release doesn't have $name")

    val launcher = release.launcher
    return when {
        launcher.versionCode > launcherVersion ->
            Update.Launcher(launcher.versionName, launcher.versionCode, file(Release.LAUNCHER), channel)

        release.versionCode > moduleVersion -> Update.Parts(
            release.versionName,
            release.versionCode,
            release.discord.run { DiscordVersion(versionName, versionCode) },
            file(Release.MODULE),
            file(Release.PATCHES),
            channel,
        )

        else -> null
    }
}

/** The release of [text] if this launcher could take it, or null. Never throws, unlike [findUpdate]. */
internal fun readRelease(text: String, certificate: String): Release? = try {
    json.decodeFromString<Release>(text).takeIf {
        it.format == Release.FORMAT &&
            it.certificateSha256.equals(certificate, ignoreCase = true) &&
            it.files.keys.containsAll(Release.NAMES)
    }
} catch (_: IllegalArgumentException) {
    // SerializationException is one too
    null
}

/**
 * Picks the release to go by: the newest test build when it is newer than the latest release, else the latest one.
 * A test build that this launcher couldn't take is left out, so it never stops the updates of the latest release.
 * A latest release that it couldn't take is still picked, so that [findUpdate] says why, as without test builds.
 */
internal fun chooseRelease(stable: String?, test: String?, certificate: String): ReleaseText? {
    val latest = stable?.let { ReleaseText(it, Channel.STABLE) }
    val testCode = test?.let { readRelease(it, certificate) }?.versionCode ?: return latest
    if (stable == null) return ReleaseText(test, Channel.TEST)
    val stableCode = readRelease(stable, certificate)?.versionCode ?: return latest
    return if (testCode > stableCode) ReleaseText(test, Channel.TEST) else latest
}

/** What an installation does once the look for updates before it is over. */
internal enum class AfterLook {
    /** It goes on, and brings the newer Duskcord if there is one. */
    GO_ON,

    /** It ends before it changed anything, as the user decides first. The first screen shows what was found. */
    SHOW,
}

/**
 * [known] is the update that the launcher knew of when the user started the installation, and [found] is the one
 * after the look. A new launcher comes first, as it brings its own Duskcord with it. Not with [isChosen], which
 * says that the user chose the Discord version themselves, on a screen that has no word about a new launcher.
 *
 * [asksFirst] says that the user is on mobile data, wants a question before a download over it, and got none, as
 * this installation had nothing to download. It has now if the look found a Duskcord, or if [isNewDiscord] says
 * that the newest Discord changed with it.
 */
internal fun afterLook(
    known: Update?,
    found: Update?,
    isNewDiscord: Boolean,
    asksFirst: Boolean,
    isChosen: Boolean = false,
): AfterLook = when {
    found is Update.Launcher && known !is Update.Launcher && !isChosen -> AfterLook.SHOW
    asksFirst && (isNewDiscord || found is Update.Parts && known !is Update.Parts) -> AfterLook.SHOW
    else -> AfterLook.GO_ON
}

/** Gets update.json of the latest release of [repository]. Returns null if there is no release yet. */
internal fun Opener.fetchRelease(repository: String): String? =
    fetchUpdateFile("https://github.com/$repository/releases/latest/download/update.json")

/**
 * Tag of the release that holds update.json of the newest test build. It is a pre-release, so it never becomes
 * the latest one either. The files that update.json names are in the release of the test build itself.
 */
internal const val TEST_BUILDS_TAG = "test-builds"

/** Gets update.json of the newest test build of [repository]. Returns null if there is none. */
internal fun Opener.fetchTestRelease(repository: String): String? =
    fetchUpdateFile("https://github.com/$repository/releases/download/$TEST_BUILDS_TAG/update.json")

private fun Opener.fetchUpdateFile(url: String): String? = getIfThere(url) { input ->
    val bytes = input.readAtMost(MAX_METADATA_BYTES)
        ?: throw ProblemException(Problem.UPDATE_INVALID, "update.json is too large")
    bytes.decodeToString()
}

/**
 * Downloads [file] to [target], and deletes it again if it isn't exactly what the release describes.
 * Files above [pieceBytes] come in pieces of that size, over several connections at once. Returns how many it used.
 */
internal fun Opener.download(
    file: ReleaseFile,
    target: File,
    tries: Int = DiscordDownload.TRIES,
    pieceBytes: Long = PieceDownload.PIECE_BYTES,
    onProgress: (Long) -> Unit,
): Int {
    fun requireDigest(digest: String) {
        if (!digest.equals(file.sha256, ignoreCase = true)) {
            throw ProblemException(Problem.UPDATE_INVALID, "The digest is wrong")
        }
    }
    fun deletePieces() = PieceDownload.piecesOf(target.parentFile, target.name).forEach { it.delete() }
    try {
        if (file.size > pieceBytes) {
            try {
                val used = PieceDownload(this, file.url, target, file.size, target.name, pieceBytes, tries = tries)
                    .run(onProgress)
                requireDigest(sha256(target))
                return used
            } catch (_: NoRangesException) {
                // This server only sends whole files, so it goes on below.
                deletePieces()
            } catch (e: WrongSizeException) {
                throw ProblemException(Problem.UPDATE_INVALID, e.message, e)
            } catch (e: IOException) {
                throw ProblemException(Problem.UPDATE_UNREACHABLE, e.toString(), e)
            }
        }
        get(file.url) { input ->
            target.outputStream().use { requireDigest(input.copyExactly(file.size, it::write, onProgress)) }
        }
        return 1
    } catch (e: Exception) {
        target.delete()
        deletePieces()
        throw e
    }
}

/** Makes sure that [apk] is [packageName] in version [versionCode], signed with the launcher's own key. */
internal fun checkUpdate(apk: File, packageName: String, versionCode: Long, certificate: String) {
    val info = try {
        readApkInfo(apk)
    } catch (e: ProblemException) {
        throw ProblemException(Problem.UPDATE_INVALID, e.message, e)
    }
    if (info.packageName != packageName || info.versionCode != versionCode) {
        throw ProblemException(Problem.UPDATE_INVALID, "The APK is ${info.packageName} ${info.versionCode}")
    }
    if (verifiedSigners(apk) != setOf(certificate)) {
        throw ProblemException(Problem.UPDATE_INVALID, "The APK is signed with another key")
    }
}

private const val MAX_METADATA_BYTES = 64 * 1024
