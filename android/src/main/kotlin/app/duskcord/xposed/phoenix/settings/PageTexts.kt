package app.duskcord.xposed.phoenix.settings

import app.duskcord.xposed.intl.Language
import app.duskcord.xposed.network.engine.EngineStatus
import app.duskcord.xposed.network.engine.ProxyStatus
import app.duskcord.xposed.phoenix.PhoenixLog
import java.util.Locale

/**
 * The texts of Duskcord's pages in Phoenix's settings. They are the texts of the same pages in the other client, from
 * the `messages.ts` files of the bundle, with a few of Phoenix's own. A new text has to be added to every language, or
 * the build fails.
 */
internal interface PageTexts : CrashTexts {
    /** The language's code, such as `tr`. */
    val code: String

    /** The locale that dates and times are written in. */
    val locale: Locale

    val back: String

    // region Rows in Phoenix's settings

    val plugins: String
    fun pluginsEnabled(count: Int, recovery: Boolean): String
    val themes: String
    val styles: String
    val network: String
    val language: String
    val sameAsDiscord: String

    // endregion

    // region The page "Duskcord"

    val tagline: String
    val discordServer: String
    val loader: String
    val sourceCode: String
    val license: String
    val features: String
    val versions: String
    val troubleshooting: String
    val actions: String
    val developer: String
    val crashLog: String
    val whyDiscordClosed: String
    val setupGuide: String
    val setupGuideDescription: String
    val reloadApp: String
    val enterRecoveryMode: String
    val enterRecoveryModeDescription: String
    val inRecoveryMode: String
    val unavailableInRecovery: String
    val console: String
    val consoleDescription: String
    val elementInspector: String
    val elementInspectorDescription: String
    val modules: String
    val modulesDescription: String
    val computerLink: String
    val computerLinkDescription: String
    val logFiles: String
    val logFilesDescription: String
    val developerMode: String
    val developerModeDescription: String
    fun developerModeFailed(reason: String): String
    val copied: String

    /** The value of the row of React Native, which Phoenix doesn't have: what stands in for it. */
    val phoenixLayer: String

    /** The value of a row about Duskcord's engine for scripts on the pages that show while it is off. */
    val notRunning: String

    /** Below a switch that Phoenix keeps for the other client. */
    val savedForOtherClient: String

    /** Below a row that only the other client can do. */
    val onlyInOtherClient: String

    fun preferenceLabel(preference: Preference): String
    fun preferenceDescription(preference: Preference): String

    // endregion

    // region Updates

    val updates: String
    fun updateOut(version: String): String
    val updatesDescription: String
    fun installed(version: String): String
    val checkingForUpdates: String
    fun checkFailed(reason: String): String

    /** Why a check failed, from the reasons of `UpdateFileResult`. */
    fun failureReason(reason: String, status: Int?): String
    val notCheckedYet: String
    fun testBuild(latest: String): String
    val upToDate: String
    val howToUpdate: String
    val testBuildBody: String
    fun lastChecked(time: String): String
    val openLauncher: String
    val openReleasesPage: String
    val checkNow: String
    fun launcherFailed(reason: String): String
    val launcherMissingTitle: String
    val launcherMissingBody: String
    val close: String
    fun whatsNewIn(version: String): String
    val allVersions: String
    fun releasedOn(day: String): String
    val noNotes: String
    val thisVersion: String
    val noChangelog: String
    val earlierVersions: String
    fun changeCount(count: Int): String
    val settings: String

    /** The title of a group of changes: `new`, `improved` or `fixed`. */
    fun changeGroup(group: String): String

    // endregion

    // region Network

    val engineNotRunning: String
    val engine: String
    fun engineStatus(status: EngineStatus): String
    val connectOnBlocked: String
    val connectOnBlockedDescription: String
    val allowSecureDns: String
    val allowSecureDnsDescription: String
    val connection: String
    val dnsResolution: String
    val cdn: String
    fun checkResult(ok: Boolean, durationMs: Long): String
    val notChecked: String
    val lastCheck: String
    val lastSuccess: String
    val noneYet: String
    val details: String
    val none: String
    val method: String
    fun alsoWorks(methods: String): String
    val system: String
    fun milliseconds(value: Long): String
    val firstConnection: String
    val firstConnectionDescription: String
    val firstCheck: String
    val firstCheckDescription: String
    val appProxy: String
    fun proxyStatus(status: ProxyStatus): String
    val appProxyDescription: String
    val connections: String
    fun connectionCounts(seen: Int, adjusted: Int, failed: Int): String
    fun connectionsDescription(proxied: Int, retried: Int): String
    val methodsOnNetwork: String
    fun methodSummary(answered: Int, unanswered: Int): String

    /** Whether a method works, from its score. */
    fun methodState(score: Int): String
    fun inUse(state: String): String
    val checkAgain: String
    val copyDiagnostics: String
    val copyDiagnosticsDescription: String
    val log: String

    /** What the network engine says, which it says in English. */
    fun engineText(text: String): String

    // endregion

    // region Language

    val languageDescription: String
    fun languageFailed(reason: String): String

    // endregion

    // region Crash log

    val loadingCrashLog: String
    val crashLogIntro: String
    val crashLogOldAndroid: String
    val history: String
    fun historyWithProblems(count: Int): String
    val nothingYet: String
    val nothingYetDescription: String
    val refresh: String
    val copyReport: String
    val copyReportDescription: String
    val clear: String
    val copy: String
    val clearCrashLogTitle: String
    val clearCrashLogDescription: String
    val cancel: String

    // endregion

    // region Log files

    val loading: String
    val logFilesIntro: String
    val privacy: String
    val switchIsOff: String
    val files: String
    val beingWritten: String
    fun fileDetails(size: String, time: String): String
    val noLogFiles: String
    val deleteAll: String
    val saveToDownloads: String
    val saveToDownloadsDescription: String
    fun savedTo(path: String): String
    fun saveFailed(reason: String): String
    val storagePermission: String
    val copiedEnd: String
    val delete: String
    fun actionFailed(reason: String): String
    val deleteAllTitle: String
    val deleteAllDescription: String
    val fileGone: String
    val shownEnd: String

    // endregion

    // region Console

    /** What the console shows in Phoenix, which has no console of its own. */
    val consoleInPhoenix: String
    val allLevels: String
    val errors: String
    val warnings: String
    val info: String
    fun withCount(label: String, count: Int): String
    fun levelName(level: PhoenixLog.Level): String
    val consoleDebug: String
    val noMatch: String
    fun paused(count: Int): String
    val pause: String
    val resume: String
    fun entryTitle(level: String, time: String): String
    fun consoleFileFailed(reason: String): String
    val nothingLogged: String
    val copyShown: String
    val copyShownDescription: String
    val clearConsole: String
    val clearConsoleDescription: String
    fun copiedNewest(count: Int): String

    // endregion

    // region Plugins

    /** What the plugins page says in Phoenix, where plugins don't run yet. */
    val pluginsInPhoenix: String

    /** Like the other client's banner of changes that wait, for the plugins that apply when it starts. */
    fun pendingChangesInPhoenix(updates: Int, changes: Int): String
    val recoveryMode: String
    val recoveryModeDescription: String
    val exitRecoveryMode: String
    val browsePlugins: String
    val filterAndSort: String
    val filterBy: String
    fun filterLabel(kind: PluginFilterKind): String
    fun filterDescription(kind: PluginFilterKind): String?
    val matchAll: String
    val matchAllDescription: String
    val sortBy: String
    fun sortLabel(sort: PluginSort): String
    val reverseResults: String
    val noPluginsFound: String
    val statusPendingReload: String
    val statusPendingUpdate: String
    val statusUpdatesPaused: String
    val statusError: String
    fun contributors(count: Int): String
    fun errorsCount(count: Int): String
    fun dependenciesOf(name: String): String
    fun unsatisfiedDependenciesOf(name: String): String
    fun dependentsOf(name: String): String
    fun versionAfterReload(running: String, installed: String): String
    fun versionUpdatePending(running: String): String
    val channel: String
    val tooltipEssential: String
    fun byAuthor(author: String): String
    val repository: String
    val builtIn: String
    val sideloaded: String
    val pluginVersion: String
    val allowUpdates: String
    fun allowUpdatesWarning(name: String): String
    val advanced: String
    val status: String
    val flags: String
    val internalFlags: String
    val dependencies: String
    fun dependsOnCount(name: String, count: Int): String
    val dependents: String
    fun dependentsCount(count: Int, name: String): String
    fun dependencyRequirement(version: String, optional: Boolean): String
    fun notInstalledRequirement(id: String, requirement: String): String
    val clearData: String
    val clearDataTitle: String
    fun clearDataDescription(name: String): String
    val uninstall: String
    val uninstallUpdates: String
    fun uninstallTitle(name: String): String
    fun uninstallDescription(name: String): String
    fun uninstallUpdatesTitle(name: String): String
    fun uninstallUpdatesDescription(name: String): String
    fun uninstallDisables(name: String): String
    val missingDependenciesTitle: String
    fun missingDependenciesDescription(name: String): String
    val gotIt: String
    val needsOthersTitle: String
    fun needsOthersDescription(name: String, count: Int): String
    val enableAll: String
    val inUseTitle: String
    fun inUseDescription(name: String): String
    val inUseRequired: String
    val disable: String

    /** The button that goes on with turning off a plugin that others use. */
    val proceed: String
    val disableUnusedTitle: String
    fun disableUnusedDescription(name: String): String
    val keepAll: String
    fun requiresVersion(range: String): String

    /** The name or the description of a plugin that comes with Duskcord, translated. Others stay as written. */
    fun pluginText(text: String): String

    // endregion

    // region Themes

    /** What the themes page says in Phoenix, which keeps Discord's own colors for now. */
    val themesInPhoenix: String

    /** Below a theme that the user added, which only the other client can turn on. */
    val addedThemeInPhoenix: String
    val discordColors: String
    val discordColorsDescription: String
    fun themeBy(author: String): String
    fun themeVersion(version: String): String
    val remove: String
    fun removeThemeTitle(name: String): String
    val removeThemeBody: String

    /** Cancel in the questions of themes and styles, which have a word of their own for it in Turkish. */
    val cancelChange: String
    val themeCopied: String
    val hasStyles: String
    val stylesOff: String
    fun fromRepository(name: String): String
    val fromClipboard: String
    val fromFile: String
    val fromChat: String
    val builtInThemes: String
    val addedByYou: String
    val noAddedThemes: String
    val browseThemes: String
    val browseThemesDescription: String
    val addTheme: String
    val addFromClipboard: String
    val addFromClipboardDescription: String
    val addFromFile: String
    val addFromFileDescription: String
    val themesReloadApp: String
    val themesReloadAppDescription: String
    val otherActions: String
    val themeSettings: String

    /** The description of a theme of Duskcord, translated. Others stay as written. */
    fun themeDescription(text: String): String

    // endregion

    // region Styles

    val stylesIntro: String

    /** What the styles page says in Phoenix, which doesn't show styles yet. */
    val stylesInPhoenix: String
    val useStyles: String
    val useStylesDescription: String

    /** Below the switch of styles while they are off, as only the other client can turn them on. */
    val stylesOnInOtherClient: String
    val yourRules: String
    val stylesRecovery: String
    val themeSettingsInOtherClient: String
    val pickPart: String
    val addExample: String
    val paste: String
    val stylesCopied: String
    val clearRulesTitle: String
    val clearRulesBody: String
    val howTo: String
    val howToParts: String
    val howToProps: String
    val howToAttributes: String
    val howToMessages: String
    val howToColors: String

    // endregion

    val pluginUpdates: String
    val fetching: String
    val licenseFailed: String

    /** Shown once when Phoenix starts, see [PagesGuard]. */
    val pagesOff: String

    /** Shown once when Phoenix starts after a crash turned themes off on Phoenix's own screens. */
    val themesOff: String

    /** Shown once when Phoenix starts after a crash turned a set of style rules off on Phoenix's own screens. */
    val styleRulesOff: String

    /** Shown once when Phoenix starts after a crash while plugins got the messages of Discord there. */
    val messagesOff: String

    /** Shown once when Phoenix starts after a crash while plugins changed Phoenix's own screens. */
    val screensOff: String

    /** Shown once when Phoenix starts after a crash turned Duskcord's JS engine off. */
    val engineOff: String

    /** Shown when Duskcord's JS engine stops while Phoenix runs. */
    val engineStopped: String

    /** The row of Duskcord's section that turns the JS engine on again, and the dialog that asks first. */
    val engineOffTitle: String
    val engineOffHint: String
    val engineOnTitle: String
    val engineOnMessage: String
    val engineOnConfirm: String
}

internal val Language.pageTexts: PageTexts
    get() = when (this) {
        Language.EN -> EnglishPageTexts
        Language.TR -> TurkishPageTexts
    }

/** Translates [text] with [table], also when it ends with the kinds of errors in brackets, as the bundle does. */
internal fun translateEngineText(text: String, table: Map<String, String>): String {
    table[text]?.let { return it }
    val match = Regex("^(.*) \\(([^()]*)\\)$").find(text) ?: return text
    val (start, kinds) = match.destructured
    return "${table[start] ?: start} ($kinds)"
}
