package app.duskcord.xposed.phoenix.settings

import app.duskcord.xposed.intl.Language
import app.duskcord.xposed.network.engine.CheckReport
import app.duskcord.xposed.network.engine.Consent
import app.duskcord.xposed.network.engine.EngineStatus
import app.duskcord.xposed.phoenix.PhoenixLog
import app.duskcord.xposed.phoenix.ui.ButtonStyle
import app.duskcord.xposed.phoenix.ui.Icons
import app.duskcord.xposed.phoenix.ui.LayoutColors
import app.duskcord.xposed.phoenix.ui.Layouts
import app.duskcord.xposed.phoenix.ui.Node
import app.duskcord.xposed.phoenix.ui.button
import app.duskcord.xposed.phoenix.ui.card
import app.duskcord.xposed.phoenix.ui.column
import app.duskcord.xposed.phoenix.ui.image
import app.duskcord.xposed.phoenix.ui.label
import app.duskcord.xposed.phoenix.ui.row
import app.duskcord.xposed.phoenix.ui.switchRow
import app.duskcord.xposed.phoenix.ui.textBlock
import app.duskcord.xposed.updates.CHANGE_GROUPS
import app.duskcord.xposed.updates.Changes
import app.duskcord.xposed.updates.ReleaseInfo
import app.duskcord.xposed.updates.availableUpdate
import app.duskcord.xposed.updates.changesIn
import app.duskcord.xposed.updates.compareVersions
import app.duskcord.xposed.updates.count
import app.duskcord.xposed.updates.entryOf
import app.duskcord.xposed.updates.isTestBuild
import java.text.DateFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** Most characters of a log file or a crash that a page shows. A long text makes Phoenix's page slow. */
internal const val MAX_SHOWN_TEXT = 30_000

/**
 * Most lines of the console that its page shows. The page is drawn again whole for a new line, and the other client
 * draws only the lines on the screen. The copy has all of them.
 */
private const val MAX_CONSOLE_ROWS = 200

/** The source of Duskcord's lines about Phoenix, as the console's files name it. */
internal const val CONSOLE_SOURCE = "phoenix"

/** Where the time starts in [PhoenixLog.stamp]. */
private const val CLOCK_START = 11

/** The time of a line of the console, like `23:10:41.123`. */
internal fun clockOf(time: Long) = PhoenixLog.stamp(time).substring(CLOCK_START)

/**
 * Draws Duskcord's section and pages in Phoenix's settings, with the rows, texts and icons of the same pages in the
 * other client. See `docs/phoenix.md`.
 *
 * Rows that only the other client can do stay in their place, turned off, with a line that says so.
 */
internal class Pages(
    internal val host: PageHost,
    internal val l: Layouts,
    private val now: () -> Long = System::currentTimeMillis,
) {
    internal val t = host.texts
    internal val f = Formats(t.locale)

    /**
     * Dates and times in the phone's language, as the other client writes them on the pages of logs and the network.
     */
    internal val df = Formats(Locale.getDefault())

    /** The section at the top of Phoenix's settings, with the rows of Duskcord's section in the other client. */
    fun entry(): Node {
        val icon = host.icon
        val language = host.chosenLanguage()?.nativeName ?: t.sameAsDiscord
        val plugins = t.pluginsEnabled(host.enabledPlugins(), host.recovery)
        return l.section(
            "Duskcord",
            listOfNotNull(
                l.buttonRow(
                    "duskcord-entry-main", "Duskcord", icon ?: Icons.INFO, open(PageId.Main),
                    tintIcon = icon == null, value = host.versions.full,
                ),
                l.buttonRow("duskcord-entry-plugins", t.plugins, Icons.PLUGINS, open(PageId.Plugins), value = plugins),
                l.buttonRow("duskcord-entry-themes", t.themes, Icons.THEMES, open(PageId.Themes)),
                l.buttonRow("duskcord-entry-styles", t.styles, Icons.STYLES, open(PageId.Styles)),
                l.buttonRow("duskcord-entry-network", t.network, Icons.NETWORK, open(PageId.Network)),
                l.buttonRow(
                    "duskcord-entry-language", t.language, Icons.LANGUAGE, open(PageId.LanguageChoice),
                    value = language,
                ),
                // After a crash turned Duskcord's JS engine off, the way to turn it on again
                if (host.engineOff) {
                    l.buttonRow(
                        "duskcord-entry-engine", t.engineOffTitle, Icons.RETRY, act(PageAction.TurnEngineOn),
                        chevron = false, subtitle = t.engineOffHint, iconColor = LayoutColors.WARNING,
                    )
                } else {
                    null
                },
            ),
        )
    }

    fun title(page: PageId): String = when (page) {
        PageId.Main -> "Duskcord"
        PageId.Plugins -> t.plugins
        is PageId.Plugin -> pluginTitle(page.id)
        is PageId.PluginRelations -> pluginRelationsTitle(page)
        PageId.PluginFilters -> t.filterAndSort
        PageId.Themes -> t.themes
        PageId.Styles -> t.styles
        PageId.Network -> t.network
        PageId.LanguageChoice -> t.language
        PageId.Updates -> t.updates
        PageId.CrashLog -> t.crashLog
        is PageId.CrashEntry -> crashEntry(page.key)?.title ?: t.crashLog
        PageId.LogFiles -> t.logFiles
        is PageId.LogFile -> describeFileName(page.name)
        PageId.License -> t.license
        PageId.Console -> t.console
    }

    fun sections(page: PageId): List<Node> = when (page) {
        PageId.Main -> mainSections()
        PageId.Plugins -> pluginsSections()
        is PageId.Plugin -> pluginSections(page.id)
        is PageId.PluginRelations -> pluginRelationsSections(page)
        PageId.PluginFilters -> pluginFiltersSections()
        PageId.Themes -> themesSections()
        PageId.Styles -> stylesSections()
        PageId.Network -> networkSections()
        PageId.LanguageChoice -> languageSections()
        PageId.Updates -> updatesSections()
        PageId.CrashLog -> crashLogSections()
        is PageId.CrashEntry -> crashEntrySections(page.key)
        PageId.LogFiles -> logFilesSections()
        is PageId.LogFile -> logFileSections(page.name)
        PageId.License -> licenseSections()
        PageId.Console -> consoleSections()
    }

    // region Helpers

    internal fun open(page: PageId) = SettingsPress.Open(page)

    internal fun act(action: PageAction) = SettingsPress.Do(action)

    /** A section with only a text, like a hint or the state of a page that loads. */
    internal fun note(text: String, color: Long = LayoutColors.TEXT_MUTED): Node =
        l.node("view", kids = listOf(l.label(text, 14.0, 500, color)))

    internal fun lines(vararg texts: String?) = texts.filterNot { it.isNullOrEmpty() }.joinToString("\n")

    private fun preferenceRow(preference: Preference, icon: String?, forOtherClient: Boolean): Node {
        val on = host.preference(preference)
        val description = t.preferenceDescription(preference)
        return l.switchRow(
            "duskcord-preference-${preference.key}",
            t.preferenceLabel(preference),
            on,
            act(PageAction.SetPreference(preference, !on)),
            icon = icon,
            subtitle = if (forOtherClient) lines(description, t.savedForOtherClient) else description,
        )
    }

    /** A row that only the other client can do. */
    private fun otherClientRow(id: String, title: String, description: String, icon: String) =
        l.buttonRow(id, title, icon, null, enabled = false, subtitle = lines(description, t.onlyInOtherClient))

    private fun copyRow(id: String, title: String, value: String, icon: String, tinted: Boolean = true) =
        l.buttonRow(id, title, icon, act(PageAction.Copy(value)), chevron = false, subtitle = value, tintIcon = tinted)

    private fun linkRow(id: String, title: String, url: String, icon: String) =
        l.buttonRow(id, title, icon, act(PageAction.OpenUrl(url)), chevron = false, subtitle = url)

    // endregion

    // region The page "Duskcord"

    private fun mainSections(): List<Node> {
        val versions = host.versions
        val update = host.updates().state.availableUpdate(versions.installed)
        val recovery = host.recovery
        val icon = host.icon
        val developerMode = host.developerMode
        return listOf(
            mainCard(),
            l.section(
                "Duskcord",
                listOfNotNull(
                    l.buttonRow(
                        "duskcord-updates", t.updates, Icons.DOWNLOAD, open(PageId.Updates),
                        subtitle = update?.let { t.updateOut(it.version.versionName) } ?: t.updatesDescription,
                    ),
                    copyRow(
                        "duskcord-version", "Duskcord", "${versions.full} (${versions.environment})",
                        icon ?: Icons.INFO, icon == null,
                    ),
                    copyRow("duskcord-loader", t.loader, versions.loader, Icons.LOADER),
                    linkRow("duskcord-discord-server", t.discordServer, host.links.discordServer, Icons.DISCORD),
                    host.links.sourceCode?.let { linkRow("duskcord-source-code", t.sourceCode, it, Icons.SOURCE) },
                    l.buttonRow("duskcord-license", t.license, Icons.FILE, open(PageId.License)),
                ),
            ),
            l.section(
                t.features,
                listOf(
                    preferenceRow(Preference.PLUGIN_CARDS, Icons.EMBED, forOtherClient = true),
                    preferenceRow(Preference.THEME_CARDS, Icons.THEMES, forOtherClient = true),
                    preferenceRow(Preference.LEAVE_VOICE_ON_CLOSE, Icons.HANG_UP, forOtherClient = true),
                ),
            ),
            l.section(
                t.versions,
                listOf(
                    // These pages show while Duskcord's engine for scripts is off, so nothing of React runs
                    l.buttonRow(
                        "duskcord-react", "React", Icons.SCIENCE, null, enabled = false, subtitle = t.notRunning,
                    ),
                    l.buttonRow(
                        "duskcord-react-native", "React Native", Icons.SCIENCE, null, enabled = false,
                        subtitle = t.phoenixLayer,
                    ),
                    l.buttonRow(
                        "duskcord-hermes", "Hermes", Icons.TRANSCRIPT, null, enabled = false, subtitle = t.notRunning,
                    ),
                ),
            ),
            l.section(
                t.troubleshooting,
                listOf(
                    l.buttonRow(
                        "duskcord-crash-log", t.crashLog, Icons.FILE_WARNING, open(PageId.CrashLog),
                        subtitle = t.whyDiscordClosed,
                    ),
                    preferenceRow(Preference.TURN_OFF_BROKEN_PLUGINS, Icons.SHIELD, forOtherClient = true),
                ),
            ),
            l.section(
                t.actions,
                listOf(
                    l.buttonRow(
                        "duskcord-setup-guide", t.setupGuide, Icons.COMPASS, null, enabled = false,
                        subtitle = if (recovery) {
                            t.unavailableInRecovery
                        } else {
                            lines(t.setupGuideDescription, t.onlyInOtherClient)
                        },
                    ),
                    l.buttonRow("duskcord-reload", t.reloadApp, Icons.RETRY, act(PageAction.Reload), chevron = false),
                    l.buttonRow(
                        "duskcord-recovery", t.enterRecoveryMode, Icons.SHIELD, act(PageAction.EnterRecoveryMode),
                        chevron = false, enabled = !recovery,
                        subtitle = if (recovery) t.inRecoveryMode else t.enterRecoveryModeDescription,
                    ),
                ),
            ),
            l.section(
                t.developer,
                listOf(
                    l.buttonRow(
                        "duskcord-console", t.console, Icons.BUG, open(PageId.Console), subtitle = t.consoleDescription,
                    ),
                    otherClientRow(
                        "duskcord-inspector", t.elementInspector, t.elementInspectorDescription, Icons.MAGNIFIER,
                    ),
                    otherClientRow("duskcord-modules", t.modules, t.modulesDescription, Icons.FOLDER),
                    otherClientRow("duskcord-link", t.computerLink, t.computerLinkDescription, Icons.SCREEN),
                    preferenceRow(Preference.SAVE_LOGS, Icons.CLIPBOARD, forOtherClient = false),
                    l.buttonRow(
                        "duskcord-log-files", t.logFiles, Icons.FILE, open(PageId.LogFiles),
                        subtitle = t.logFilesDescription,
                    ),
                    l.switchRow(
                        "duskcord-developer-mode", t.developerMode, developerMode,
                        act(PageAction.SetDeveloperMode(!developerMode)), icon = Icons.WRENCH, enabled = !recovery,
                        subtitle = if (recovery) {
                            t.unavailableInRecovery
                        } else {
                            lines(t.developerModeDescription, t.savedForOtherClient)
                        },
                    ),
                ),
            ),
        )
    }

    /** The card at the top, with Duskcord's logo and a button to its server. */
    private fun mainCard(): Node {
        val server = l.button(
            "duskcord-card-server", t.discordServer, act(PageAction.OpenUrl(host.links.discordServer)),
            ButtonStyle.PRIMARY, Icons.DISCORD, small = true,
        )
        val text = l.column(
            listOf(
                l.label("Duskcord", 20.0, 600),
                l.label(t.tagline, 14.0, 500, LayoutColors.TEXT_MUTED),
                l.row(listOf(server), align = "start"),
            ),
            gap = 8.0,
        )
        return l.card(listOf(l.row(listOfNotNull(text, host.logo?.let { l.image(it, 96.0) }), gap = 16.0)))
    }

    // endregion

    // region Updates

    private fun updatesSections(): List<Node> {
        val view = host.updates()
        val installed = host.versions.installed
        val update = view.state.availableUpdate(installed)
        val testBuild = update == null && view.state.isTestBuild(installed)
        val changelog = host.changelog()
        val earlier = changelog.filter { compareVersions(it.version, installed) < 0 }
        return buildList {
            add(statusCard(view, installed, update, testBuild))
            update?.let {
                add(releaseCard(t.whatsNewIn(it.version.versionName), it.date, it.changes.changesIn(t.code), t.noNotes))
            }
            add(
                l.section(
                    t.plugins,
                    listOf(
                        l.buttonRow(
                            "duskcord-plugin-updates", t.pluginUpdates, Icons.PLUGINS, null, enabled = false,
                            subtitle = t.onlyInOtherClient,
                        ),
                    ),
                ),
            )
            val current = changelog.entryOf(installed)
            add(
                l.card(
                    buildList {
                        add(l.label(t.thisVersion, 16.0, 600))
                        val day = current?.let { ", ${f.day(it.date)}" }.orEmpty()
                        add(l.label("Duskcord $installed$day", 12.0, 500, LayoutColors.TEXT_MUTED))
                        val changes = current?.changes.changesIn(t.code)
                        if (changes == null) {
                            add(l.label(t.noChangelog, 14.0, 500, LayoutColors.TEXT_MUTED))
                        } else {
                            addAll(changeList(changes))
                        }
                    },
                ),
            )
            if (earlier.isNotEmpty()) {
                val rows = earlier.map { entry ->
                    val count = entry.changes.changesIn(t.code)?.count() ?: 0
                    l.buttonRow(
                        "duskcord-release-${entry.version}", "Duskcord ${entry.version}", Icons.CLOCK,
                        act(PageAction.ShowRelease(entry.version)),
                        subtitle = "${f.day(entry.date)}, ${t.changeCount(count)}",
                    )
                }
                add(l.section(t.earlierVersions, rows))
            }
            add(
                l.section(
                    t.settings, listOf(preferenceRow(Preference.CHECK_FOR_UPDATES, null, forOtherClient = false)),
                ),
            )
        }
    }

    private fun statusCard(view: UpdatesView, installed: String, update: ReleaseInfo?, testBuild: Boolean): Node {
        val failure = view.failure
        val status = when {
            view.checking -> t.checkingForUpdates
            failure != null -> t.checkFailed(t.failureReason(failure.reason, failure.status))
            update != null -> t.installed(installed)
            view.state.checkedAt == null -> t.notCheckedYet
            testBuild -> t.testBuild(view.state.latest?.version?.versionName.orEmpty())
            else -> t.upToDate
        }
        val statusColor = if (failure != null && !view.checking) LayoutColors.DANGER else LayoutColors.TEXT_MUTED
        val title = update?.let { t.updateOut(it.version.versionName) } ?: t.installed(installed)
        val head = l.row(
            listOfNotNull(
                host.logo?.let { l.image(it, 44.0) },
                l.column(listOf(l.label(title, 16.0, 600), l.label(status, 14.0, 500, statusColor)), gap = 2.0),
            ),
        )
        val buttons = buildList {
            if (update != null) add(l.button("duskcord-open-launcher", t.openLauncher, act(PageAction.OpenLauncher)))
            val style = if (update != null) ButtonStyle.SECONDARY else ButtonStyle.PRIMARY
            add(
                l.button(
                    "duskcord-check-now", t.checkNow, act(PageAction.CheckForUpdates).takeIf { !view.checking }, style,
                ),
            )
        }
        return l.card(
            buildList {
                add(head)
                if (update != null) add(l.label(t.howToUpdate))
                if (testBuild) add(l.label(t.testBuildBody))
                view.state.checkedAt?.let {
                    add(l.label(t.lastChecked(f.dateTime(it)), 12.0, 500, LayoutColors.TEXT_MUTED))
                }
                add(l.row(buttons, gap = 8.0))
            },
        )
    }

    private fun releaseCard(title: String, date: String?, changes: Changes?, empty: String) = l.card(
        buildList {
            add(l.label(title, 16.0, 600))
            date?.let { add(l.label(t.releasedOn(f.day(it)), 12.0, 500, LayoutColors.TEXT_MUTED)) }
            if (changes == null) {
                add(l.label(empty, 14.0, 500, LayoutColors.TEXT_MUTED))
            } else {
                addAll(changeList(changes))
            }
        },
    )

    /**
     * The changes of a release by group, like the other client's list: new ones first, then improved and fixed ones.
     */
    private fun changeList(changes: Changes): List<Node> = CHANGE_GROUPS.mapNotNull { group ->
        val items = changes[group] ?: return@mapNotNull null
        val color = when (group) {
            "new" -> LayoutColors.POSITIVE
            "fixed" -> LayoutColors.WARNING
            else -> LayoutColors.BRAND_TEXT
        }
        l.column(
            listOf(l.label(t.changeGroup(group), 14.0, 600, color)) + items.map { l.label("• $it") },
            gap = 4.0, grow = false,
        )
    }

    // endregion

    // region Network

    private fun networkSections(): List<Node> {
        val report = host.network()?.report ?: return listOf(note(t.engineNotRunning))
        val granted = report.consent == Consent.GRANTED
        val secureDns = report.secureDnsAllowed
        val alternatives = report.alternatives.takeIf { it.isNotEmpty() }?.let { t.alsoWorks(it.joinToString(", ")) }
        val counts = t.connectionCounts(report.connections, report.adjustedConnections, report.failedConnections)
        return buildList {
            add(
                l.section(
                    t.engine,
                    listOf(
                        l.textRow(
                            "duskcord-network-status", t.engineStatus(report.status), t.engineText(report.reason),
                        ),
                        l.switchRow(
                            "duskcord-network-engine", t.connectOnBlocked, granted, act(PageAction.SetEngine(!granted)),
                            subtitle = t.connectOnBlockedDescription,
                        ),
                        l.switchRow(
                            "duskcord-network-secure-dns", t.allowSecureDns, secureDns,
                            act(PageAction.SetSecureDns(!secureDns)), subtitle = t.allowSecureDnsDescription,
                            enabled = granted,
                        ),
                    ),
                ),
            )
            add(
                l.section(
                    t.connection,
                    listOf(
                        checkRow("lookup", t.dnsResolution, report.lookup),
                        checkRow("api", "Discord API", report.api),
                        checkRow("gateway", "Gateway WebSocket", report.gateway),
                        checkRow("cdn", t.cdn, report.cdn),
                        l.valueRow(
                            "duskcord-network-last-check", t.lastCheck, report.checkedAt?.let(df::time) ?: t.noneYet,
                            null,
                        ),
                        l.valueRow(
                            "duskcord-network-last-success", t.lastSuccess,
                            report.lastSuccessAt?.let(df::time) ?: t.noneYet, null,
                        ),
                    ),
                ),
            )
            add(
                l.section(
                    t.details,
                    listOf(
                        l.valueRow("duskcord-network-name", t.network, report.network ?: t.none, null),
                        l.valueRow("duskcord-network-method", t.method, report.strategy, null, subtitle = alternatives),
                        l.valueRow("duskcord-network-dns", "DNS", report.dnsServer ?: t.system, null),
                        l.valueRow(
                            "duskcord-network-first-connection", t.firstConnection,
                            report.firstConnectionMs?.let(t::milliseconds) ?: t.noneYet, null,
                            subtitle = t.firstConnectionDescription,
                        ),
                        l.valueRow(
                            "duskcord-network-first-check", t.firstCheck,
                            report.initDurationMs?.let(t::milliseconds) ?: t.noneYet, null,
                            subtitle = t.firstCheckDescription,
                        ),
                        l.valueRow(
                            "duskcord-network-proxy", t.appProxy, t.proxyStatus(report.proxy), null,
                            subtitle = t.appProxyDescription,
                        ),
                        l.valueRow(
                            "duskcord-network-connections", t.connections, counts, null,
                            subtitle = t.connectionsDescription(report.proxiedConnections, report.retriedConnections),
                        ),
                    ),
                ),
            )
            if (granted && report.methods.isNotEmpty()) {
                val rows = report.methods.map { method ->
                    val state = t.methodState(method.score)
                    l.valueRow(
                        "duskcord-network-method-${method.id}", method.id,
                        if (method.id == report.strategy) t.inUse(state) else state, null,
                        subtitle = t.methodSummary(method.answered, method.unanswered),
                    )
                }
                add(l.section(t.methodsOnNetwork, rows))
            }
            add(
                l.section(
                    t.actions,
                    listOf(
                        l.buttonRow(
                            "duskcord-network-recheck", t.checkAgain, Icons.REFRESH, act(PageAction.RecheckEngine),
                            chevron = false, enabled = report.status != EngineStatus.INITIALIZING,
                        ),
                        l.buttonRow(
                            "duskcord-network-copy", t.copyDiagnostics, Icons.COPY, act(PageAction.CopyDiagnostics),
                            chevron = false, subtitle = t.copyDiagnosticsDescription,
                        ),
                    ),
                ),
            )
            // The other client shows the group also without a line in it
            val time = now()
            val rows = report.log.asReversed().mapIndexed { index, entry ->
                l.textRow("duskcord-network-log-$index", entry.message, df.logTime(entry.time, time), maxLines = 4)
            }
            add(l.section(t.log, rows))
        }
    }

    private fun checkRow(id: String, label: String, check: CheckReport?) = l.valueRow(
        "duskcord-network-check-$id",
        label,
        check?.let { t.checkResult(it.ok, it.durationMs) } ?: t.notChecked,
        null,
        subtitle = check?.detail?.let(t::engineText),
    )

    // endregion

    private fun languageSections(): List<Node> {
        val chosen = host.chosenLanguage()
        val automatic = l.choiceRow(
            "duskcord-language-auto", t.sameAsDiscord, chosen == null, act(PageAction.ChooseLanguage(null)),
        )
        val rows = listOf(automatic) + Language.entries.map { language ->
            val press = act(PageAction.ChooseLanguage(language))
            l.choiceRow("duskcord-language-${language.code}", language.nativeName, chosen == language, press)
        }
        return listOf(l.section(t.language, rows, t.languageDescription))
    }

    // region Crash log

    private fun crashEntry(key: String) =
        (host.crashes() as? Loaded.Ready)?.value?.entries?.firstOrNull { it.key == key }

    private fun crashLogSections(): List<Node> {
        val loaded = host.crashes()
        val intro = l.card(
            buildList {
                add(l.label(t.whyDiscordClosed, 16.0, 600))
                add(l.label(t.crashLogIntro))
                if (loaded is Loaded.Ready && !loaded.value.exitsSupported) {
                    add(l.label(t.crashLogOldAndroid, 14.0, 500, LayoutColors.TEXT_MUTED))
                }
            },
        )
        val entries = when (loaded) {
            Loaded.Loading -> return listOf(intro, note(t.loadingCrashLog))
            is Loaded.Failed -> return listOf(intro, note(loaded.reason, LayoutColors.DANGER))
            is Loaded.Ready -> loaded.value.entries
        }
        val problems = entries.count { it.problem }
        val rows = if (entries.isEmpty()) {
            listOf(
                l.buttonRow(
                    "duskcord-crash-none", t.nothingYet, Icons.CIRCLE_CHECK, null, subtitle = t.nothingYetDescription,
                ),
            )
        } else {
            entries.map { entry ->
                val state = entry.state(t)?.let { ", $it" }.orEmpty()
                l.buttonRow(
                    "duskcord-crash-${entry.key}", entry.title, if (entry.problem) Icons.CIRCLE_ERROR else Icons.INFO,
                    open(PageId.CrashEntry(entry.key)),
                    subtitle = lines(df.stamp(entry.time) + state, entry.summary, entry.cause),
                    iconColor = if (entry.problem) LayoutColors.DANGER else null,
                )
            }
        }
        return listOf(
            intro,
            l.section(if (problems > 0) t.historyWithProblems(problems) else t.history, rows),
            l.section(
                t.actions,
                listOf(
                    l.buttonRow(
                        "duskcord-crash-refresh", t.refresh, Icons.REFRESH, act(PageAction.RefreshCrashes),
                        chevron = false,
                    ),
                    l.buttonRow(
                        "duskcord-crash-copy", t.copyReport, Icons.COPY, act(PageAction.CopyCrashReport),
                        chevron = false, subtitle = t.copyReportDescription,
                    ),
                    l.buttonRow(
                        "duskcord-crash-clear", t.clear, Icons.TRASH, act(PageAction.ClearCrashes),
                        chevron = false, danger = true, enabled = entries.isNotEmpty(),
                    ),
                ),
            ),
        )
    }

    private fun crashEntrySections(key: String): List<Node> {
        val entry = crashEntry(key) ?: return listOf(note(t.loadingCrashLog))
        val copy = l.buttonRow(
            "duskcord-crash-entry-copy", t.copy, Icons.COPY, act(PageAction.CopyCrashEntry(key)), chevron = false,
        )
        return listOf(l.section(null, listOf(copy)), l.textBlock(cutEnd(entry.text(t, df::stamp))))
    }

    // endregion

    // region Log files

    private fun logFilesSections(): List<Node> {
        val loaded = host.logFiles()
        val saving = (loaded as? Loaded.Ready)?.value?.saving ?: host.preference(Preference.SAVE_LOGS)
        val intro = l.card(
            buildList {
                add(l.label(t.logFilesIntro))
                add(l.label(t.privacy, 14.0, 500, LayoutColors.TEXT_MUTED))
                if (!saving) add(l.label(t.switchIsOff, 14.0, 500, LayoutColors.WARNING))
            },
        )
        val files = when (loaded) {
            Loaded.Loading -> return listOf(intro, note(t.loading))
            is Loaded.Failed -> return listOf(intro, note(loaded.reason, LayoutColors.DANGER))
            is Loaded.Ready -> loaded.value.files
        }
        val rows = if (files.isEmpty()) {
            listOf(l.buttonRow("duskcord-logs-none", t.noLogFiles, Icons.CIRCLE_CHECK, null))
        } else {
            files.map { file ->
                val details = t.fileDetails(formatSize(file.size), df.stamp(file.modified))
                l.buttonRow(
                    "duskcord-log-${file.name}", describeFileName(file.name), Icons.FILE,
                    open(PageId.LogFile(file.name)),
                    subtitle = if (file.current) lines(t.beingWritten, details) else details,
                )
            }
        }
        return listOf(
            intro,
            l.section(t.files, rows),
            l.section(
                t.actions,
                listOf(
                    l.buttonRow(
                        "duskcord-logs-refresh", t.refresh, Icons.REFRESH, act(PageAction.RefreshLogFiles),
                        chevron = false,
                    ),
                    l.buttonRow(
                        "duskcord-logs-delete-all", t.deleteAll, Icons.TRASH, act(PageAction.DeleteAllLogFiles),
                        chevron = false, danger = true, enabled = files.isNotEmpty(),
                    ),
                ),
            ),
        )
    }

    private fun logFileSections(name: String): List<Node> {
        val actions = l.section(
            null,
            listOf(
                l.buttonRow(
                    "duskcord-log-save", t.saveToDownloads, Icons.DOWNLOAD, act(PageAction.SaveLogFile(name)),
                    chevron = false, subtitle = t.saveToDownloadsDescription,
                ),
                l.buttonRow(
                    "duskcord-log-copy", t.copy, Icons.COPY, act(PageAction.CopyLogFile(name)), chevron = false,
                ),
                l.buttonRow(
                    "duskcord-log-delete", t.delete, Icons.TRASH, act(PageAction.DeleteLogFile(name)),
                    chevron = false, danger = true,
                ),
            ),
        )
        val text = when (val loaded = host.logText(name)) {
            Loaded.Loading -> return listOf(actions, note(t.loading))
            is Loaded.Failed -> return listOf(actions, note(loaded.reason, LayoutColors.DANGER))
            is Loaded.Ready -> loaded.value
        }
        val shown = text.text.takeLast(MAX_SHOWN_TEXT)
        val cut = text.cut || shown.length < text.text.length || text.text.startsWith("... (")
        return listOfNotNull(actions, if (cut) note(t.shownEnd) else null, l.textBlock(shown))
    }

    // endregion

    private fun licenseSections(): List<Node> = when (val loaded = host.license()) {
        Loaded.Loading -> listOf(note(t.fetching))
        is Loaded.Failed -> listOf(note(t.licenseFailed, LayoutColors.DANGER))
        is Loaded.Ready -> listOf(
            l.node("view", kids = listOf(l.label(loaded.value, 13.0, 500, LayoutColors.TEXT_MUTED, selectable = true))),
        )
    }

    // region Console

    private fun consoleSections(): List<Node> {
        val console = host.console()
        val filters = ConsoleFilter.entries.map { filter ->
            val name = when (filter) {
                ConsoleFilter.ALL -> t.allLevels
                ConsoleFilter.ERROR -> t.errors
                ConsoleFilter.WARN -> t.warnings
                ConsoleFilter.INFO -> t.info
                ConsoleFilter.DEBUG -> t.consoleDebug
            }
            l.choiceRow(
                "duskcord-console-level-${filter.name.lowercase(Locale.ROOT)}",
                t.withCount(name, console.lines.count(filter::shows)), console.filter == filter,
                act(PageAction.ShowConsoleFilter(filter)),
            )
        }
        // Newest first: the other client draws its list from the bottom up, and a page here starts at the top
        val shown = console.lines.filter(console.filter::shows).asReversed()
        val pause = l.buttonRow(
            "duskcord-console-pause", if (console.paused) t.resume else t.pause,
            if (console.paused) Icons.PLAY else Icons.PAUSE, act(PageAction.SetConsolePaused(!console.paused)),
            chevron = false,
        )
        // The actions that the other client has behind the button next to the search field
        val actions = listOf(
            l.buttonRow(
                "duskcord-console-copy", t.copyShown, Icons.COPY, act(PageAction.CopyConsole), chevron = false,
                subtitle = t.copyShownDescription, enabled = shown.isNotEmpty(),
            ),
            l.buttonRow(
                "duskcord-console-inspector", t.elementInspector, Icons.MAGNIFIER, null, enabled = false,
                subtitle = lines(t.elementInspectorDescription, t.onlyInOtherClient),
            ),
            l.buttonRow(
                "duskcord-console-log-files", t.logFiles, Icons.FILE, open(PageId.LogFiles),
                subtitle = t.logFilesDescription,
            ),
            l.buttonRow(
                "duskcord-console-clear", t.clearConsole, Icons.TRASH, act(PageAction.ClearConsole), chevron = false,
                subtitle = t.clearConsoleDescription, danger = true,
            ),
        )
        return buildList {
            add(note(t.consoleInPhoenix))
            add(l.section(null, listOf(pause)))
            add(l.section(t.console, actions))
            add(l.section(null, filters))
            add(note(t.privacy))
            if (console.paused) add(note(t.paused(console.waiting)))
            console.fileFailure?.let { add(note(t.consoleFileFailed(it), LayoutColors.DANGER)) }
            when {
                shown.isNotEmpty() -> {
                    val rows = shown.take(MAX_CONSOLE_ROWS).mapIndexed { index, line -> consoleRow(index, line) }
                    add(l.section(null, rows))
                }

                console.lines.isNotEmpty() -> add(note(t.noMatch))
                else -> add(note(t.nothingLogged))
            }
        }
    }

    /** A line of the console, like the other client's: a bar of its level, its time and level, then its text. */
    private fun consoleRow(index: Int, line: PhoenixLog.Line): Node {
        val color = when (line.level) {
            PhoenixLog.Level.ERROR -> LayoutColors.DANGER
            PhoenixLog.Level.WARN -> LayoutColors.WARNING
            PhoenixLog.Level.INFO -> LayoutColors.TEXT
        }
        val bar = when (line.level) {
            PhoenixLog.Level.ERROR -> LayoutColors.DANGER
            PhoenixLog.Level.WARN -> LayoutColors.WARNING
            PhoenixLog.Level.INFO -> LayoutColors.BRAND_TEXT
        }
        val meta = "${clockOf(line.time)}  ${t.levelName(line.level)}  $CONSOLE_SOURCE"
        val text = l.node(
            "text",
            "text" to Layouts.str(line.text),
            "color" to l.color64(color),
            "fontSize" to Layouts.num(14.0),
            "fontWeight" to Layouts.int(500),
            "lineHeight" to Layouts.num(18.0),
            "lineHeightExact" to Layouts.YES,
            "includeFontPadding" to Layouts.YES,
            "maxLines" to Layouts.int(6),
        ).apply { if (l.has("fontFamily")) this["fontFamily"] = Layouts.str("monospace") }
        val inner = l.node(
            "view",
            "direction" to Layouts.str("row"),
            "padding" to Layouts.rect(12f, 6f, 12f, 6f),
            "width" to Layouts.str("fill"),
            "align" to Layouts.str("stretch"),
            "gap" to Layouts.num(8.0),
            kids = listOf(
                l.node(
                    "view",
                    "width" to Layouts.num(3.0),
                    "radius" to Layouts.num(2.0),
                    "background" to l.color64(bar),
                ),
                l.node(
                    "view",
                    "direction" to Layouts.str("column"),
                    "flex" to Layouts.num(1.0),
                    "align" to Layouts.str("stretch"),
                    kids = listOf(l.rowSubtitle(meta), text),
                ),
            ),
        )
        val press = act(PageAction.ShowConsoleLine(line))
        return l.rowRoot("duskcord-console-line-$index", "$meta, ${line.text}", press, inner)
    }

    // endregion

    companion object {
        /** What [page] shows, to tell when it needs drawing again. */
        fun shown(host: PageHost, page: PageId): Any = listOf(
            host.texts.code,
            when (page) {
                PageId.Main -> listOf(
                    Preference.entries.map(host::preference), host.developerMode, host.recovery,
                    host.updates().state.latest?.version, host.icon, host.logo,
                )

                PageId.Plugins, is PageId.Plugin, is PageId.PluginRelations, PageId.PluginFilters, PageId.Themes,
                PageId.Styles,
                -> extensionsShown(host, page)
                PageId.Network -> host.network()
                PageId.LanguageChoice -> host.chosenLanguage()
                PageId.Updates -> listOf(host.updates(), host.preference(Preference.CHECK_FOR_UPDATES), host.logo)
                PageId.CrashLog, is PageId.CrashEntry -> host.crashes()
                PageId.LogFiles -> listOf(host.logFiles(), host.preference(Preference.SAVE_LOGS))
                is PageId.LogFile -> host.logText(page.name)
                PageId.License -> host.license()
                PageId.Console -> host.console().let {
                    listOf(it.version, it.filter, it.paused, it.waiting, it.fileFailure)
                }
            },
        )

        /** What the section in Phoenix's settings shows. */
        fun entryShown(host: PageHost): Any = listOf(
            host.texts.code, host.versions.full, host.icon, host.enabledPlugins(), host.recovery, host.chosenLanguage(),
            host.engineOff,
        )
    }
}

/** The end of [text], at most [MAX_SHOWN_TEXT] characters, with a mark where it was cut. */
internal fun cutEnd(text: String, max: Int = MAX_SHOWN_TEXT) =
    if (text.length <= max) text else "${text.take(max)}\n[cut]"

/** Size of a file, like the console's `12 KB`. */
internal fun formatSize(bytes: Long): String = when {
    bytes < 1024 -> "$bytes B"
    bytes < 1024 * 1024 -> "${Math.round(bytes / 1024.0)} KB"
    else -> String.format(Locale.ROOT, "%.1f MB", bytes / 1024.0 / 1024.0)
}

private val LOG_FILE_NAME = Regex("^duskcord-(\\d{4})(\\d{2})(\\d{2})-(\\d{2})(\\d{2})(\\d{2})-\\d+(?:-(\\d+))?\\.log$")

/** When the run of a log file started, like `2026-12-25 23:10:41`, with its part after the first. */
internal fun describeFileName(name: String): String {
    val match = LOG_FILE_NAME.matchEntire(name) ?: return name
    val (year, month, day, hour, minute, second, part) = match.destructured
    val start = "$year-$month-$day $hour:$minute:$second"
    return if (part.isNotEmpty()) "$start ($part)" else start
}

/** Two letters of the year in a pattern of [SimpleDateFormat], which write only its last two digits. */
private val TWO_DIGIT_YEAR = Regex("(?<!y)yy(?!y)")

/** Dates and times as the other client writes them, in the language of [locale]. */
internal class Formats(private val locale: Locale, private val zone: TimeZone = TimeZone.getDefault()) {
    private fun DateFormat.inZone() = apply { timeZone = zone }

    /** Like `toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' })`. */
    fun dateTime(time: Long): String =
        DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT, locale).inZone().format(Date(time))

    /** The whole year, as `toLocaleString()` writes `12/25/2026` where Java writes `12/25/26`. */
    private fun DateFormat.withFullYear() = apply {
        if (this is SimpleDateFormat) applyPattern(toPattern().replace(TWO_DIGIT_YEAR, "y"))
    }

    /** Like `toLocaleString()`. */
    fun stamp(time: Long): String = DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.MEDIUM, locale)
        .withFullYear().inZone().format(Date(time))

    /** Like `toLocaleTimeString()`. */
    fun time(time: Long): String = DateFormat.getTimeInstance(DateFormat.MEDIUM, locale).inZone().format(Date(time))

    /** The time of a line of a log, and its date too when it isn't from the day of [now]. */
    fun logTime(time: Long, now: Long): String {
        val day = DateFormat.getDateInstance(DateFormat.SHORT, locale).withFullYear().inZone()
        val date = day.format(Date(time))
        return if (date == day.format(Date(now))) time(time) else "$date ${time(time)}"
    }

    /** A day like `2026-12-28`, as `toLocaleDateString(language, { year, month: 'long', day })` writes it. */
    fun day(iso: String): String {
        val parser = SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).apply {
            timeZone = zone
            isLenient = false
        }
        val date = runCatching { parser.parse(iso) }.getOrNull() ?: return iso
        return DateFormat.getDateInstance(DateFormat.LONG, locale).inZone().format(date)
    }
}
