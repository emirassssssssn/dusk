package app.duskcord.launcher

import java.time.Instant

/** A modded Discord that the launcher can make. */
internal data class Offer(val discord: DiscordVersion, val moduleName: String, val moduleCode: Long)

/** The newest Discord of each channel, and how the last look at the servers for it went. */
internal data class Latest(
    val versions: Map<DiscordChannel, DiscordVersion> = emptyMap(),
    val isRunning: Boolean = false,
    /** When the servers last answered. */
    val at: Instant? = null,
    val failure: Failure? = null,
)

/** Everything that the screens show. */
internal data class State(
    val installed: Installed? = null,
    /** What the launcher can make without an update. Null until the first look. */
    val offer: Offer? = null,
    val ready: ReadyInstall? = null,
    val update: Update? = null,
    val check: Check = Check(),
    val news: News = News(),
    /** The installation that runs, or the last one until the user leaves it. */
    val run: Run? = null,
    val task: Task? = null,
    /** What went wrong with the last [task]. */
    val failure: Failure? = null,
    /** How much space the kept downloads take. */
    val downloadedBytes: Long = 0,
    /** How much of it belongs to a download that was interrupted. */
    val partialBytes: Long = 0,
    /** Whether Discord doesn't have to be downloaded for [target]. */
    val hasDiscord: Boolean = false,
    /** Which Discord versions the user wants. */
    val track: DiscordTrack = DiscordTrack.TESTED,
    /** Whether updates bring test builds too. */
    val testBuilds: Boolean = false,
    val latest: Latest = Latest(),
    /** The Discord version of the installation that runs, or ran last, until the user has seen how it ended. */
    val building: DiscordVersion? = null,
) {
    /** The Discord version that Duskcord is tested with: that of an update, or of the launcher's own Duskcord. */
    val tested: DiscordVersion?
        get() = (update as? Update.Parts)?.discord ?: offer?.discord

    /**
     * What the main button installs: the newest Duskcord, on the Discord that [track] wants, but never on an older one
     * than is installed. An update is only downloaded after that.
     */
    val target: Offer?
        get() {
            val offer = offer ?: return null
            val discord = discordTarget(track, tested!!, latest.versions, installed?.discord)
            return (update as? Update.Parts)?.run { Offer(discord, versionName, versionCode) }
                ?: offer.copy(discord = discord)
        }

    /** The Discord version whose files an installation downloads now, or the main button would. */
    val downloading: DiscordVersion?
        get() = run?.let { building } ?: target?.discord

    val isBusy: Boolean get() = task != null || run?.isRunning == true

    /** Whether the update of Duskcord is a test build. */
    val hasTestUpdate: Boolean
        get() = (update as? Update.Parts)?.channel == Channel.TEST

    /**
     * Whether the installed Duskcord is newer than the latest release, as a test build is. Only known after a look
     * for updates.
     */
    val hasTestBuild: Boolean
        get() {
            val module = installed?.module ?: return false
            return check.stableCode?.let { module.versionCode > it } == true
        }

    /** Whether [run] got as far as [ready]. Files that were there before it could be of another version. */
    val isPrepared: Boolean
        get() = ready != null && (run == null || run.stage >= Stage.BUILDING && run.kind != Run.Kind.LAUNCHER)

    /** Whether Android would refuse [ready] as an update of what is installed. */
    val needsRemoval: Boolean
        get() = ready != null && installed != null && (!installed.ours || installed.discord.code > ready.versionCode)

    val situation: Situation
        get() {
            val target = target
            return when {
                run?.isRunning == true -> Situation.WORKING
                target == null -> Situation.LOADING
                ready != null -> if (needsRemoval) Situation.NEEDS_REMOVAL else Situation.READY
                installed == null -> if (partialBytes > 0) Situation.INTERRUPTED else Situation.NOT_INSTALLED
                hasNewer(installed, target) -> Situation.OUTDATED
                else -> Situation.INSTALLED
            }
        }
}

private fun hasNewer(installed: Installed, target: Offer) =
    installed.discord.code < target.discord.code || (installed.module?.versionCode ?: 0) < target.moduleCode

/** What the home screen is about, and so what its main button does. */
internal enum class Situation {
    LOADING,
    WORKING,
    NOT_INSTALLED,

    /** Same, but a part of Discord is downloaded already. */
    INTERRUPTED,

    /** A modded Discord waits to be installed. */
    READY,

    /** Same, but the installed one has to go first. */
    NEEDS_REMOVAL,

    /** There is a newer Discord or a newer Duskcord. */
    OUTDATED,
    INSTALLED,
}

/** Work that doesn't need a screen of its own. */
internal enum class Task { REMOVING, CLEARING }

/** The search for updates. */
internal data class Check(
    val isRunning: Boolean = false,
    /** When it last worked. */
    val at: Instant? = null,
    val failure: Failure? = null,
    /** False if nothing was released yet, and null before the first look. */
    val hasRelease: Boolean? = null,
    /** Version code of the latest release, which is never a test build. Kept from the last look that worked. */
    val stableCode: Long? = null,
)

/** What is written about the latest release. */
internal data class News(
    val isLoading: Boolean = false,
    val notes: Notes? = null,
    /** Where the release of [notes] comes from. */
    val channel: Channel = Channel.STABLE,
    /** Duskcord's latest commits, the newest first. */
    val changes: List<Commit> = emptyList(),
    val hasFailed: Boolean = false,
)

internal data class Failure(
    val problem: Problem,
    val details: String,
    /** When it can work again, for a limit that ends at a known time. */
    val until: Instant? = null,
)

/** The Git log, as far as it's loaded. */
internal data class History(
    val commits: List<Commit> = emptyList(),
    val overview: Overview = Overview(),
    /** The page that comes next, or null after the first commit. */
    val nextPage: Int? = 1,
    /** The first page, also when the user asks again. */
    val isLoading: Boolean = false,
    val isLoadingMore: Boolean = false,
    /** What went wrong with the last page. */
    val failure: Failure? = null,
    /** Whether that was a page after the first. */
    val isMoreFailed: Boolean = false,
    val details: Map<String, CommitDetails> = emptyMap(),
    val loadingDetails: Set<String> = emptySet(),
    val failedDetails: Map<String, Failure> = emptyMap(),
    /** When GitHub sent the first page. */
    val loadedAt: Instant? = null,
)
