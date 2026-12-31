package app.duskcord.xposed.phoenix.settings

import android.app.Activity
import android.app.ActivityManager
import android.app.AlertDialog
import android.app.ApplicationExitInfo
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.text.style.StyleSpan
import android.text.style.TypefaceSpan
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import app.duskcord.Logger
import app.duskcord.plugins.BundleManifest
import app.duskcord.plugins.PluginFlags
import app.duskcord.plugins.PluginManifest
import app.duskcord.plugins.PluginStatesStore
import app.duskcord.plugins.repos.SourcesStore
import app.duskcord.reloadApp
import app.duskcord.xposed.BuildConfig
import app.duskcord.xposed.DuskcordConstants
import app.duskcord.xposed.crashes.CrashList
import app.duskcord.xposed.crashes.CrashStore
import app.duskcord.xposed.intl.Language
import app.duskcord.xposed.intl.LanguageFile
import app.duskcord.xposed.logs.LogFiles
import app.duskcord.xposed.phoenix.Phoenix
import app.duskcord.xposed.phoenix.PhoenixLog
import app.duskcord.xposed.phoenix.js.DataUri
import app.duskcord.xposed.phoenix.ui.LayoutColors
import app.duskcord.xposed.tweaks.SCREEN_LOG_ENTRIES
import app.duskcord.xposed.tweaks.STORAGE_PERMISSION_ERROR
import app.duskcord.xposed.tweaks.bundleManifest
import app.duskcord.xposed.tweaks.exportLog
import app.duskcord.xposed.tweaks.fetchUpdateFile
import app.duskcord.xposed.tweaks.networkController
import app.duskcord.xposed.tweaks.openLauncher
import app.duskcord.xposed.tweaks.plugins.PluginsWithoutJS
import app.duskcord.xposed.tweaks.plugins.internal.InternalPluginFlags
import app.duskcord.xposed.tweaks.plugins.internal.internalPluginOf
import app.duskcord.xposed.tweaks.plugins.pluginErrors
import app.duskcord.xposed.tweaks.plugins.pluginPaths
import app.duskcord.xposed.tweaks.plugins.pluginRegistry
import app.duskcord.xposed.tweaks.readExits
import app.duskcord.xposed.updates.CHANGE_GROUPS
import app.duskcord.xposed.updates.ChangelogEntry
import app.duskcord.xposed.updates.ReleaseInfo
import app.duskcord.xposed.updates.UpdateFileResult
import app.duskcord.xposed.updates.UpdatesState
import app.duskcord.xposed.updates.availableUpdate
import app.duskcord.xposed.updates.changesIn
import app.duskcord.xposed.updates.parseChangelog
import app.duskcord.xposed.updates.parseRelease
import app.duskcord.xposed.updates.readUpdatesState
import app.duskcord.xposed.updates.releasesPageUrl
import app.duskcord.xposed.updates.updateFileUrl
import app.duskcord.xposed.updates.writeUpdatesState
import kotlinx.coroutines.runBlocking
import java.io.File
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/** How often the update check asks, as `CheckIntervalMs` of the other client. */
private const val CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000L

/** The plugin whose switch is "Developer mode". */
private const val DEVELOPER_MODE_PLUGIN = "duskcord.api.hidden"

/** Space around the content of a dialog with boxes, as Android's dialogs have it. */
private const val DIALOG_PADDING_DP = 20

/**
 * What Duskcord's pages in Phoenix show and do, with the app's own parts and in the files of the other client. Reading
 * and writing runs on a thread of its own, and the pages show its result when the screen ticks. Dialogs, toasts and the
 * clipboard run on the main thread.
 *
 * Plugin changes go to the slot that the next start of the other client uses, see [PluginsWithoutJS].
 */
internal class AndroidPageHost(
    private val context: Context,
    private val log: Logger,
    private val logFiles: LogFiles,
    private val dataDir: String,
    /** Opens Phoenix's log file with true, and closes it with false. */
    private val saveLogs: (Boolean) -> Unit,
    /** The activity on the screen, for dialogs. */
    private val activity: () -> Activity?,
    /** A file of the module's `assets/phoenix`, or null. */
    asset: (String) -> ByteArray?,
    /** Whether a crash turned Duskcord's JS engine off, and what lets it start again. */
    override val engineOff: Boolean = false,
    private val allowEngine: () -> Unit = {},
    /** Hears the theme that is on after the user chose or removed one here, by its id. Null is Discord's own colors. */
    private val themeChosen: (String?) -> Unit = {},
) : PageHost {
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor { task ->
        Thread(task, "Duskcord Phoenix pages").apply { isDaemon = true }
    }
    private val files = File(dataDir, DuskcordConstants.FILES_DIR)
    private val languageFile = LanguageFile(File(files, "language.json"))
    private val preferencesFile = PreferencesFile(File(files, "preferences.json"))
    private val themesFile = ThemesFile(File(files, "themes.json"))
    private val stylesFile = StylesFile(File(files, "styles.json"))
    private val updatesFile = File(files, "updates.json")
    private val crashStore = CrashStore(File(files, "crashes"))

    /** The update file of the newest release in the repository that this build names. The other client asks too. */
    private val updateFile = updateFileUrl(BuildConfig.SOURCE_REPOSITORY_URL)

    /** The page of the newest release, for a phone without the launcher. */
    private val releasesPage = releasesPageUrl(BuildConfig.SOURCE_REPOSITORY_URL)

    @Volatile
    private var language: Language = languageFile.read()

    @Volatile
    private var chosen: Language? = languageFile.chosen()

    @Volatile
    private var preferences: Map<Preference, Boolean> = preferencesFile.read()

    @Volatile
    private var updatesView = UpdatesView(readUpdatesState(updatesFile.readTextOrNull()))

    @Volatile
    private var crashesState: Loaded<CrashesView> = Loaded.Loading

    /** What the crash log page shows, as read, for copies in English. */
    @Volatile
    private var crashList: CrashList? = null

    @Volatile
    private var logFilesState: Loaded<LogFilesView> = Loaded.Loading
    private val logTexts = ConcurrentHashMap<String, Loaded<LogText>>()

    @Volatile
    private var pluginsState: Loaded<PluginsView> = Loaded.Loading

    @Volatile
    private var filter = PluginFilter()

    @Volatile
    private var themesState: Loaded<ThemesView> = Loaded.Loading

    @Volatile
    private var stylesState: Loaded<StylesView> = Loaded.Loading

    @Volatile
    private var enabledCount = 0

    @Volatile
    private var developerModeOn = false

    @Volatile
    private var consoleFilter = ConsoleFilter.ALL

    /** The console's lines and version when the user paused it, or null while it runs. */
    @Volatile
    private var pausedConsole: Pair<List<PhoenixLog.Line>, Long>? = null

    /** Whether each plugin was on when the pages first read it, to count what the user changed. */
    private val firstSeen = HashMap<String, Boolean>()

    /** Pages that close at the next tick, like the options of a plugin whose data the user cleared. */
    private val closing: MutableSet<PageId> = ConcurrentHashMap.newKeySet()

    /** The names of Phoenix's icons. Read on [worker] when the plugins are read first. */
    private var knownIcons: Set<String>? = null

    override val versions = Versions(
        installed = DuskcordConstants.LOADER_VERSION,
        full = "${runCatching { bundleManifest.version }.getOrDefault(DuskcordConstants.LOADER_VERSION)}-" +
            BuildConfig.BUNDLE_COMMIT,
        environment = if (BuildConfig.DEBUG) "development" else "production",
        loader = "${DuskcordConstants.LOADER_NAME} (${DuskcordConstants.LOADER_VERSION})",
        discord = discordVersion(),
        android = "Android ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT})",
    )

    override val links = Links(BuildConfig.SUPPORT_SERVER_URL, BuildConfig.SOURCE_REPOSITORY_URL.ifEmpty { null })

    override val icon = moduleImage(asset, "DuskcordIcon.webp")
    override val logo = moduleImage(asset, "DuskcordLogo.webp")

    private val changelogEntries: List<ChangelogEntry> =
        asset("changelog.json")?.let { runCatching { parseChangelog(it.decodeToString()) }.getOrNull() }.orEmpty()

    private val licenseText: Loaded<String> =
        asset("LICENSE")?.let { Loaded.Ready(it.decodeToString()) } ?: Loaded.Failed("The license is missing")

    init {
        background("Failed to read Duskcord's plugins") { loadPlugins() }
        if (preference(Preference.CHECK_FOR_UPDATES) && isCheckDue(updatesView.state, System.currentTimeMillis())) {
            checkForUpdates(fromPage = false)
        }
    }

    // region What the pages read

    override val texts: PageTexts get() = language.pageTexts
    override val recovery: Boolean get() = PluginStatesStore.isDefaultsBoot
    override val developerMode: Boolean get() = developerModeOn

    override fun preference(preference: Preference) = preferences[preference] ?: preference.default
    override fun enabledPlugins() = enabledCount
    override fun chosenLanguage() = chosen
    // As many log lines as the other client's page shows
    override fun network(): NetworkView? =
        networkController?.let { NetworkView(it.engine.report(logLimit = SCREEN_LOG_ENTRIES)) }
    override fun updates() = updatesView
    override fun changelog() = changelogEntries
    override fun crashes() = crashesState
    override fun logFiles() = logFilesState
    override fun logText(name: String) = logTexts[name] ?: Loaded.Loading
    override fun license() = licenseText
    override fun plugins() = pluginsState
    override fun pluginFilter() = filter
    override fun themes() = themesState
    override fun styles() = stylesState

    override fun console(): ConsoleView {
        val (lines, version) = Phoenix.log.snapshot()
        val paused = pausedConsole
        return ConsoleView(
            lines = paused?.first ?: lines,
            version = paused?.second ?: version,
            filter = consoleFilter,
            paused = paused != null,
            // Every line adds one to the version, and clearing the console runs it again
            waiting = paused?.let { (version - it.second).coerceIn(0, Int.MAX_VALUE.toLong()).toInt() } ?: 0,
            fileFailure = Phoenix.log.failure,
        )
    }

    override fun opened(page: PageId) {
        when (page) {
            PageId.CrashLog -> background("Failed to read the crash log") { loadCrashes() }
            PageId.LogFiles -> background("Failed to list the log files") { loadLogFiles() }
            is PageId.LogFile -> background("Failed to read a log file") { loadLogText(page.name) }
            PageId.Plugins -> background("Failed to read Duskcord's plugins") { loadPlugins() }
            PageId.Themes -> background("Failed to read the themes") { loadThemes() }
            PageId.Styles -> background("Failed to read the styles") { loadStyles() }
            // The other client's console starts with every line, and running
            PageId.Console -> {
                consoleFilter = ConsoleFilter.ALL
                pausedConsole = null
            }

            else -> Unit
        }
    }

    override fun gone(page: PageId): Boolean = closing.remove(page) || when (page) {
        is PageId.Plugin -> pluginGone(page.id)
        is PageId.PluginRelations -> pluginGone(page.id)
        is PageId.LogFile -> (logFilesState as? Loaded.Ready)?.value?.files?.none { it.name == page.name } == true
        is PageId.CrashEntry -> (crashesState as? Loaded.Ready)?.value?.entries?.none { it.key == page.key } == true
        else -> false
    }

    private fun pluginGone(id: String) = (pluginsState as? Loaded.Ready)?.value?.plugins?.none { it.id == id } == true

    // endregion

    override fun act(action: PageAction) {
        when (action) {
            is PageAction.OpenUrl -> openUrl(action.url)
            is PageAction.Copy -> copy(action.text)
            is PageAction.SetPreference -> setPreference(action.preference, action.on)
            is PageAction.SetDeveloperMode -> setDeveloperMode(action.on)
            is PageAction.SetEngine -> onMain("Failed to turn the network engine on or off") {
                networkController?.run { if (action.on) turnOn() else turnOff() }
            }

            is PageAction.SetSecureDns -> onMain("Failed to change secure DNS") {
                networkController?.engine?.setSecureDns(action.on)
            }

            PageAction.RecheckEngine -> onMain("Failed to check the network again") {
                networkController?.engine?.recheck()
            }

            PageAction.CopyDiagnostics -> networkController?.engine?.report()?.toText()?.let(::copy)
            is PageAction.ChooseLanguage -> chooseLanguage(action.language)
            PageAction.OpenLauncher -> launch()
            PageAction.CheckForUpdates -> checkForUpdates(fromPage = true)
            is PageAction.ShowRelease -> showRelease(action.version)
            PageAction.Reload -> main.post { reloadApp() }
            PageAction.TurnEngineOn -> ask(texts.engineOnTitle, texts.engineOnMessage, texts.engineOnConfirm) {
                allowEngine()
                reloadApp()
            }
            PageAction.EnterRecoveryMode -> enterRecoveryMode()
            PageAction.RefreshCrashes -> background("Failed to read the crash log") { loadCrashes() }
            PageAction.CopyCrashReport -> copyCrashes(null)
            is PageAction.CopyCrashEntry -> copyCrashes(action.key)
            PageAction.ClearCrashes -> clearCrashes()
            PageAction.RefreshLogFiles -> background("Failed to list the log files") { loadLogFiles() }
            PageAction.DeleteAllLogFiles -> deleteAllLogFiles()
            is PageAction.SaveLogFile -> saveLogFile(action.name)
            is PageAction.CopyLogFile -> copyLogFile(action.name)
            is PageAction.DeleteLogFile -> deleteLogFile(action.name)
            is PageAction.SetPluginEnabled -> setPluginEnabled(action.id, action.on)
            is PageAction.ClearPluginData -> clearPluginData(action.id)
            is PageAction.UninstallPlugin -> uninstallPlugin(action.id)
            is PageAction.SetUpdatesAllowed -> background("Failed to change the updates of a plugin") {
                PluginsWithoutJS.setHeld(dataDir, action.id, !action.allowed)
                loadPlugins()
            }

            is PageAction.SetPluginFilter -> filter = action.filter
            // The other client's themes page says only what went wrong
            is PageAction.ChooseTheme -> background("Failed to choose a theme", FailureToast.MESSAGE) {
                themesFile.choose(action.id)
                loadThemes()
                themeChosen(themesFile.read().active)
            }

            is PageAction.CopyTheme -> background("Failed to copy a theme", FailureToast.MESSAGE) {
                themesFile.text(action.id)?.let { copy(it, texts.themeCopied) }
            }

            is PageAction.RemoveTheme -> removeTheme(action.id)
            // The other client's styles page says nothing when its file fails
            PageAction.TurnOffStyles -> background("Failed to turn off the styles", FailureToast.NONE) {
                stylesFile.turnOff()
                loadStyles()
            }

            PageAction.CopyStyles -> background("Failed to copy the styles") {
                copy(stylesFile.read().sheet, texts.stylesCopied)
            }

            PageAction.ClearStyles -> ask(
                texts.clearRulesTitle, texts.clearRulesBody, texts.clear, texts.cancelChange,
            ) {
                background("Failed to clear the styles", FailureToast.NONE) {
                    stylesFile.clear()
                    loadStyles()
                }
            }

            is PageAction.ShowConsoleFilter -> consoleFilter = action.filter
            is PageAction.SetConsolePaused -> pausedConsole = if (action.paused) Phoenix.log.snapshot() else null
            is PageAction.ShowConsoleLine -> showConsoleLine(action.line)
            PageAction.CopyConsole -> copyConsole()
            PageAction.ClearConsole -> {
                // As the other client, which runs its console again after clearing it
                pausedConsole = null
                Phoenix.log.clear()
            }
        }
    }

    // region Settings of Duskcord

    private fun setPreference(preference: Preference, on: Boolean) {
        preferences = preferences + (preference to on)
        background("Failed to save a setting") {
            preferencesFile.write(preference, on)
            if (preference == Preference.SAVE_LOGS) {
                saveLogs(on)
                loadLogFiles()
            }
        }
    }

    /** Saves the language, or says why it can't, as the other client does. */
    private fun chooseLanguage(choice: Language?) = worker.execute {
        try {
            languageFile.choose(choice)
            chosen = languageFile.chosen()
            language = languageFile.read()
        } catch (e: Exception) {
            log.w("Failed to save the language", e)
            toast(texts.languageFailed(e.message ?: e.javaClass.simpleName))
        }
    }

    /**
     * Turns the plugin with Duskcord's internal APIs on or off without asking, as the switch of the other client does.
     * Turning it on turns on what it needs, and turning it off turns off what needs it.
     */
    private fun setDeveloperMode(on: Boolean) = worker.execute {
        // The other client does nothing without the plugin
        if (DEVELOPER_MODE_PLUGIN !in pluginRegistry.factories) return@execute
        try {
            if (on) PluginsWithoutJS.enable(DEVELOPER_MODE_PLUGIN) else PluginsWithoutJS.disable(DEVELOPER_MODE_PLUGIN)
        } catch (e: Exception) {
            log.w("Failed to toggle developer mode", e)
            toast(texts.developerModeFailed(e.message ?: e.javaClass.simpleName))
        }
        loadPlugins()
    }

    private fun enterRecoveryMode() = main.post {
        PluginStatesStore.setActiveSlot(pluginPaths(dataDir), PluginStatesStore.DEFAULTS_SLOT, oneShot = true)
        reloadApp()
    }

    // endregion

    // region Updates

    private fun isCheckDue(state: UpdatesState, now: Long): Boolean {
        val checkedAt = state.checkedAt ?: return true
        return checkedAt > now || now - checkedAt >= CHECK_INTERVAL_MS
    }

    /** Asks for the newest release, as the other client does. A check that runs already takes this one. */
    private fun checkForUpdates(fromPage: Boolean) {
        if (updatesView.checking) return
        updatesView = updatesView.copy(checking = true)
        background("Failed to check for updates", FailureToast.MESSAGE) {
            try {
                val url = updateFile
                val failure = if (url == null) {
                    // A build without a repository has no place to ask
                    UpdateFailure("unavailable")
                } else {
                    when (val result = runBlocking { fetchUpdateFile(url) }) {
                        is UpdateFileResult.Found -> runCatching { parseRelease(result.text) }.fold(
                            onSuccess = { saveRelease(it, fromPage) },
                            onFailure = { UpdateFailure("invalid") },
                        )

                        UpdateFileResult.Missing -> saveRelease(null, fromPage)
                        is UpdateFileResult.Failed -> UpdateFailure(result.reason, result.status)
                    }
                }
                updatesView = updatesView.copy(failure = failure)
            } finally {
                updatesView = updatesView.copy(checking = false)
            }
        }
    }

    private fun saveRelease(latest: ReleaseInfo?, fromPage: Boolean): UpdateFailure? {
        val saved = readUpdatesState(updatesFile.readTextOrNull())
        var next = saved.copy(checkedAt = System.currentTimeMillis(), latest = latest)
        // The page shows the release, so the other client needs no notice of it
        val found = next.availableUpdate(versions.installed)
        if (fromPage && found != null) next = next.copy(notified = found.version.versionName)
        updatesView = updatesView.copy(state = next)
        runCatching { writeTextSafely(updatesFile, writeUpdatesState(next)) }
            .onFailure { log.w("Failed to save the update check", it) }
        return null
    }

    /** Opens the launcher, or tells where Duskcord's releases are without it. */
    private fun launch() = main.post {
        val opened = try {
            openLauncher(context)
        } catch (e: Exception) {
            toast(texts.launcherFailed(e.message ?: e.javaClass.simpleName))
            return@post
        }
        if (opened) return@post
        val page = releasesPage
        if (page == null) {
            ask(texts.launcherMissingTitle, texts.launcherMissingBody, texts.close, cancel = null) {}
        } else {
            ask(texts.launcherMissingTitle, texts.launcherMissingBody, texts.openReleasesPage, texts.close) {
                openUrl(page)
            }
        }
    }

    /**
     * Shows what changed in an earlier [version], like the other client's window of what's new: its day, then its
     * changes by group. Both buttons close it, as this page lists every version already.
     */
    private fun showRelease(version: String) {
        val entry = changelogEntries.firstOrNull { it.version == version } ?: return
        val texts = texts
        dialog(texts.whatsNewIn(version), texts.gotIt, texts.allVersions) { themed ->
            val dark = themed.isNight()
            SpannableStringBuilder().apply {
                append(texts.releasedOn(Formats(texts.locale).day(entry.date)))
                val changes = entry.changes.changesIn(texts.code) ?: return@apply
                for (group in CHANGE_GROUPS) {
                    val items = changes[group] ?: continue
                    append("\n\n")
                    val color = when (group) {
                        "new" -> LayoutColors.POSITIVE
                        "fixed" -> LayoutColors.WARNING
                        else -> LayoutColors.BRAND_TEXT
                    }
                    val start = length
                    append(texts.changeGroup(group))
                    val shown = if (dark) color else LayoutColors.light(color)
                    setSpan(ForegroundColorSpan(shown.toInt()), start, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                    setSpan(StyleSpan(Typeface.BOLD), start, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                    for (item in items) append("\n• ").append(item)
                }
            }
        }
    }

    // endregion

    // region Crash log

    private fun loadCrashes() {
        crashesState = try {
            val clearedAt = crashStore.clearedAt
            val supported = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
            val exits = if (supported) {
                runCatching { readExits(context, context.packageName, clearedAt) }
                    .onFailure { log.e("Failed to read exit reasons", it) }
                    .getOrNull().orEmpty()
            } else {
                emptyList()
            }
            val list = CrashList(crashStore.records(), exits, supported, clearedAt)
            crashList = list
            Loaded.Ready(CrashesView(toEntries(list, texts), supported))
        } catch (e: Exception) {
            log.e("Failed to read the crash log", e)
            Loaded.Failed(e.message ?: e.javaClass.simpleName)
        }
    }

    /** Copies the crash log, or one entry of it with [key], in English as the other client does. */
    private fun copyCrashes(key: String?) {
        val list = crashList ?: return
        val english = Language.EN.pageTexts
        // In English, with the dates of the phone, as the other client writes them
        val formats = Formats(Locale.getDefault())
        val entries = toEntries(list, english)
        val text = if (key == null) {
            reportText(list.exitsSupported, entries, english, formats::stamp)
        } else {
            entries.firstOrNull { it.key == key }?.text(english, formats::stamp) ?: return
        }
        copy(text)
    }

    private fun clearCrashes() = ask(texts.clearCrashLogTitle, texts.clearCrashLogDescription, texts.clear) {
        background("Failed to clear the crash log") {
            crashStore.clear()
            loadCrashes()
        }
    }

    // endregion

    // region Log files

    private fun loadLogFiles() {
        logFilesState = try {
            val views = logFiles.files().map { LogFileView(it.name, it.size, it.modified, it.current) }
            Loaded.Ready(LogFilesView(views, preference(Preference.SAVE_LOGS)))
        } catch (e: Exception) {
            Loaded.Failed(e.message ?: e.javaClass.simpleName)
        }
    }

    private fun loadLogText(name: String) {
        logTexts[name] = try {
            val text = logFiles.read(name)
            if (text == null) Loaded.Failed(texts.fileGone) else Loaded.Ready(LogText(text, text.startsWith("... (")))
        } catch (e: Exception) {
            Loaded.Failed(e.message ?: e.javaClass.simpleName)
        }
    }

    private fun saveLogFile(name: String) = background("Failed to save a log file") {
        val result = try {
            texts.savedTo(exportLog(context, logFiles, name))
        } catch (e: Exception) {
            log.w("Failed to save a log file", e)
            val permission = e is SecurityException && e.message == STORAGE_PERMISSION_ERROR
            texts.saveFailed(if (permission) texts.storagePermission else e.message ?: e.javaClass.simpleName)
        }
        toast(result)
    }

    private fun copyLogFile(name: String) = background("Failed to copy a log file") {
        val text = logFiles.read(name) ?: run {
            toast(texts.actionFailed(texts.fileGone))
            return@background
        }
        val (copied, cut) = copiedLogText(text)
        copy(copied, if (cut) texts.copiedEnd else texts.copied)
    }

    private fun deleteLogFile(name: String) = background("Failed to delete a log file") {
        logFiles.delete(name)
        logTexts.remove(name)
        loadLogFiles()
    }

    private fun deleteAllLogFiles() = ask(texts.deleteAllTitle, texts.deleteAllDescription, texts.delete) {
        background("Failed to delete the log files") {
            logFiles.clear()
            logTexts.clear()
            loadLogFiles()
        }
    }

    private fun copyConsole() {
        val console = console()
        copyConsoleLines(console.lines.filter(console.filter::shows))
    }

    private fun copyConsoleLines(lines: List<PhoenixLog.Line>) {
        val copied = copyLines(lines)
        copy(copied.text, if (copied.cut) texts.copiedNewest(copied.count) else texts.copied)
    }

    /** Shows a line of the console whole, with its source, as the other client does when the user taps one. */
    private fun showConsoleLine(line: PhoenixLog.Line) {
        val texts = texts
        val title = texts.entryTitle(texts.levelName(line.level), clockOf(line.time))
        dialog(title, texts.copy, texts.close, onConfirm = { copyConsoleLines(listOf(line)) }) {
            SpannableStringBuilder().apply {
                append(CONSOLE_SOURCE)
                setSpan(StyleSpan(Typeface.BOLD), 0, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                append("\n")
                val start = length
                append(line.text)
                setSpan(TypefaceSpan("monospace"), start, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            }
        }
    }

    // endregion

    // region Plugins

    /** Reads the plugins on [worker], where all reads and changes of the plugin system of this page run. */
    private fun loadPlugins() {
        pluginsState = try {
            Loaded.Ready(readPlugins())
        } catch (e: Exception) {
            log.e("Failed to read Duskcord's plugins", e)
            Loaded.Failed(e.message ?: e.javaClass.simpleName)
        }
    }

    private fun readPlugins(): PluginsView {
        val icons = knownIcons ?: readIconNames().also { knownIcons = it }
        val sources = SourcesStore.ensureLoaded(pluginPaths(dataDir))
        val manifests = pluginRegistry.knownManifests()
        val bundled = runCatching { bundleManifest.plugins }.getOrDefault(emptyList()).associateBy { it.id }
        val graph = pluginRegistry.dependencies
        fun unsatisfiedOf(id: String) =
            runCatching { graph.unsatisfiedOptionalDependencies(id) }.getOrDefault(emptySet())
        val enabled = manifests.keys.associateWith(PluginsWithoutJS::isEnabled)
        val related = manifests.mapValues { (id, manifest) ->
            val icon = phoenixIconOf(iconOf(manifest, bundled[id]), icons)
            RelatedPlugin(id, textsOf(manifest, bundled[id]).name, icon, manifest.version.toString())
        }

        val plugins = manifests.map { (id, manifest) ->
            val factory = pluginRegistry.factories[id]
            val failure = pluginRegistry.discoveryFailures[id]
            val internalFlags = factory?.internalFlags.orEmpty()
            val internal = InternalPluginFlags.INTERNAL in internalFlags
            val source = sources[id]
            val repo = source?.repo
            val pendingVersion = pluginRegistry.pendingUpdates[id]?.toString()
            val flags = PluginsWithoutJS.flagsOf(id)
            val texts = textsOf(manifest, bundled[id])
            val unsatisfiedOptional = unsatisfiedOf(id)
            val dependencies = manifest.dependencies.map { (dependency, spec) ->
                DependencyView(dependency, related[dependency], spec.version.toString(), spec.optional)
            }
            val errors = buildList {
                failure?.errors?.let(::addAll)
                pluginRegistry.bootErrors[id]?.let(::add)
                pluginRegistry.loaded[id]?.let { addAll(it.scope.pluginErrors) }
            }
            PluginView(
                id = id,
                name = texts.name,
                description = texts.description,
                author = texts.author?.takeIf { it.isNotBlank() },
                contributors = texts.contributors,
                version = manifest.version.toString(),
                pendingVersion = pendingVersion,
                icon = related.getValue(id).icon,
                internal = internal,
                essential = InternalPluginFlags.ESSENTIAL in internalFlags,
                enabled = enabled.getValue(id),
                origin = when {
                    repo != null -> PluginOrigin.REPOSITORY
                    internal && source == null -> PluginOrigin.BUILT_IN
                    else -> PluginOrigin.SIDELOADED
                },
                repository = repo?.let { formatRepository(it, PluginsWithoutJS.repositoryName(dataDir, it)) },
                channel = source?.takeIf { repo != null && !it.held }?.channel,
                hasStub = source != null && internalPluginOf(id) != null,
                held = source?.held == true,
                pendingReload = PluginFlags.PENDING_RELOAD in flags,
                pendingUpdate = pendingVersion != null,
                failed = failure != null,
                errors = errors.map(::formatPluginError),
                flags = flagNames(flags, pendingVersion != null, failure != null),
                internalFlags = internalFlagNames(internalFlags),
                dependencies = dependencies.filter { dependency ->
                    dependency.plugin != null && (
                        !dependency.optional ||
                            (enabled[dependency.id] == true && dependency.id !in unsatisfiedOptional)
                        )
                },
                unsatisfied = dependencies.filter { it.plugin == null || it.id in unsatisfiedOptional },
                dependents = manifests.values.filter { other ->
                    val spec = other.dependencies[id] ?: return@filter false
                    !spec.optional || (enabled.getValue(id) && id !in unsatisfiedOf(other.id))
                }.map { related.getValue(it.id) },
            )
        }

        synchronized(firstSeen) { for ((id, on) in enabled) firstSeen.putIfAbsent(id, on) }
        val changes = plugins.count { plugin ->
            plugin.pendingReload || synchronized(firstSeen) { firstSeen[plugin.id] } != plugin.enabled
        }
        enabledCount = enabled.count { it.value }
        developerModeOn = enabled[DEVELOPER_MODE_PLUGIN] == true
        return PluginsView(plugins, plugins.count { it.pendingUpdate }, changes)
    }

    /** The texts of a plugin as the other client shows them: of the bundle for the plugins that come with Duskcord. */
    private data class Texts(
        val name: String,
        val description: String,
        val author: String?,
        val contributors: List<String>,
    )

    private fun textsOf(manifest: PluginManifest, bundled: BundleManifest.Plugin?) = Texts(
        name = bundled?.name ?: manifest.name,
        description = bundled?.description ?: manifest.description,
        author = bundled?.author ?: manifest.author,
        contributors = bundled?.contributors?.takeIf { it.isNotEmpty() } ?: manifest.contributors,
    )

    private fun iconOf(manifest: PluginManifest, bundled: BundleManifest.Plugin?) = bundled?.icon ?: manifest.icon

    /** The names of Phoenix's icons, from Discord's own assets. */
    private fun readIconNames(): Set<String> {
        fun read(name: String) = runCatching { context.assets.open(name).use { it.readBytes().decodeToString() } }
            .onFailure { log.w("Discord has no $name", it) }
            .getOrNull()
        return iconNamesOf(read("phoenix_rn_image_sizes.txt"), read("phoenix_fat_client_aliases.txt"))
    }

    private fun nameOf(id: String) =
        (pluginsState as? Loaded.Ready)?.value?.plugins?.firstOrNull { it.id == id }?.name?.let(texts::pluginText) ?: id

    /** Turns a plugin on or off, and asks first when other plugins change with it, as the other client does. */
    private fun setPluginEnabled(id: String, on: Boolean) = background("Failed to turn a plugin on or off") {
        val name = nameOf(id)
        if (on) {
            val missing = PluginsWithoutJS.missingDependencies(id)
            if (missing.isNotEmpty()) {
                val specs = pluginRegistry.knownManifests()[id]?.dependencies.orEmpty()
                val list = missing.joinToString("\n") { dependency ->
                    "• $dependency, ${texts.requiresVersion(specs[dependency]?.version?.toString() ?: "*")}"
                }
                val message = "${texts.missingDependenciesDescription(name)}\n\n$list"
                ask(texts.missingDependenciesTitle, message, texts.gotIt, cancel = null) {}
                return@background
            }
            val disabled = PluginsWithoutJS.disabledDependencies(id)
            if (disabled.isNotEmpty()) {
                val list = disabled.joinToString("\n") { "• ${nameOf(it)}" }
                val message = "${texts.needsOthersDescription(name, disabled.size)}\n\n$list"
                ask(texts.needsOthersTitle, message, texts.enableAll) {
                    background("Failed to turn a plugin on") {
                        PluginsWithoutJS.enable(id)
                        loadPlugins()
                    }
                }
                return@background
            }
            PluginsWithoutJS.enable(id)
        } else {
            val dependents = PluginsWithoutJS.enabledRequiredDependents(id)
            if (dependents.isNotEmpty()) {
                val list = dependents.joinToString("\n") { "• ${nameOf(it)}" }
                val message = "${texts.inUseDescription(name)}\n\n${texts.inUseRequired}\n$list"
                ask(texts.inUseTitle, message, texts.proceed) {
                    background("Failed to turn a plugin off") { disablePlugin(id, name) }
                }
                return@background
            }
            disablePlugin(id, name)
            return@background
        }
        loadPlugins()
    }

    /** Turns a plugin off, then offers to turn off what it alone used, as the other client does. On [worker]. */
    private fun disablePlugin(id: String, name: String) {
        PluginsWithoutJS.disable(id)
        loadPlugins()
        val unused = PluginsWithoutJS.unusedDependencies(id)
        if (unused.isEmpty()) return
        val items = unused.map { it to nameOf(it) }
        val description = texts.disableUnusedDescription(name)
        choose(texts.disableUnusedTitle, description, items, texts.disable, texts.keepAll) { chosen ->
            background("Failed to turn plugins off") {
                // Dependents first, and a dependent that stays keeps its dependencies on
                for (dependency in unused) {
                    if (dependency !in chosen) continue
                    if (PluginsWithoutJS.isEnabled(dependency) && !PluginsWithoutJS.isUsed(dependency)) {
                        PluginsWithoutJS.disable(dependency)
                    }
                }
                loadPlugins()
            }
        }
    }

    private fun clearPluginData(id: String) {
        val name = nameOf(id)
        ask(texts.clearDataTitle, texts.clearDataDescription(name), texts.clear) {
            background("Failed to clear the data of a plugin") {
                PluginsWithoutJS.clearData(dataDir, id)
                // The other client closes the options after this
                closing += PageId.Plugin(id)
            }
        }
    }

    private fun uninstallPlugin(id: String) = background("Failed to uninstall a plugin") {
        val plugin = (pluginsState as? Loaded.Ready)?.value?.plugins?.firstOrNull { it.id == id } ?: return@background
        val name = texts.pluginText(plugin.name)
        val dependents = PluginsWithoutJS.enabledRequiredDependents(id)
        val description =
            if (plugin.hasStub) texts.uninstallUpdatesDescription(name) else texts.uninstallDescription(name)
        val message = if (dependents.isEmpty()) {
            description
        } else {
            val list = dependents.joinToString("\n") { "• ${nameOf(it)}" }
            "$description\n\n${texts.uninstallDisables(name)}\n$list"
        }
        val title = if (plugin.hasStub) texts.uninstallUpdatesTitle(name) else texts.uninstallTitle(name)
        val confirm = if (plugin.hasStub) texts.uninstallUpdates else texts.uninstall
        ask(title, message, confirm) {
            background("Failed to uninstall a plugin") {
                PluginsWithoutJS.uninstall(dataDir, id)
                loadPlugins()
            }
        }
    }

    // endregion

    // region Themes and styles

    private fun loadThemes() {
        themesState = try {
            val view = themesFile.read()
            // The other client names a repository as its list of themes does, which has the name of its index
            val added = view.added.map { theme ->
                val origin = theme.origin
                val url = origin?.repository ?: return@map theme
                theme.copy(origin = origin.copy(repositoryName = PluginsWithoutJS.repositoryName(dataDir, url)))
            }
            Loaded.Ready(view.copy(added = added))
        } catch (e: Exception) {
            Loaded.Failed(e.message ?: e.javaClass.simpleName)
        }
        loadStyles()
    }

    private fun loadStyles() {
        stylesState = try {
            Loaded.Ready(stylesFile.read())
        } catch (e: Exception) {
            Loaded.Failed(e.message ?: e.javaClass.simpleName)
        }
    }

    private fun removeTheme(id: String) {
        val theme = (themesState as? Loaded.Ready)?.value?.added?.firstOrNull { it.id == id } ?: return
        ask(texts.removeThemeTitle(theme.name), texts.removeThemeBody, texts.remove, texts.cancelChange) {
            background("Failed to remove a theme", FailureToast.MESSAGE) {
                themesFile.remove(id)
                loadThemes()
                themeChosen(themesFile.read().active)
            }
        }
    }

    // endregion

    // region Android

    /** What a toast says when a task of [background] fails, as the other client's page of the task does. */
    private enum class FailureToast { ACTION, MESSAGE, NONE }

    /** Runs [block] on [worker]. A failure goes to the log, and to a toast as [report] says. */
    private fun background(failure: String, report: FailureToast = FailureToast.ACTION, block: () -> Unit) {
        worker.execute {
            try {
                block()
            } catch (e: Throwable) {
                log.e(failure, e)
                val reason = e.message ?: e.javaClass.simpleName
                when (report) {
                    FailureToast.ACTION -> toast(texts.actionFailed(reason))
                    FailureToast.MESSAGE -> toast(reason)
                    FailureToast.NONE -> Unit
                }
            }
        }
    }

    /** Runs [block] on the main thread. A failure goes to the log, and to a toast that says only what went wrong. */
    private fun onMain(failure: String, block: () -> Unit) = main.post {
        try {
            block()
        } catch (e: Exception) {
            log.w(failure, e)
            toast(e.message ?: e.javaClass.simpleName)
        }
    }

    /** Asks with a dialog on the activity of the screen. Without [cancel], the dialog has one button. */
    private fun ask(
        title: String,
        message: String,
        confirm: String,
        cancel: String? = texts.cancel,
        onConfirm: () -> Unit,
    ) {
        main.post {
            val activity = activity()?.takeUnless { it.isFinishing || it.isDestroyed }
            if (activity == null) {
                log.w("No activity is on the screen for a dialog of Duskcord's pages")
                return@post
            }
            AlertDialog.Builder(activity)
                .setTitle(title)
                .setMessage(message)
                .setPositiveButton(confirm) { _, _ -> onConfirm() }
                .apply { if (cancel != null) setNegativeButton(cancel, null) }
                .show()
        }
    }

    /**
     * Shows a dialog with a text that [message] builds in the dialog's theme. [confirm] runs [onConfirm], and [cancel]
     * closes it.
     */
    private fun dialog(
        title: String,
        confirm: String,
        cancel: String,
        onConfirm: () -> Unit = {},
        message: (Context) -> CharSequence,
    ) {
        main.post {
            val activity = activity()?.takeUnless { it.isFinishing || it.isDestroyed }
            if (activity == null) {
                log.w("No activity is on the screen for a dialog of Duskcord's pages")
                return@post
            }
            val builder = AlertDialog.Builder(activity)
            builder.setTitle(title)
                .setMessage(message(builder.context))
                .setPositiveButton(confirm) { _, _ -> onConfirm() }
                .setNegativeButton(cancel, null)
                .show()
        }
    }

    /**
     * Asks with a dialog that lists [items] (IDs and labels) with ticked boxes, and gives the IDs that stay ticked to
     * [onConfirm], like the plugin lists with boxes of the other client.
     */
    private fun choose(
        title: String,
        message: String,
        items: List<Pair<String, String>>,
        confirm: String,
        cancel: String,
        onConfirm: (Set<String>) -> Unit,
    ) {
        main.post {
            val activity = activity()?.takeUnless { it.isFinishing || it.isDestroyed }
            if (activity == null) {
                log.w("No activity is on the screen for a dialog of Duskcord's pages")
                return@post
            }
            val builder = AlertDialog.Builder(activity)
            val themed = builder.context
            val padding = (DIALOG_PADDING_DP * themed.resources.displayMetrics.density).toInt()
            val boxes = items.map { (_, label) -> CheckBox(themed).apply { text = label; isChecked = true } }
            val content = LinearLayout(themed).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(padding, padding / 2, padding, 0)
                addView(
                    TextView(themed).apply {
                        text = message
                        setTextAppearance(android.R.style.TextAppearance_Material_Body1)
                    },
                )
                boxes.forEach(::addView)
            }
            builder.setTitle(title)
                .setView(ScrollView(themed).apply { addView(content) })
                .setPositiveButton(confirm) { _, _ ->
                    onConfirm(items.filterIndexed { index, _ -> boxes[index].isChecked }.mapTo(HashSet()) { it.first })
                }
                .setNegativeButton(cancel, null)
                .show()
        }
    }

    private fun copy(text: String, done: String = texts.copied) = main.post {
        val clipboard = context.getSystemService(ClipboardManager::class.java) ?: return@post
        clipboard.setPrimaryClip(ClipData.newPlainText("Duskcord", text))
        toast(done)
    }

    private fun openUrl(url: String) = main.post {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(intent)
        } catch (e: ActivityNotFoundException) {
            log.w("Nothing opens $url", e)
        }
    }

    private fun toast(text: String) = main.post { Toast.makeText(context, text, Toast.LENGTH_SHORT).show() }

    /**
     * An image of the module as an address that carries it. Phoenix's image views read such an address by themselves,
     * and not the address of a file.
     */
    private fun moduleImage(asset: (String) -> ByteArray?, name: String): String? = try {
        val bytes = asset(name) ?: throw IllegalStateException("The module has no $name")
        // Older versions saved a copy here, which nothing reads anymore
        runCatching { File(File(files, "phoenix"), name).delete() }
        DataUri("image/webp", bytes).forPhoenix()
    } catch (e: Exception) {
        log.w("Failed to read $name for Phoenix", e)
        null
    }

    @Suppress("DEPRECATION")
    private fun discordVersion(): String = runCatching {
        val info = context.packageManager.getPackageInfo(context.packageName, 0)
        val code =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else info.versionCode.toLong()
        "Discord ${info.versionName} ($code)"
    }.getOrDefault("Discord")

    // endregion
}

/** Whether [this] draws in the dark theme, to choose colors that show well on its dialogs. */
private fun Context.isNight() =
    resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

private fun File.readTextOrNull(): String? = try {
    if (isFile) readText() else null
} catch (_: Exception) {
    null
}

/** How the process [pid] of the app ended, as [PagesGuard] needs it. */
internal fun processCrashed(context: Context, pid: Int, crashes: CrashStore): Boolean? {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val exit = context.getSystemService(ActivityManager::class.java)
            ?.getHistoricalProcessExitReasons(context.packageName, pid, 1)
            ?.firstOrNull()
            ?: return null
        return exit.reason == ApplicationExitInfo.REASON_CRASH ||
            exit.reason == ApplicationExitInfo.REASON_CRASH_NATIVE ||
            exit.reason == ApplicationExitInfo.REASON_ANR
    }
    // Before Android 11, only Duskcord's crash log knows, and only of Java crashes.
    return if (crashes.records().any { it.kind == "java" && it.pid == pid }) true else null
}
