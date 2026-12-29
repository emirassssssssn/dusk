package app.duskcord.launcher.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.Drawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowManager
import app.duskcord.launcher.BuildConfig
import app.duskcord.launcher.Diagnostics
import app.duskcord.launcher.DiscordTrack
import app.duskcord.launcher.DiscordVersion
import app.duskcord.launcher.Language
import app.duskcord.launcher.R
import app.duskcord.launcher.Run
import app.duskcord.launcher.ServerCheck
import app.duskcord.launcher.UpdateJob
import app.duskcord.launcher.DUSKCORD_PACKAGE
import app.duskcord.launcher.checkServer
import app.duskcord.launcher.https
import app.duskcord.launcher.readDiagnostics
import app.duskcord.launcher.parseDiscordVersion
import app.duskcord.launcher.reportOf
import app.duskcord.launcher.toFailure
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

// Connects the screens with Android and with the launcher's work. How they look is in the classes next to this file.

private const val SUPPORT_SERVER = "https://discord.gg/D6HCcNKWEB"

internal class InstallActivity : AppActivity(), InstallScreen.Actions {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.screen_install)
        val screen = InstallScreen(findViewById(R.id.root), this, model.preferences.showDetails)
        scope.launch {
            model.state.collect { state ->
                // There is nothing to show if Android has ended the launcher in the meantime.
                val run = state.run ?: return@collect finish()
                screen.show(run, state, model.downloadDirectory)
                // This takes a while, and a phone that sleeps could stop it.
                if (run.isRunning) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }
    }

    /** The work goes on, and the first screen shows it too. */
    override fun leave() = finish()

    override fun onPause() {
        super.onPause()
        // A problem stays in sight on the first screen. Everything else has been seen.
        if (isFinishing && model.state.value.run?.status != Run.Status.FAILED) model.leaveRun()
    }

    override fun cancel() = model.cancel()

    override fun retry() = model.retry()

    override fun removeAndInstall() = model.installReady()

    override fun showQuestion() = model.showQuestion()

    override fun rememberDetails(isOpen: Boolean) {
        model.preferences.showDetails = isOpen
    }
}

internal class UpdatesActivity : AppActivity(), UpdatesScreen.Actions {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.screen_updates)
        val screen = UpdatesScreen(findViewById(R.id.root), this, model.canUpdate)
        scope.launch { model.state.collect(screen::show) }
        if (savedInstanceState == null) checkIfAsked(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        checkIfAsked(intent)
    }

    /** What a notification is about was found in the background, and the launcher may have been closed since then. */
    private fun checkIfAsked(intent: Intent) {
        if (intent.getBooleanExtra(EXTRA_CHECK, false)) model.checkForUpdates()
    }

    override fun leave() = finish()

    override fun check() = model.checkForUpdates()

    override fun openRun() = open(InstallActivity::class.java)

    override fun openCommit(sha: String) =
        startActivity(Intent(this, HistoryActivity::class.java).putExtra(HistoryActivity.EXTRA_COMMIT, sha))

    override fun openHistory() = open(HistoryActivity::class.java)

    override fun openRelease(url: String) = open(url)

    companion object {
        const val EXTRA_CHECK = "app.duskcord.launcher.CHECK"
    }
}

internal class VersionsActivity : AppActivity(), VersionsScreen.Actions {
    private lateinit var screen: VersionsScreen
    private var lookup: Job? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.screen_versions)
        keepAboveKeyboard(findViewById(R.id.scroll))
        screen = VersionsScreen(findViewById(R.id.root), this)
        scope.launch { model.state.collect { screen.show(it, model.preferences.installedVersions) } }
    }

    /**
     * The screen goes behind the system bars, so Android doesn't make it smaller for the keyboard. [scroll] ends above
     * it instead, so that it can show the field.
     */
    private fun keepAboveKeyboard(scroll: View) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
        scroll.setOnApplyWindowInsetsListener { view, insets ->
            val keyboard = insets.getInsets(WindowInsets.Type.ime()).bottom
            val bars = insets.getInsets(WindowInsets.Type.systemBars()).bottom
            val params = view.layoutParams as ViewGroup.MarginLayoutParams
            val margin = maxOf(0, keyboard - bars)
            if (params.bottomMargin != margin) {
                params.bottomMargin = margin
                view.layoutParams = params
            }
            insets
        }
    }

    override fun leave() = finish()

    override fun check() = model.checkLatest()

    override fun follow(track: DiscordTrack) {
        val state = model.state.value
        val tested = state.tested ?: return
        if (track == state.track) return
        if (track == DiscordTrack.TESTED) return model.follow(track)
        val body = getString(R.string.follow_body, state.target?.moduleName.orEmpty(), tested.label)
        show(
            Sheet(this, R.string.follow_title, body)
                .action(R.string.action_follow, Sheet.Style.PRIMARY) { model.follow(track) }
                .action(R.string.action_cancel),
        )
    }

    override fun find(code: String) {
        val version = parseDiscordVersion(code) ?: return screen.show(Lookup.Invalid)
        lookup?.cancel()
        screen.show(Lookup.Running(version))
        lookup = scope.launch {
            val result = try {
                Lookup.Found(version, model.find(version))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Lookup.Failed(version, e.toFailure())
            }
            // The user may have typed another code in the meantime.
            if (screen.typed == version.code.toString()) screen.show(result)
        }
    }

    override fun install(version: DiscordVersion) {
        val state = model.state.value
        if (state.isBusy || state.target == null) return
        show(
            Sheet(this, R.string.install_version_title, installText(this, state, version))
                .action(R.string.action_install_this, Sheet.Style.PRIMARY) {
                    onAnyNetwork(needsDownload = true) { start { model.install(version) } }
                }
                .action(R.string.action_cancel),
        )
    }
}

internal class HistoryActivity : ScreenActivity(), HistoryScreen.Actions {
    private lateinit var screen: HistoryScreen

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.screen_history)
        val open = savedInstanceState?.getStringArrayList(STATE_OPEN).orEmpty()
        val focus = intent.getStringExtra(EXTRA_COMMIT).takeIf { savedInstanceState == null }
        screen = HistoryScreen(findViewById(R.id.root), this, model.canUpdate, BuildConfig.REPOSITORY, open, focus)
        scope.launch { model.history.collect(screen::show) }
        model.loadHistory()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putStringArrayList(STATE_OPEN, ArrayList(screen.openCommits))
    }

    override fun leave() = finish()

    override fun refresh() = model.loadHistory(refresh = true)

    override fun loadMore() = model.loadMoreHistory()

    override fun loadCommit(sha: String) = model.loadCommit(sha)

    override fun copyHash(sha: String) = copy(getString(R.string.commit), sha)

    override fun openLink(url: String) = open(url)

    companion object {
        const val EXTRA_COMMIT = "app.duskcord.launcher.COMMIT"
        private const val STATE_OPEN = "open"
    }
}

internal class DetailsActivity : AppActivity(), DetailsScreen.Actions {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.screen_details)
        val screen = DetailsScreen(findViewById(R.id.root), this)
        scope.launch { model.state.collect { screen.show(it, appIcon()) } }
    }

    private fun appIcon(): Drawable? = try {
        packageManager.getApplicationIcon(DUSKCORD_PACKAGE)
    } catch (_: PackageManager.NameNotFoundException) {
        null
    }

    override fun leave() = finish()

    override fun openAppSettings() =
        open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$DUSKCORD_PACKAGE")), "")

    override fun copyAll() =
        copy(getString(R.string.details), reportOf(readDiagnostics(this), model.state.value, emptyList(), log = ""))
}

internal class SettingsActivity : AppActivity(), SettingsScreen.Actions {
    private lateinit var screen: SettingsScreen

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.screen_settings)
        screen = SettingsScreen(findViewById(R.id.root), this, model.preferences, model.canUpdate)
        scope.launch { model.state.collect { show() } }
    }

    override fun onResume() {
        super.onResume()
        // The user may come back from Android's settings, where they can allow notifications.
        UpdateJob.schedule(this, model)
        show()
    }

    private fun show() = screen.show(
        model.state.value,
        Language.get(this, model.preferences),
        UpdateJob.mayNotify(this),
        model.canUpdate,
    )

    override fun leave() = finish()

    override fun chooseLanguage() {
        val current = Language.get(this, model.preferences)
        val sheet = Sheet(this, R.string.language)
        for (tag in listOf(null) + Language.TAGS) {
            sheet.choice(languageName(this, tag), tag == current) {
                Language.set(this, model.preferences, tag)
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) recreate()
            }
        }
        show(sheet)
    }

    override fun useBlack(isOn: Boolean) {
        model.preferences.blackBackground = isOn
        recreate()
    }

    override fun notify(isOn: Boolean) {
        if (isOn && !UpdateJob.mayNotify(this)) return askForNotifications()
        model.preferences.notify = isOn
        UpdateJob.schedule(this, model)
        show()
    }

    /** Asks first, as test builds can have problems. Turned off, a test build that is installed stays. */
    override fun useTestBuilds(isOn: Boolean) {
        if (isOn) {
            return show(
                Sheet(this, R.string.test_builds_title, getString(R.string.test_builds_body))
                    .action(R.string.action_turn_on, Sheet.Style.PRIMARY) { model.useTestBuilds(true) }
                    .action(R.string.action_cancel),
            )
        }
        val state = model.state.value
        val kept = state.installed?.module?.versionName?.takeIf { state.hasTestBuild }
        model.useTestBuilds(false)
        if (kept != null) {
            show(
                Sheet(this, R.string.test_builds_off, getString(R.string.test_builds_off_body, kept))
                    .action(R.string.action_done, Sheet.Style.PRIMARY),
            )
        }
    }

    private fun askForNotifications() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQUEST_NOTIFICATIONS)
        } else {
            explainNotifications()
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, results: IntArray) {
        if (requestCode != REQUEST_NOTIFICATIONS || results.isEmpty()) return
        if (results.first() == PackageManager.PERMISSION_GRANTED) notify(true) else explainNotifications()
    }

    /** Android doesn't ask again after a second no, so only its settings help. */
    private fun explainNotifications() = show(
        Sheet(this, R.string.notifications_title, getString(R.string.notifications_body))
            .action(R.string.action_open_settings, Sheet.Style.PRIMARY) {
                val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                open(intent.putExtra(Settings.EXTRA_APP_PACKAGE, packageName), "")
            }
            .action(R.string.action_cancel),
    )

    override fun openUpdates() = open(UpdatesActivity::class.java)

    override fun openVersions() = open(VersionsActivity::class.java)

    override fun openHistory() = open(HistoryActivity::class.java)

    override fun chooseTries() {
        val sheet = Sheet(this, R.string.setting_tries, getString(R.string.setting_tries_body))
        for (tries in TRIES) {
            sheet.choice(triesText(this, tries), tries == model.preferences.tries) {
                model.preferences.tries = tries
                show()
            }
        }
        show(sheet)
    }

    override fun clearDownloads() = show(
        Sheet(this, R.string.clear_title, getString(R.string.clear_body))
            .action(R.string.action_clear, Sheet.Style.DANGER, model::clearDownloads)
            .action(R.string.action_cancel),
    )

    override fun chooseFiles() {
        // Archives of APKs have no type that all file managers agree on.
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        @Suppress("DEPRECATION")
        startActivityForResult(intent, REQUEST_FILES)
    }

    @Deprecated("The replacement needs a library")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != REQUEST_FILES || resultCode != RESULT_OK || data == null) return
        val clip = data.clipData
        val uris = if (clip != null) List(clip.itemCount) { clip.getItemAt(it).uri } else listOfNotNull(data.data)
        if (uris.isNotEmpty()) start { model.installFiles(uris) }
    }

    override fun openDiagnostics() = open(DiagnosticsActivity::class.java)

    override fun openSupport() = open(SUPPORT_SERVER)

    override fun openSource() = open("https://github.com/${BuildConfig.REPOSITORY}")

    override fun openLicenses() {
        val font = resources.openRawResource(R.raw.montserrat_license).bufferedReader().use { it.readText() }
        show(Sheet(this, R.string.licenses, getString(R.string.licenses_text, font)))
    }

    private companion object {
        const val REQUEST_FILES = 1
        const val REQUEST_NOTIFICATIONS = 2

        /** With the first one. */
        val TRIES = listOf(1, 4, 11)
    }
}

internal class DiagnosticsActivity : ScreenActivity(), DiagnosticsScreen.Actions {
    private lateinit var screen: DiagnosticsScreen
    private lateinit var diagnostics: Diagnostics
    private var servers = ServerCheck.HOSTS.map { ServerCheck(it) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.screen_diagnostics)
        diagnostics = readDiagnostics(this)
        screen = DiagnosticsScreen(findViewById(R.id.root), this)
        screen.show(diagnostics)
        screen.show(servers, isRunning = false)
        showLog()
    }

    private fun showLog() {
        scope.launch { screen.show(withContext(Dispatchers.IO) { model.journal.read() }) }
    }

    override fun leave() = finish()

    override fun checkServers() {
        servers = servers.map { it.copy(result = null) }
        screen.show(servers, isRunning = true)
        scope.launch {
            for (check in servers.map { async(Dispatchers.IO) { https.checkServer(it.host) } }) {
                val result = check.await()
                servers = servers.map { if (it.host == result.host) result else it }
                screen.show(servers, isRunning = servers.any { it.result == null })
            }
        }
    }

    override fun copyReport() =
        copy(getString(R.string.diagnostics), reportOf(diagnostics, model.state.value, servers, model.journal.read()))

    override fun clearLog() {
        model.journal.clear()
        screen.show(log = "")
    }
}
