package app.duskcord.launcher

import java.io.IOException
import java.net.HttpURLConnection
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException

/** Discord's release channels. Its version codes say which one a version is on: 352206 is 352.6 on Alpha. */
internal enum class DiscordChannel(val digit: Int, val title: String) {
    STABLE(0, "Stable"),
    BETA(1, "Beta"),
    ALPHA(2, "Alpha"),
    ;

    companion object {
        fun of(code: Long): DiscordChannel? = entries.firstOrNull { it.digit.toLong() == code / 100 % 10 }
    }
}

/** The channel of this version, if its code follows Discord's scheme. */
internal val DiscordVersion.channel: DiscordChannel? get() = DiscordChannel.of(code)

/**
 * The version that [code] stands for, such as 360.9 - Alpha for 360209: the major version, the channel, and the
 * minor version in two digits. Null if [code] can't be one of Discord's.
 */
internal fun discordVersionOf(code: Long): DiscordVersion? {
    if (code !in CODES) return null
    val channel = DiscordChannel.of(code) ?: return null
    return DiscordVersion("${code / 1000}.${code % 100} - ${channel.title}", code)
}

/** What the user typed, as a version. Null if it isn't a version code. */
internal fun parseDiscordVersion(text: String): DiscordVersion? {
    val digits = text.trim()
    if (digits.isEmpty() || digits.length > CODE_LENGTH || !digits.all { it in '0'..'9' }) return null
    return discordVersionOf(digits.toLong())
}

/** Versions of the React Native Discord have six digits. */
private const val CODE_LENGTH = 6
private val CODES = 100_000L..999_999L

/** Which Discord versions the launcher installs and updates to. */
internal enum class DiscordTrack {
    /** The one that this Duskcord is tested with. */
    TESTED,
    STABLE,
    BETA,
    ALPHA,

    /** The highest version of all channels. */
    NEWEST,
    ;

    val channel: DiscordChannel?
        get() = when (this) {
            STABLE -> DiscordChannel.STABLE
            BETA -> DiscordChannel.BETA
            ALPHA -> DiscordChannel.ALPHA
            TESTED, NEWEST -> null
        }

    /** The version that the user wants. Null if it depends on [latest], and that isn't known. */
    fun pick(tested: DiscordVersion, latest: Map<DiscordChannel, DiscordVersion>): DiscordVersion? = when (this) {
        TESTED -> tested
        NEWEST -> latest.values.maxByOrNull { it.code }
        else -> latest[channel]
    }

    companion object {
        fun named(name: String?): DiscordTrack = entries.firstOrNull { it.name == name } ?: TESTED
    }
}

/**
 * The Discord that the launcher installs, as the user wants it with [track]: never older than [installed].
 * Android only installs an older one after the app was removed, which signs the user out, so that has to be their
 * own choice. If what [track] wants isn't known yet, it's what is installed, or else [tested].
 */
internal fun discordTarget(
    track: DiscordTrack,
    tested: DiscordVersion,
    latest: Map<DiscordChannel, DiscordVersion>,
    installed: DiscordVersion?,
): DiscordVersion {
    val wanted = track.pick(tested, latest) ?: return installed ?: tested
    return if (installed != null && installed.code >= wanted.code) installed else wanted
}

/** What the servers know about the newest versions. */
@Serializable
private data class TrackerIndex(val latest: Map<String, Long>)

/**
 * Reads the newest version of each channel from the answer of a server's `/tracker/index`, such as
 * `{"latest":{"alpha":360209,"beta":359123,"stable":359024}}`. Leaves out what doesn't fit its channel.
 */
internal fun readLatest(text: String): Map<DiscordChannel, DiscordVersion> {
    val index = try {
        json.decodeFromString<TrackerIndex>(text)
    } catch (e: SerializationException) {
        throw ProblemException(Problem.DOWNLOAD_INVALID, "The list of versions can't be read", e)
    } catch (e: IllegalArgumentException) {
        throw ProblemException(Problem.DOWNLOAD_INVALID, "The list of versions can't be read", e)
    }
    val latest = DiscordChannel.entries.mapNotNull { channel ->
        val version = index.latest[channel.name.lowercase()]?.let(::discordVersionOf)
        version?.takeIf { it.channel == channel }?.let { channel to it }
    }.toMap()
    if (latest.isEmpty()) throw ProblemException(Problem.DOWNLOAD_INVALID, "The list of versions is empty")
    return latest
}

/** Asks the servers for the newest version of each channel. The second server is for when the first doesn't answer. */
internal fun Opener.fetchLatest(mirrors: List<String> = Discord.MIRRORS): Map<DiscordChannel, DiscordVersion> {
    val failures = mutableListOf<ProblemException>()
    for (mirror in mirrors) {
        try {
            val text = use("$mirror/tracker/index") { connection ->
                when (val status = connection.responseCode) {
                    HttpURLConnection.HTTP_OK -> connection.inputStream.use { it.readAtMost(MAX_INDEX_BYTES) }
                        ?: throw ProblemException(Problem.DOWNLOAD_INVALID, "$mirror: the list is too large")

                    else -> throw ProblemException(Problem.DOWNLOAD_UNREACHABLE, "$mirror: HTTP $status")
                }
            }
            return readLatest(text.decodeToString())
        } catch (e: IOException) {
            failures += ProblemException(Problem.DOWNLOAD_UNREACHABLE, "$mirror: $e", e)
        } catch (e: ProblemException) {
            failures += e
        }
    }
    val failure = failures.firstOrNull() ?: throw ProblemException(Problem.DOWNLOAD_UNREACHABLE, "No servers")
    failures.drop(1).forEach(failure::addSuppressed)
    throw failure
}

private const val MAX_INDEX_BYTES = 64 * 1024

/** The newest versions, as text for the preferences, such as "stable=359024,beta=359123,alpha=360209". */
internal fun latestToText(latest: Map<DiscordChannel, DiscordVersion>): String =
    latest.entries.joinToString(",") { (channel, version) -> "${channel.name.lowercase()}=${version.code}" }

internal fun latestOfText(text: String?): Map<DiscordChannel, DiscordVersion> =
    text.orEmpty().split(',').mapNotNull { pair ->
        val channel = DiscordChannel.entries.firstOrNull { it.name.lowercase() == pair.substringBefore('=') }
        val version = pair.substringAfter('=', "").toLongOrNull()?.let(::discordVersionOf)
        if (channel != null && version?.channel == channel) channel to version else null
    }.toMap()
