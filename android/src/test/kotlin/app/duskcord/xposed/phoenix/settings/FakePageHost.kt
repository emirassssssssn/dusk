package app.duskcord.xposed.phoenix.settings

import app.duskcord.xposed.intl.Language
import app.duskcord.xposed.network.engine.Consent
import app.duskcord.xposed.network.engine.EngineStatus
import app.duskcord.xposed.network.engine.NetworkReport
import app.duskcord.xposed.network.engine.ProxyStatus
import app.duskcord.xposed.updates.ChangelogEntry
import app.duskcord.xposed.updates.UpdatesState

/** A report of the network engine, with [status] and [consent] and nothing checked yet. */
internal fun report(status: EngineStatus, consent: Consent) = NetworkReport(
    status = status, reason = "Reason", consent = consent, secureDnsAllowed = true,
    strategy = "record", alternatives = emptyList(), methods = emptyList(),
    dnsServer = null, network = "Wi-Fi", startedAt = null, initDurationMs = null, firstConnectionMs = null,
    checkedAt = null, lookup = null, api = null, gateway = null, cdn = null, lastSuccessAt = null,
    proxy = ProxyStatus.ON, connections = 0, proxiedConnections = 0, adjustedConnections = 0,
    retriedConnections = 0, failedConnections = 0, refusedConnections = 0, log = emptyList(),
)

/** Stands in for the app behind Duskcord's pages that are written in Kotlin. */
internal class FakePageHost : PageHost {
    var chosen: Language? = null
    var engine: NetworkView? = NetworkView(report(EngineStatus.ACTIVE, Consent.GRANTED))
    var plugins: Loaded<PluginsView> = Loaded.Ready(PluginsView(emptyList(), updates = 0, changes = 0))
    var logFiles: Loaded<LogFilesView> = Loaded.Ready(LogFilesView(emptyList(), saving = true))
    var console = ConsoleView(emptyList(), version = 0)
    var themes: Loaded<ThemesView> = Loaded.Loading
    var styles: Loaded<StylesView> = Loaded.Loading
    var filter = PluginFilter()
    val preferences = HashMap<Preference, Boolean>()
    val gone = HashSet<PageId>()
    val opened = mutableListOf<PageId>()
    val actions = mutableListOf<PageAction>()

    override val texts get() = (chosen ?: Language.EN).pageTexts
    override val versions = Versions(
        installed = "1.17.5",
        full = "1.17.5-abc1234",
        environment = "production",
        loader = "DuskcordAndroid (1.17.5)",
        discord = "Discord 361.0 (361000)",
        android = "Android 15 (SDK 35)",
    )
    override val links = Links("https://discord.gg/example", "https://example.com/duskcord")
    override val icon: String? = null
    override val logo: String? = null
    override var recovery = false
    override var engineOff = false
    override var developerMode = false

    override fun preference(preference: Preference) = preferences[preference] ?: preference.default
    override fun enabledPlugins() = 4
    override fun network() = engine
    override fun chosenLanguage() = chosen
    override fun updates() = UpdatesView(UpdatesState())
    override fun changelog() = emptyList<ChangelogEntry>()
    override fun crashes(): Loaded<CrashesView> = Loaded.Ready(CrashesView(emptyList(), exitsSupported = true))
    override fun logFiles() = logFiles
    override fun logText(name: String): Loaded<LogText> = Loaded.Ready(LogText("A line of $name", cut = false))
    override fun license(): Loaded<String> = Loaded.Ready("GNU GENERAL PUBLIC LICENSE")
    override fun console() = console
    override fun plugins() = plugins
    override fun pluginFilter() = filter
    override fun themes() = themes
    override fun styles() = styles

    override fun opened(page: PageId) {
        opened += page
    }

    override fun gone(page: PageId) = page in gone

    override fun act(action: PageAction) {
        actions += action
        when (action) {
            is PageAction.ChooseLanguage -> chosen = action.language
            is PageAction.SetPluginFilter -> filter = action.filter
            is PageAction.SetPreference -> preferences[action.preference] = action.on
            else -> Unit
        }
    }
}
