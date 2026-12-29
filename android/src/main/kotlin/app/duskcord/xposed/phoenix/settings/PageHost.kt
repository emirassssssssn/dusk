package app.duskcord.xposed.phoenix.settings

import app.duskcord.xposed.intl.Language
import app.duskcord.xposed.phoenix.PhoenixLog
import app.duskcord.xposed.updates.ChangelogEntry
import app.duskcord.xposed.updates.UpdatesState

/** Why the last update check failed: a reason of `UpdateFileResult`, and the status of an HTTP error. */
internal data class UpdateFailure(val reason: String, val status: Int? = null)

/** What the updates page shows. */
internal data class UpdatesView(
    val state: UpdatesState,
    val checking: Boolean = false,
    val failure: UpdateFailure? = null,
)

/**
 * What the console shows. [version] grows with every line, so the page knows when to draw them again. While [paused],
 * [lines] stay as they were, and [waiting] lines came after them. [fileFailure] says why the log file stopped.
 */
internal data class ConsoleView(
    val lines: List<PhoenixLog.Line>,
    val version: Long,
    val filter: ConsoleFilter = ConsoleFilter.ALL,
    val paused: Boolean = false,
    val waiting: Int = 0,
    val fileFailure: String? = null,
)

/** The buttons of the console that pick the lines it shows. Phoenix's lines have no debug level. */
internal enum class ConsoleFilter(val level: PhoenixLog.Level?) {
    ALL(null),
    ERROR(PhoenixLog.Level.ERROR),
    WARN(PhoenixLog.Level.WARN),
    INFO(PhoenixLog.Level.INFO),
    DEBUG(null),
    ;

    fun shows(line: PhoenixLog.Line) = when (this) {
        ALL -> true
        DEBUG -> false
        else -> line.level == level
    }
}

/** Links of the main page. */
internal data class Links(val discordServer: String, val sourceCode: String?)

/**
 * What Duskcord's pages in Phoenix show and do. Its calls must return quickly, as they run on the thread of Phoenix's
 * core. Work that takes longer runs in the background, and the pages show its result when the screen ticks.
 */
internal interface PageHost {
    val texts: PageTexts
    val versions: Versions
    val links: Links

    /** `file://` addresses of Duskcord's icon and logo, or null if they couldn't be saved where Phoenix finds them. */
    val icon: String?
    val logo: String?

    fun preference(preference: Preference): Boolean

    /** Whether Duskcord runs with only its default plugins, until the next start. */
    val recovery: Boolean

    /**
     * Whether Duskcord's JS engine stays off after Phoenix closed by a crash with it. Plugins don't run in Phoenix
     * then, and these pages show in place of the ones that the engine draws.
     */
    val engineOff: Boolean
    val developerMode: Boolean
    fun enabledPlugins(): Int

    /** Null if this Discord has no network engine. Its report is null while the engine doesn't run. */
    fun network(): NetworkView?
    fun chosenLanguage(): Language?
    fun updates(): UpdatesView
    fun changelog(): List<ChangelogEntry>
    fun crashes(): Loaded<CrashesView>
    fun logFiles(): Loaded<LogFilesView>
    fun logText(name: String): Loaded<LogText>
    fun license(): Loaded<String>
    fun console(): ConsoleView
    fun plugins(): Loaded<PluginsView>

    /** How the plugins page filters and sorts its list, until the app closes. */
    fun pluginFilter(): PluginFilter
    fun themes(): Loaded<ThemesView>
    fun styles(): Loaded<StylesView>

    /** [page] opens, so what it shows is read again. */
    fun opened(page: PageId)

    /** Whether what [page] shows is gone, like a log file that the user deleted. The page then closes. */
    fun gone(page: PageId): Boolean

    /** Does [action], or starts it. The pages show its result when it changes what they show. */
    fun act(action: PageAction)
}
