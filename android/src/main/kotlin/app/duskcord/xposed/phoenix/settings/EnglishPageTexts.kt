package app.duskcord.xposed.phoenix.settings

import app.duskcord.xposed.network.engine.EngineStatus
import app.duskcord.xposed.network.engine.ProxyStatus
import app.duskcord.xposed.phoenix.PhoenixLog
import java.util.Locale

internal object EnglishPageTexts : PageTexts {
    override val code = "en"
    override val locale: Locale = Locale.ENGLISH
    override val back = "Back"

    // region Rows in Phoenix's settings

    override val plugins = "Plugins"
    override fun pluginsEnabled(count: Int, recovery: Boolean) = "$count enabled${if (recovery) " (recovery)" else ""}"
    override val themes = "Themes"
    override val styles = "Styles"
    override val network = "Network"
    override val language = "Language"
    override val sameAsDiscord = "Same as Discord"

    // endregion

    // region The page "Duskcord"

    override val tagline = "Plugins and more for Discord on your phone. By emirassn, based on Valenced."
    override val discordServer = "Discord Server"
    override val loader = "Loader"
    override val sourceCode = "Source Code"
    override val license = "License"
    override val features = "Features"
    override val versions = "Versions"
    override val troubleshooting = "Troubleshooting"
    override val actions = "Actions"
    override val developer = "Developer"
    override val crashLog = "Crash log"
    override val whyDiscordClosed = "Why Discord closed"
    override val setupGuide = "Setup Guide"
    override val setupGuideDescription = "Choose a theme, plugins, and network help again."
    override val reloadApp = "Reload App"
    override val enterRecoveryMode = "Enter Recovery Mode"
    override val enterRecoveryModeDescription =
        "Run Duskcord with default plugins only for one boot. Use if plugins are causing issues."
    override val inRecoveryMode = "Currently in Recovery Mode. Reload to exit."
    override val unavailableInRecovery = "Unavailable in Recovery Mode. Reload to exit."
    override val console = "Console"
    override val consoleDescription = "What the app and its plugins log"
    override val elementInspector = "Element inspector"
    override val elementInspectorDescription = "Tap a part of the screen to see its name, style and props"
    override val modules = "Modules"
    override val modulesDescription = "Browse the code of the app: its files, what they export and what uses them"
    override val computerLink = "Computer link"
    override val computerLinkDescription = "See the console on a computer, and run code from it"
    override val logFiles = "Log files"
    override val logFilesDescription = "Saved logs, to read or to save to Downloads"
    override val developerMode = "Developer Mode"
    override val developerModeDescription =
        "Exposes internal Duskcord APIs for development purposes. Makes client mod detection easier. Use with caution."
    override fun developerModeFailed(reason: String) = "Failed to toggle Developer Mode: $reason"
    override val copied = "Copied to clipboard"
    override val phoenixLayer = "Duskcord's own layer for Phoenix"
    override val notRunning = "Off, as Duskcord's engine for scripts doesn't run"
    override val savedForOtherClient = "Saved here, works in the other client for now."
    override val onlyInOtherClient = "Only in the other client for now."

    override fun preferenceLabel(preference: Preference) = when (preference) {
        Preference.CHECK_FOR_UPDATES -> "Look for updates by itself"
        Preference.PLUGIN_CARDS -> "Plugin cards in chat"
        Preference.THEME_CARDS -> "Theme cards in chat"
        Preference.LEAVE_VOICE_ON_CLOSE -> "Leave voice when the app closes"
        Preference.TURN_OFF_BROKEN_PLUGINS -> "Turn off plugins that break a page"
        Preference.SAVE_LOGS -> "Save logs to a file"
    }

    override fun preferenceDescription(preference: Preference) = when (preference) {
        Preference.CHECK_FOR_UPDATES -> "Once a day, when the app starts. Asks GitHub for one small file."
        Preference.PLUGIN_CARDS -> "A link to a plugin from one of your repositories shows as a card with a button."
        Preference.THEME_CARDS ->
            "A theme in a code block, or a link to a theme from one of your repositories, shows as a card with a " +
                "preview."
        Preference.LEAVE_VOICE_ON_CLOSE -> "Leaves the voice channel when you swipe Discord away from the recent apps."
        Preference.TURN_OFF_BROKEN_PLUGINS ->
            "When a plugin makes a page fail, Duskcord turns it off and shows the page again."
        Preference.SAVE_LOGS ->
            "Writes the console to a file on the phone, also the lines right before a crash. Tokens and passwords " +
                "are left out."
    }

    // endregion

    // region Updates

    override val updates = "Updates"
    override fun updateOut(version: String) = "Duskcord $version is out"
    override val updatesDescription = "What changed, and newer versions of Duskcord"
    override fun installed(version: String) = "Duskcord $version is installed"
    override val checkingForUpdates = "Looking for updates..."
    override fun checkFailed(reason: String) = "Couldn't look for updates. $reason"

    override fun failureReason(reason: String, status: Int?) = when (reason) {
        "timeout" -> "GitHub did not answer in time."
        "http" -> "GitHub answered with error $status."
        "invalid", "too-large" -> "The answer was no update file that this version can read."
        "unavailable", "refused" -> "This build names no place to ask."
        else -> "There is no connection to GitHub."
    }

    override val notCheckedYet = "Not checked yet."
    override fun testBuild(latest: String) = "This is a test build, newer than the latest stable release $latest."
    override val upToDate = "You have the newest version."
    override val howToUpdate =
        "The launcher downloads the new version, checks it and installs it over this one. Your account, settings and " +
            "plugins stay."
    override val testBuildBody = "The launcher brings new test builds while Test builds is on in its settings."
    override fun lastChecked(time: String) = "Last checked: $time"
    override val openLauncher = "Open the launcher"
    override val openReleasesPage = "Open the page"
    override val checkNow = "Check now"
    override fun launcherFailed(reason: String) = "Couldn't open the launcher. $reason"
    override val launcherMissingTitle = "The launcher is not on this phone"
    override val launcherMissingBody =
        "The launcher installs updates. You can get it from the releases page of Duskcord."
    override val close = "Close"
    override fun whatsNewIn(version: String) = "What's new in Duskcord $version"
    override val allVersions = "All versions"
    override fun releasedOn(day: String) = "Released on $day"
    override val noNotes = "This release came without a list of changes."
    override val thisVersion = "This version"
    override val noChangelog = "This version has no list of changes."
    override val earlierVersions = "Earlier versions"
    override fun changeCount(count: Int) = if (count == 1) "1 change" else "$count changes"
    override val settings = "Settings"

    override fun changeGroup(group: String) = when (group) {
        "new" -> "New"
        "improved" -> "Improved"
        "fixed" -> "Fixed"
        else -> group
    }

    // endregion

    // region Network

    override val engineNotRunning = "The network engine is not running."
    override val engine = "Engine"

    override fun engineStatus(status: EngineStatus) = when (status) {
        EngineStatus.INITIALIZING -> "Initializing"
        EngineStatus.ACTIVE -> "Active"
        EngineStatus.DISABLED -> "Disabled"
        EngineStatus.PERMISSION_REQUIRED -> "Permission Required"
        EngineStatus.CONNECTION_FAILED -> "Connection Failed"
        EngineStatus.UNSUPPORTED_NETWORK -> "Unsupported Network"
    }

    override val connectOnBlocked = "Connect on networks that block Discord"
    override val connectOnBlockedDescription =
        "Changes how the start of Discord's connections is sent, only where the direct way is blocked. Other apps " +
            "are not affected."
    override val allowSecureDns = "Allow secure DNS"
    override val allowSecureDnsDescription =
        "Looks up Discord's servers at Cloudflare, Google, or AdGuard when the network gives wrong addresses."
    override val connection = "Connection"
    override val dnsResolution = "DNS resolution"
    override val cdn = "Media (CDN)"
    override fun checkResult(ok: Boolean, durationMs: Long) = "${if (ok) "OK" else "Failed"}, $durationMs ms"
    override val notChecked = "Not checked"
    override val lastCheck = "Last check"
    override val lastSuccess = "Last successful connection"
    override val noneYet = "None yet"
    override val details = "Details"
    override val none = "None"
    override val method = "Method"
    override fun alsoWorks(methods: String) = "Also works here: $methods"
    override val system = "System"
    override fun milliseconds(value: Long) = "$value ms"
    override val firstConnection = "First connection"
    override val firstConnectionDescription = "From the start until a server answered"
    override val firstCheck = "First check"
    override val firstCheckDescription = "Discord only waits for it if nothing is known yet"
    override val appProxy = "App proxy"

    override fun proxyStatus(status: ProxyStatus) = when (status) {
        ProxyStatus.ON -> "On"
        ProxyStatus.OFF -> "Off"
        ProxyStatus.REPLACED -> "Another one is in use"
        ProxyStatus.FAILED -> "Could not start"
    }

    override val appProxyDescription = "Brings Discord's connections to the engine, inside the app"
    override val connections = "Connections"
    override fun connectionCounts(seen: Int, adjusted: Int, failed: Int) =
        "$seen seen, $adjusted adjusted, $failed failed"
    override fun connectionsDescription(proxied: Int, retried: Int) =
        "Since Discord started. $proxied came through the proxy, $retried needed another method."
    override val methodsOnNetwork = "Methods on this network"
    override fun methodSummary(answered: Int, unanswered: Int) = "$answered connections answered, $unanswered not"
    override fun methodState(score: Int) = when {
        score > 0 -> "Works"
        score < 0 -> "Fails"
        else -> "Not known"
    }

    override fun inUse(state: String) = "$state, in use"
    override val checkAgain = "Check again"
    override val copyDiagnostics = "Copy diagnostics"
    override val copyDiagnosticsDescription = "Contains no hosts, addresses, or account data."
    override val log = "Log"
    override fun engineText(text: String) = text

    // endregion

    // region Language

    override val languageDescription = "The language of Duskcord's own texts. Plugins from others keep theirs."
    override fun languageFailed(reason: String) = "Couldn't save the language. $reason"

    // endregion

    // region Crash log

    override val loadingCrashLog = "Loading the crash log..."
    override val crashLogIntro =
        "Crashes, and each time Android closed the app, newest first. If the app closes by itself, open this right " +
            "after and copy the report. Everything stays on this phone until you copy it."
    override val crashLogOldAndroid =
        "Android 10 and older don't tell why an app closed. Only crashes that Duskcord saw are listed."
    override val history = "History"
    override fun historyWithProblems(count: Int) = "History, $count to look at"
    override val nothingYet = "Nothing yet"
    override val nothingYetDescription = "Closes show up here after they happen."
    override val refresh = "Refresh"
    override val copyReport = "Copy report"
    override val copyReportDescription = "Holds no tokens, emails, or link queries."
    override val clear = "Clear"
    override val copy = "Copy"
    override val clearCrashLogTitle = "Clear the crash log?"
    override val clearCrashLogDescription = "Deletes the crashes that Duskcord saved and hides older closes."
    override val cancel = "Cancel"

    override val crash = "Crashed"
    override val crashedJs = "Crashed, JavaScript error"
    override val swipedAway = "Swiped away from recent apps"
    override val whileOpen = "while open"
    override val inBackground = "in the background"
    override fun restartedBy(who: String) = "Restarted by $who"
    override fun signal(status: Int) = "Signal $status"
    override fun likelyPlugin(id: String) = "Likely cause: plugin $id"
    override fun involvedPlugin(id: String) = "Plugin $id ran what failed. It may not be the cause."

    override fun exitLabel(reason: String) = when (reason) {
        "exit-self" -> "Closed itself"
        "signaled" -> "Ended by the system"
        "low-memory" -> "Closed by Android, low memory"
        "crash" -> "Crashed"
        "crash-native" -> "Crashed in native code"
        "anr" -> "Stopped responding"
        "initialization-failure" -> "Failed to start"
        "permission-change" -> "Closed after a permission change"
        "excessive-resource-usage" -> "Closed by Android, too much battery or CPU use"
        "user-requested" -> "Stopped by you"
        "user-stopped" -> "Stopped from the task manager"
        "dependency-died" -> "Closed with an app it depends on"
        "other" -> "Closed by Android"
        "freezer" -> "Closed by Android while frozen"
        "package-state-change" -> "Closed as the app changed"
        "package-updated" -> "Closed for an update"
        else -> "Closed, reason unknown"
    }

    // endregion

    // region Log files

    override val loading = "Loading..."
    override val logFilesIntro =
        "Duskcord writes them while \"Save logs to a file\" is on. Each start of the app makes a new file. The " +
            "newest 10 files stay, up to 10 MB in all."
    override val privacy =
        "Tokens, passwords, keys and e-mail addresses are hidden. Read a log before you share it, as it can still " +
            "hold names and messages."
    override val switchIsOff =
        "The switch is off, so nothing new is written. Turn on \"Save logs to a file\" in the settings of Duskcord."
    override val files = "Files"
    override val beingWritten = "Being written now"
    override fun fileDetails(size: String, time: String) = "$size, last line $time"
    override val noLogFiles = "No log files yet."
    override val deleteAll = "Delete all log files"
    override val saveToDownloads = "Save to Downloads"
    override val saveToDownloadsDescription = "As a text file that you can send or open on a computer"
    override fun savedTo(path: String) = "Saved to $path"
    override fun saveFailed(reason: String) = "Couldn't save the file. $reason"
    override val storagePermission =
        "Saving needs the storage permission. Allow it in the settings of Android: Apps, this app, Permissions."
    override val copiedEnd = "Copied the end of the file, as the clipboard takes only so much"
    override val delete = "Delete"
    override fun actionFailed(reason: String) = "That didn't work. $reason"
    override val deleteAllTitle = "Delete all log files?"
    override val deleteAllDescription = "The files are gone for good. The console in the app keeps its lines."
    override val fileGone = "The file is gone."
    override val shownEnd = "This is the end of a big file. Save it to Downloads to get all of it."

    // endregion

    // region Console

    override val consoleInPhoenix =
        "Phoenix has no console of its own. These are the lines that Duskcord wrote about Phoenix since the app " +
            "started."
    override val allLevels = "All"
    override val errors = "Errors"
    override val warnings = "Warnings"
    override val info = "Info"
    override fun withCount(label: String, count: Int) = "$label ($count)"
    override fun levelName(level: PhoenixLog.Level) = when (level) {
        PhoenixLog.Level.ERROR -> "Error"
        PhoenixLog.Level.WARN -> "Warning"
        PhoenixLog.Level.INFO -> "Info"
    }

    override val consoleDebug = "Debug"
    override val noMatch = "No line matches."
    override fun paused(count: Int) =
        if (count == 1) "Paused. 1 new line waits." else "Paused. $count new lines wait."
    override val pause = "Pause"
    override val resume = "Resume"
    override fun entryTitle(level: String, time: String) = "$level at $time"
    override fun consoleFileFailed(reason: String) =
        "Writing the log file stopped ($reason). To try again, turn Save logs to a file off and on."

    override val nothingLogged = "Nothing logged yet."
    override val copyShown = "Copy the lines shown"
    override val copyShownDescription = "With times and levels, for a bug report"
    override val clearConsole = "Clear the console"
    override val clearConsoleDescription = "The log file keeps its lines"
    override fun copiedNewest(count: Int) = "Copied the newest $count lines, as the clipboard takes only so much"

    // endregion

    // region Plugins

    override val pluginsInPhoenix =
        "Plugins don't run in Phoenix yet. What you change here applies when the other client starts."
    override fun pendingChangesInPhoenix(updates: Int, changes: Int): String {
        val parts = buildList {
            if (updates > 0) add("$updates plugin update${plural(updates)}")
            if (changes > 0) add("$changes plugin change${plural(changes)}")
        }
        return "${parts.joinToString(" and ")} will apply when the other client starts."
    }
    override val recoveryMode = "Recovery Mode"
    override val recoveryModeDescription =
        "You are now running with default plugins. Additional plugins can't be started in Recovery Mode.\n\n" +
            "Disable or uninstall plugins that might be causing issues, then reload the app to exit Recovery Mode."
    override val exitRecoveryMode = "Exit Recovery Mode"
    override val browsePlugins = "Browse Plugins"
    override val filterAndSort = "Filter & Sort"
    override val filterBy = "Filter by"

    override fun filterLabel(kind: PluginFilterKind) = when (kind) {
        PluginFilterKind.ENABLED -> "Enabled"
        PluginFilterKind.DISABLED -> "Disabled"
        PluginFilterKind.HAS_ERRORS -> "Has Errors"
        PluginFilterKind.PENDING_RELOAD -> "Pending Reload"
        PluginFilterKind.PENDING_UPDATE -> "Pending Update"
        PluginFilterKind.CONFIGURABLE -> "Configurable"
        PluginFilterKind.INTERNAL -> "Internal"
    }

    override fun filterDescription(kind: PluginFilterKind) = when (kind) {
        PluginFilterKind.CONFIGURABLE -> "Can be toggled or have settings that can be configured."
        PluginFilterKind.INTERNAL -> "Included with Duskcord."
        else -> null
    }
    override val matchAll = "Match all"
    override val matchAllDescription = "Plugins must match all selected filters to show up."
    override val sortBy = "Sort by"

    override fun sortLabel(sort: PluginSort) = when (sort) {
        PluginSort.NAME -> "Name"
        PluginSort.ENABLED_FIRST -> "Enabled first"
    }
    override val reverseResults = "Reverse results"
    override val noPluginsFound = "No plugins found. Try changing your query or filters."
    override val statusPendingReload = "This plugin requires a reload to apply changes."
    override val statusPendingUpdate = "This plugin requires a reload to apply an update."
    override val statusUpdatesPaused = "Updates are paused for this plugin."
    override val statusError = "This plugin has an error."
    override fun contributors(count: Int) = "$count contributor${plural(count)}"
    override fun errorsCount(count: Int) = "$count errors. Tap to copy."
    override fun dependenciesOf(name: String) = "Dependencies of $name"
    override fun unsatisfiedDependenciesOf(name: String) = "Unsatisfied dependencies of $name"
    override fun dependentsOf(name: String) = "Dependents of $name"
    override fun versionAfterReload(running: String, installed: String) = "v$running → v$installed after reload"
    override fun versionUpdatePending(running: String) = "v$running (update pending reload)"
    override val channel = "Channel"
    override val tooltipEssential = "Plugin needed for Duskcord to function properly"
    override fun byAuthor(author: String) = "by $author"
    override val repository = "Repository"
    override val builtIn = "Built-in"
    override val sideloaded = "Sideloaded"
    override val pluginVersion = "Version"
    override val allowUpdates = "Allow updates"
    override fun allowUpdatesWarning(name: String) =
        "Other plugins won't be able to update if they need a newer version of $name"
    override val advanced = "Advanced"
    override val status = "Status"
    override val flags = "Flags"
    override val internalFlags = "Internal Flags"
    override val dependencies = "Dependencies"
    override fun dependsOnCount(name: String, count: Int) = "$name depends on $count other plugins"
    override val dependents = "Dependents"
    override fun dependentsCount(count: Int, name: String) = "$count other plugins depend on $name"
    override fun dependencyRequirement(version: String, optional: Boolean) =
        "($version ${if (optional) "optional" else "required"})"
    override fun notInstalledRequirement(id: String, requirement: String) = "$id (not installed) $requirement"
    override val clearData = "Clear Data"
    override val clearDataTitle = "Clear plugin data?"
    override fun clearDataDescription(name: String) = "All data, including files and settings for $name will be deleted"
    override val uninstall = "Uninstall"
    override val uninstallUpdates = "Uninstall updates"
    override fun uninstallTitle(name: String) = "Uninstall $name?"
    override fun uninstallDescription(name: String) =
        "$name and all of its data will be removed. This cannot be undone."
    override fun uninstallUpdatesTitle(name: String) = "Uninstall updates for $name?"
    override fun uninstallUpdatesDescription(name: String) =
        "The built-in version of $name will be restored. All of its data will be removed. This cannot be undone."
    override fun uninstallDisables(name: String) = "These plugins need $name, so they will be disabled:"
    override val missingDependenciesTitle = "Plugin has missing dependencies"
    override fun missingDependenciesDescription(name: String) =
        "Plugin $name requires plugins that are not installed. Install them from your repositories to enable it."
    override val gotIt = "Got it"
    override val needsOthersTitle = "Plugin needs other plugins"
    override fun needsOthersDescription(name: String, count: Int) =
        "Plugin $name depends on $count other plugins to function. Continuing will also enable these plugins:"
    override val enableAll = "Enable all"
    override val inUseTitle = "Plugin currently in use"
    override fun inUseDescription(name: String) = "Other plugins are currently using $name."
    override val inUseRequired = "Plugins that need it will be disabled."
    override val disable = "Disable"
    override val proceed = "Continue"
    override val disableUnusedTitle = "Disable unused plugins?"
    override fun disableUnusedDescription(name: String) =
        "These plugins were enabled for $name, and no other plugin uses them now. Select which plugins to disable."
    override val keepAll = "Keep all"
    override fun requiresVersion(range: String) = "Requires version $range"
    override fun pluginText(text: String) = text

    // endregion

    // region Themes

    override val themesInPhoenix =
        "Duskcord's scripts make the colors of a theme, and they are off here. A theme that you choose now shows in " +
            "Phoenix after the other client started once with it."
    override val addedThemeInPhoenix =
        "A theme that you added can only be chosen in the other client, where you can keep it or go back."
    override val discordColors = "Discord's own colors"
    override val discordColorsDescription = "The theme from Discord's appearance settings, without changes"
    override fun themeBy(author: String) = "By $author"
    override fun themeVersion(version: String) = "Version $version"
    override val remove = "Remove"
    override fun removeThemeTitle(name: String) = "Remove $name?"
    override val removeThemeBody = "The theme and its settings go away. You can add it again later."
    override val cancelChange = "Cancel"
    override val themeCopied = "Copied the theme as text"
    override val hasStyles = "This theme also changes parts of the app with styles."
    override val stylesOff = "Styles are off, so the styles of this theme don't show. Turn them on in Styles."
    override fun fromRepository(name: String) = "From $name"
    override val fromClipboard = "Added from the clipboard"
    override val fromFile = "Added from a file"
    override val fromChat = "Added from a message"
    override val builtInThemes = "Themes of Duskcord"
    override val addedByYou = "Added by you"
    override val noAddedThemes =
        "Themes that you add show here. Browse the themes of your repositories, or add one as text."
    override val browseThemes = "Browse themes"
    override val browseThemesDescription = "Themes of your repositories, with a preview"
    override val addTheme = "Add a theme"
    override val addFromClipboard = "Add from clipboard"
    override val addFromClipboardDescription =
        "Copy the text of a theme first. Themes are only data: colors, settings, and styles. They can't run code."
    override val addFromFile = "Add from a file"
    override val addFromFileDescription = "A theme saved as a JSON file on this phone"
    override val themesReloadApp = "Reload app"
    override val themesReloadAppDescription = "Some places only change their colors when Discord starts"
    override val otherActions = "More"
    override val themeSettings = "Theme settings"
    override fun themeDescription(text: String) = text

    // endregion

    // region Styles

    override val stylesIntro =
        "Rules pick parts of the app and change how they look: space, corners, size, colors, or hide them. " +
            "A change shows at once, and the bar at the top keeps it."
    override val stylesInPhoenix = "Styles don't show in Phoenix yet. Your rules work in the other client."
    override val useStyles = "Use styles"
    override val useStylesDescription = "Off, Discord looks as always."
    override val stylesOnInOtherClient =
        "Styles can only be turned on in the other client, where the bar at the top can undo it."
    override val yourRules = "Your rules"
    override val themeSettingsInOtherClient = "The settings of this theme can be changed in the other client for now."
    override val stylesRecovery =
        "Styles are off in recovery mode. You can still fix your rules here, and they stay off until you turn them " +
            "on after a normal start."
    override val pickPart = "Pick a part"
    override val addExample = "Add an example"
    override val paste = "Paste"
    override val stylesCopied = "Copied the rules"
    override val clearRulesTitle = "Clear all rules?"
    override val clearRulesBody = "This can't be undone."
    override val howTo = "How to write rules"
    override val howToParts =
        "Pick a part. The rule starts with its name, such as ChannelHeader. A name alone takes every such part, " +
            "and two names with a space take the second inside the first."
    override val howToProps =
        "In { }, write each property, a colon and a value, and end it with a semicolon. Sizes are in pixels, " +
            "such as 8 or 8px."
    override val howToAttributes =
        "[ ] picks by props, such as [accessibilityLabel=\"Search\"]. [user.id=@me] means your own ID."
    override val howToMessages =
        "message rules change messages in the chat: background, border-left-color, color, link-color, name-color, " +
            "timestamp-color and attachment-opacity. Add :self, :mentioned, :bot, [author=\"ID\"], " +
            "[channel=\"ID\"] or [guild=\"ID\"]."
    override val howToColors =
        "Colors: #5865f2, red, rgb(), hsl(), or theme(TEXT_MUTED) for a color of the theme. " +
            "theme(TEXT_MUTED, 50%) takes half of its alpha."

    // endregion

    override val pluginUpdates = "Plugin updates"
    override val fetching = "Fetching..."
    override val licenseFailed = "Failed to load license."

    override val pagesOff =
        "Phoenix closed while Duskcord's section was in its settings. The section stays out until the next Duskcord " +
            "update."
    override val themesOff =
        "Phoenix closed while Duskcord showed a theme on its screens. Themes stay off there until the next Duskcord " +
            "update."
    override val styleRulesOff =
        "Phoenix closed while new styles were on its screens, so Duskcord turned those styles off there. Change " +
            "your style sheet, or turn off the plugin that adds them, to try again."
    override val messagesOff =
        "Phoenix closed while plugins looked at your messages there. Plugins leave messages alone in Phoenix until " +
            "the next Duskcord update."
    override val screensOff =
        "Phoenix closed while plugins changed its screens. Plugins leave Phoenix's own screens alone until the next " +
            "Duskcord update."
    override val engineOff =
        "Phoenix closed while Duskcord ran its plugins, so plugins are off in Phoenix now. You can turn them on again " +
            "in Settings > Duskcord."
    override val engineStopped =
        "Duskcord's plugins stopped in Phoenix after an error. Close Discord and open it again to start them."
    override val engineOffTitle = "Plugins are off in Phoenix"
    override val engineOffHint = "Phoenix closed while Duskcord ran its plugins. Tap to turn them on again."
    override val engineOnTitle = "Turn plugins on again?"
    override val engineOnMessage =
        "Discord restarts. If Phoenix closes again while Duskcord runs its plugins, they turn off again."
    override val engineOnConfirm = "Turn on and restart"

    private fun plural(count: Int) = if (count == 1) "" else "s"
}
