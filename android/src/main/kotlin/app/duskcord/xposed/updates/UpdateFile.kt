package app.duskcord.xposed.updates

import java.net.URI

/** Largest update file that is read. A real one is a few kilobytes. */
internal const val MAX_UPDATE_FILE_BYTES = 256 * 1024

/** Owner and name as GitHub allows them, then the file of the newest release. */
private val UpdateFilePath =
    Regex("^/[A-Za-z0-9][A-Za-z0-9-]{0,38}/([A-Za-z0-9._-]{1,100})/releases/latest/download/update\\.json$")

/**
 * Returns whether [url] is the `update.json` of the newest release of a repository on GitHub.
 * The loader fetches nothing else for the update check, whoever asks.
 */
internal fun isUpdateFileUrl(url: String): Boolean {
    val uri = runCatching { URI(url) }.getOrNull() ?: return false
    // The whole authority, so that a port or a user name is refused too
    if (uri.scheme != "https" || uri.rawAuthority != "github.com") return false
    if (uri.rawQuery != null || uri.rawFragment != null) return false

    val name = UpdateFilePath.matchEntire(uri.rawPath.orEmpty())?.groupValues?.get(1) ?: return false
    return name != "." && name != ".."
}

/** What a fetch of the update file gave. Reasons are words that the app turns into texts. */
internal sealed class UpdateFileResult {
    class Found(val text: String) : UpdateFileResult()

    /** The repository has no release yet, or its newest one has no update file. */
    object Missing : UpdateFileResult()

    class Failed(val reason: String, val status: Int? = null) : UpdateFileResult()

    fun toNativeMap(): Map<String, Any?> = when (this) {
        is Found -> mapOf("state" to "found", "text" to text)
        Missing -> mapOf("state" to "missing")
        is Failed -> mapOf("state" to "failed", "reason" to reason, "status" to status)
    }

    companion object {
        const val REFUSED = "refused"
        const val TOO_LARGE = "too-large"
        const val TIMEOUT = "timeout"
        const val NETWORK = "network"
        const val HTTP = "http"
    }
}

/**
 * Reads at most [MAX_UPDATE_FILE_BYTES] with [read], which fills a part of the buffer and returns how many bytes it
 * put there, or a negative number at the end.
 *
 * @return The bytes, or `null` if there are more than the limit.
 */
internal inline fun readCapped(max: Int = MAX_UPDATE_FILE_BYTES, read: (ByteArray, Int, Int) -> Int): ByteArray? {
    // One more than the limit tells a file at the limit from a longer one
    val buffer = ByteArray(max + 1)
    var size = 0
    while (size < buffer.size) {
        val count = read(buffer, size, buffer.size - size)
        if (count < 0) break
        size += count
    }
    return if (size > max) null else buffer.copyOf(size)
}
