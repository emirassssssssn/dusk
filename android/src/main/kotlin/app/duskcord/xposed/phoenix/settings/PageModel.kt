package app.duskcord.xposed.phoenix.settings

import app.duskcord.xposed.intl.Language
import app.duskcord.xposed.network.engine.NetworkReport
import app.duskcord.xposed.phoenix.PhoenixLog
import app.duskcord.xposed.phoenix.ui.Press

/** A page of Duskcord in Phoenix's settings. The pages follow Duskcord's section in the other client. */
internal sealed interface PageId {
    /** The page that the row "Duskcord" opens, with the card and the groups of rows. */
    data object Main : PageId
    data object Plugins : PageId

    /** The options of one plugin, like the sheet that a press on its card opens in the other client. */
    data class Plugin(val id: String) : PageId

    /** The dependencies of a plugin, or the plugins that depend on it with [dependents]. */
    data class PluginRelations(val id: String, val dependents: Boolean) : PageId

    /** How the plugins page filters and sorts its list. */
    data object PluginFilters : PageId
    data object Themes : PageId
    data object Styles : PageId
    data object Network : PageId
    data object LanguageChoice : PageId
    data object Updates : PageId

    /** The changes of one version, from the changelog that comes with Duskcord. */
    data object CrashLog : PageId
    data class CrashEntry(val key: String) : PageId
    data object LogFiles : PageId
    data class LogFile(val name: String) : PageId
    data object License : PageId
    data object Console : PageId
}

/** What a press on one of Duskcord's views in Phoenix's settings does. */
internal sealed interface SettingsPress : Press {
    data class Open(val page: PageId) : SettingsPress
    data object Back : SettingsPress
    data class Do(val action: PageAction) : SettingsPress
}

/** Work that a press asks of the app. [PageHost.act] does it, and the pages show the result. */
internal sealed interface PageAction {
    data class OpenUrl(val url: String) : PageAction
    data class Copy(val text: String) : PageAction
    data class SetPreference(val preference: Preference, val on: Boolean) : PageAction
    data class SetDeveloperMode(val on: Boolean) : PageAction
    data class SetEngine(val on: Boolean) : PageAction
    data class SetSecureDns(val on: Boolean) : PageAction
    data object RecheckEngine : PageAction
    data object CopyDiagnostics : PageAction
    data class ChooseLanguage(val language: Language?) : PageAction
    data object OpenLauncher : PageAction
    data object CheckForUpdates : PageAction
    data object Reload : PageAction

    /** Lets Duskcord's JS engine start again after a crash turned it off, and restarts the app. */
    data object TurnEngineOn : PageAction
    data object EnterRecoveryMode : PageAction
    data object RefreshCrashes : PageAction
    data object CopyCrashReport : PageAction
    data class CopyCrashEntry(val key: String) : PageAction
    data object ClearCrashes : PageAction
    data object RefreshLogFiles : PageAction
    data object DeleteAllLogFiles : PageAction
    data class SaveLogFile(val name: String) : PageAction
    data class CopyLogFile(val name: String) : PageAction
    data class DeleteLogFile(val name: String) : PageAction
    data class SetPluginEnabled(val id: String, val on: Boolean) : PageAction
    data class ClearPluginData(val id: String) : PageAction
    data class UninstallPlugin(val id: String) : PageAction
    data class SetUpdatesAllowed(val id: String, val allowed: Boolean) : PageAction
    data class SetPluginFilter(val filter: PluginFilter) : PageAction

    /** Chooses a theme of Duskcord, or Discord's own colors with null. */
    data class ChooseTheme(val id: String?) : PageAction
    data class CopyTheme(val id: String) : PageAction
    data class RemoveTheme(val id: String) : PageAction
    data object TurnOffStyles : PageAction
    data object CopyStyles : PageAction
    data object ClearStyles : PageAction

    /** Shows what changed in a release, in a window like the other client's. */
    data class ShowRelease(val version: String) : PageAction

    /** Shows only the console's lines that [filter] picks. */
    data class ShowConsoleFilter(val filter: ConsoleFilter) : PageAction

    /** Holds the console's lines still while [paused], as new ones wait. */
    data class SetConsolePaused(val paused: Boolean) : PageAction

    /** Shows the whole of a line of the console in a window, with its source. */
    data class ShowConsoleLine(val line: PhoenixLog.Line) : PageAction
    data object CopyConsole : PageAction
    data object ClearConsole : PageAction
}

/**
 * The switches of Duskcord's own features, in `files/duskcord/preferences.json`. Both clients use the same file. It
 * holds only the values that differ from [default], as the other client writes it.
 */
internal enum class Preference(val key: String, val default: Boolean) {
    CHECK_FOR_UPDATES("checkForUpdates", true),
    PLUGIN_CARDS("pluginCards", true),
    THEME_CARDS("themeCards", true),
    LEAVE_VOICE_ON_CLOSE("leaveVoiceOnClose", false),
    TURN_OFF_BROKEN_PLUGINS("turnOffBrokenPlugins", true),
    SAVE_LOGS("saveLogs", false),
}

/** The versions that the main page lists. */
internal data class Versions(
    /** Duskcord's version, like `1.17.4`. */
    val installed: String,
    /** Duskcord's version with the commit of its bundle, like `1.17.4-ed91c2c`. */
    val full: String,
    /** `production` or `development`. */
    val environment: String,
    /** The loader's name and version, like `DuskcordAndroid (1.17.4)`. */
    val loader: String,
    val discord: String,
    val android: String,
)

/** What the network page shows. [report] is null while the engine doesn't run. */
internal class NetworkView(val report: NetworkReport?) {
    /** The report has no equality of its own, so the page compares its text, and the values of its two switches. */
    private val shown = report?.let { listOf(it.toText(), it.consent, it.secureDnsAllowed) }

    override fun equals(other: Any?) = other is NetworkView && other.shown == shown

    override fun hashCode() = shown.hashCode()
}

/** A saved log file, as the log files page lists it. */
internal data class LogFileView(val name: String, val size: Long, val modified: Long, val current: Boolean)

/** The log files, newest first, and whether the switch that writes them is on. */
internal data class LogFilesView(val files: List<LogFileView>, val saving: Boolean)

/** The end of a log file. [cut] says that the file has more before it. */
internal data class LogText(val text: String, val cut: Boolean)

/** What the crash log page shows. */
internal data class CrashesView(val entries: List<CrashEntry>, val exitsSupported: Boolean)

/** A state that loads in the background: [Loading] first, then a value or a reason why it failed. */
internal sealed interface Loaded<out T> {
    data object Loading : Loaded<Nothing>
    data class Ready<T>(val value: T) : Loaded<T>
    data class Failed(val reason: String) : Loaded<Nothing>
}

/** Where an installed plugin comes from. */
internal enum class PluginOrigin { BUILT_IN, SIDELOADED, REPOSITORY }

/** An installed plugin that another one names, as the lists of dependencies and dependents show it. */
internal data class RelatedPlugin(val id: String, val name: String, val icon: String, val version: String)

/** A plugin that another one names in its manifest. [plugin] is null if it isn't installed. */
internal data class DependencyView(val id: String, val plugin: RelatedPlugin?, val range: String, val optional: Boolean)

/** An installed plugin, as the plugins page lists it. Its texts are as its manifest has them. */
internal data class PluginView(
    val id: String,
    val name: String,
    val description: String,
    /** Who made it, as its manifest writes it, like `Name <ID>`. */
    val author: String?,
    /** The people who helped make it, as its manifest writes them. */
    val contributors: List<String>,
    val version: String,
    /** The version of an update that the next start runs, if it differs from [version]. */
    val pendingVersion: String?,
    /** An icon of Phoenix, like the one of the plugin in the other client. */
    val icon: String,
    val internal: Boolean,
    val essential: Boolean,
    val enabled: Boolean,
    val origin: PluginOrigin,
    /** The name and address of the repository, for [PluginOrigin.REPOSITORY]. */
    val repository: String?,
    /** The channel of the repository that it follows, or null without a repository or while its updates are paused. */
    val channel: String?,
    /** Uninstalling restores the built-in version. */
    val hasStub: Boolean,
    /** Its updates are paused. */
    val held: Boolean,
    /** A change of it applies after a reload. */
    val pendingReload: Boolean,
    /** An update of it applies after a reload. */
    val pendingUpdate: Boolean,
    /** It failed to load, so it doesn't run in this start. */
    val failed: Boolean,
    /** Its errors in this start, each as the other client copies it. */
    val errors: List<String>,
    /** Names of its flags in the slot that the next start uses, like `Enabled`. */
    val flags: List<String>,
    /** Names of its internal flags, like `Essential`. */
    val internalFlags: List<String>,
    /** Its dependencies that are installed: the required ones, and the optional ones that are on. */
    val dependencies: List<DependencyView>,
    /** Its dependencies that aren't installed, or that are optional and not in a version that it takes. */
    val unsatisfied: List<DependencyView>,
    /** The plugins that need it, and the ones that use it while it is on. */
    val dependents: List<RelatedPlugin>,
)

/**
 * The installed plugins. [updates] counts the plugins with an update that waits, and [changes] the plugins that the
 * user turned on or off in Phoenix or that wait for a reload.
 */
internal data class PluginsView(val plugins: List<PluginView>, val updates: Int, val changes: Int)

/** A filter of the plugins page, as the other client has them. */
internal enum class PluginFilterKind {
    ENABLED,
    DISABLED,
    HAS_ERRORS,
    PENDING_RELOAD,
    PENDING_UPDATE,
    CONFIGURABLE,
    INTERNAL,
}

/** An order of the plugins page. */
internal enum class PluginSort { NAME, ENABLED_FIRST }

/** How the plugins page filters and sorts its list. The default shows the plugins that the user can turn on or off. */
internal data class PluginFilter(
    val kinds: Set<PluginFilterKind> = setOf(PluginFilterKind.CONFIGURABLE),
    val matchAll: Boolean = true,
    val sort: PluginSort = PluginSort.NAME,
    val reverse: Boolean = false,
)

/**
 * Where a theme that the user added comes from: `repository`, `clipboard`, `file` or `chat`. [repositoryName] is the
 * name of the [repository], if Duskcord knows it.
 */
internal data class ThemeOrigin(val kind: String, val repository: String? = null, val repositoryName: String? = null)

/** A theme, as the themes page lists it. */
internal data class ThemeView(
    val id: String,
    val name: String,
    val author: String?,
    val version: String,
    /** In English for a theme of Duskcord, see [PageTexts.themeDescription]. */
    val description: String?,
    val builtIn: Boolean,
    val origin: ThemeOrigin?,
    val hasStyles: Boolean,
    /** Whether the theme has settings of its own. Only an added theme can have them. */
    val hasSettings: Boolean = false,
)

/** The themes and the one in use, or null for Discord's own colors. */
internal data class ThemesView(val active: String?, val builtIn: List<ThemeView>, val added: List<ThemeView>) {
    val activeTheme get() = active?.let { id -> (builtIn + added).firstOrNull { it.id == id } }
}

/** The user's rules of the style engine, and whether styles are on. */
internal data class StylesView(val enabled: Boolean, val sheet: String)
