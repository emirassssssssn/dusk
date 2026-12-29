package app.duskcord.launcher.ui

import android.content.Context
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import app.duskcord.launcher.DiscordTrack
import app.duskcord.launcher.DiscordVersion
import app.duskcord.launcher.Failure
import app.duskcord.launcher.Latest
import app.duskcord.launcher.Problem
import app.duskcord.launcher.R
import app.duskcord.launcher.State
import app.duskcord.launcher.discordTarget

/** What the search for a version code found. */
internal sealed interface Lookup {
    /** What the user typed isn't a version code. */
    data object Invalid : Lookup

    data class Running(val version: DiscordVersion) : Lookup

    /** [size] is that of all files for this phone, if the servers say it. */
    data class Found(val version: DiscordVersion, val size: Long?) : Lookup

    data class Failed(val version: DiscordVersion, val failure: Failure) : Lookup
}

/** Which Discord the launcher installs: what updates follow, any version by its code, and the ones from before. */
internal class VersionsScreen(private val root: View, private val actions: Actions) {
    interface Actions {
        fun leave()
        fun follow(track: DiscordTrack)
        fun check()
        fun find(code: String)
        fun install(version: DiscordVersion)
    }

    private val context = root.context
    private val intro: TextView = root.findViewById(R.id.intro)
    private val installed: FactView = root.findViewById(R.id.installed)
    private val tracks: LinearLayout = root.findViewById(R.id.tracks)
    private val latestStatus: StatusView = root.findViewById(R.id.latest_status)
    private val check: Button = root.findViewById(R.id.check)
    private val code: EditText = root.findViewById(R.id.code)
    private val find: Button = root.findViewById(R.id.find)
    private val found: StatusView = root.findViewById(R.id.found)
    private val installFound: Button = root.findViewById(R.id.install_found)
    private val quickTitle: View = root.findViewById(R.id.quick_title)
    private val quick: LinearLayout = root.findViewById(R.id.quick)

    private val rows = DiscordTrack.entries.associateWith { track ->
        RowView(context, null).also { row ->
            row.title = context.getString(trackTitle(track))
            row.isChosen = false
            row.setOnClickListener { actions.follow(track) }
            tracks.addView(row)
        }
    }

    private var state: State? = null
    private var lookup: Lookup? = null
    private var shownQuick = emptyList<Pair<DiscordVersion, Int>>()

    init {
        TopBar(root, actions::leave)
        check.setOnClickListener { actions.check() }
        find.setOnClickListener { submit() }
        code.setOnEditorActionListener { _, action, _ ->
            if (action != EditorInfo.IME_ACTION_SEARCH) return@setOnEditorActionListener false
            submit()
            true
        }
        // What was found is about the code that was typed then.
        code.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(text: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(text: CharSequence?, start: Int, before: Int, count: Int) = Unit
            override fun afterTextChanged(text: Editable?) {
                val shown = when (val lookup = lookup) {
                    null -> return
                    Lookup.Invalid -> null
                    is Lookup.Running -> lookup.version
                    is Lookup.Found -> lookup.version
                    is Lookup.Failed -> lookup.version
                }
                if (shown?.code?.toString() != text.toString()) show(null)
            }
        })
    }

    /** The version code as the user typed it. */
    val typed: String get() = code.text.toString().trim()

    private fun submit() {
        context.getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(code.windowToken, 0)
        actions.find(code.text.toString())
    }

    /** [previous] are the Discord versions that were installed, the newest first. */
    fun show(state: State, previous: List<DiscordVersion>) {
        this.state = state
        val tested = state.tested
        val module = state.target?.moduleName
        intro.show(if (tested != null && module != null) context.getString(R.string.versions_intro, module, tested.label) else null)
        installed.show(state.installed?.discord?.let { tagged(context, state, it, it.label, isInstalled = false) } ?: NONE)
        for ((track, row) in rows) {
            row.isChosen = track == state.track
            row.show(trackBody(context, state, track))
            row.isEnabled = tested != null
        }
        showLatest(state.latest)
        check.isEnabled = !state.latest.isRunning
        showQuick(state, previous)
        show(lookup)
    }

    private fun showLatest(latest: Latest) {
        val at = latest.at
        val (text, tone) = when {
            latest.isRunning -> context.getString(R.string.latest_running) to Tone.ACCENT
            latest.failure != null -> context.getString(R.string.latest_failed) to Tone.WARNING
            at == null -> context.getString(R.string.latest_never) to Tone.QUIET
            else -> context.getString(R.string.check_at, context.ago(at)) to Tone.GOOD
        }
        latestStatus.show(text, tone, isWorking = latest.isRunning)
    }

    /** Versions to install with one touch: the tested one, and the ones that were installed before. */
    private fun showQuick(state: State, previous: List<DiscordVersion>) {
        val installed = state.installed?.discord?.code
        val tested = state.tested
        val versions = buildList {
            if (tested != null && tested.code != installed) add(tested to R.string.versions_quick_tested)
            for (version in previous) {
                if (version.code != installed && none { it.first.code == version.code }) {
                    add(version to R.string.versions_quick_before)
                }
            }
        }
        quickTitle.isVisible = versions.isNotEmpty()
        if (versions != shownQuick) {
            shownQuick = versions
            quick.removeAllViews()
            for ((version, body) in versions) {
                val row = RowView(context, null)
                row.title = version.label
                row.show(context.getString(body))
                row.setIcon(if (body == R.string.versions_quick_tested) R.drawable.ic_verified else R.drawable.ic_history)
                row.markNext()
                row.setOnClickListener { actions.install(version) }
                quick.addView(row)
            }
        }
        for (index in 0 until quick.childCount) quick.getChildAt(index).isEnabled = !state.isBusy
    }

    fun show(lookup: Lookup?) {
        this.lookup = lookup
        val state = state
        found.isVisible = lookup != null
        installFound.isVisible = lookup is Lookup.Found
        find.isEnabled = lookup !is Lookup.Running
        when (lookup) {
            null -> Unit
            Lookup.Invalid -> found.show(context.getString(R.string.lookup_invalid), Tone.BAD, icon = R.drawable.ic_error)

            is Lookup.Running ->
                found.show(context.getString(R.string.lookup_running, lookup.version.label), Tone.ACCENT, isWorking = true)

            is Lookup.Found -> {
                val text = lookup.size?.let { context.getString(R.string.lookup_found_size, lookup.version.label, context.size(it)) }
                    ?: context.getString(R.string.lookup_found, lookup.version.label)
                found.show(state?.let { tagged(context, it, lookup.version, text) } ?: text, Tone.GOOD, icon = R.drawable.ic_check_circle)
                installFound.text = context.getString(R.string.action_install_version, lookup.version.label)
                installFound.isEnabled = state?.isBusy == false
                installFound.setOnClickListener { actions.install(lookup.version) }
            }

            is Lookup.Failed -> if (lookup.failure.problem == Problem.DOWNLOAD_MISSING) {
                found.show(context.getString(R.string.lookup_missing, lookup.version.label), Tone.BAD, icon = R.drawable.ic_error)
            } else {
                found.show(context.getString(R.string.lookup_failed), Tone.WARNING, icon = R.drawable.ic_warning)
            }
        }
    }

    private companion object {
        const val NONE = "–"
    }
}

internal fun trackTitle(track: DiscordTrack): Int = when (track) {
    DiscordTrack.TESTED -> R.string.track_tested
    DiscordTrack.STABLE -> R.string.track_stable
    DiscordTrack.BETA -> R.string.track_beta
    DiscordTrack.ALPHA -> R.string.track_alpha
    DiscordTrack.NEWEST -> R.string.track_newest
}

/** What [track] means now: its newest version, as far as it's known. */
private fun trackBody(context: Context, state: State, track: DiscordTrack): String? {
    val tested = state.tested ?: return null
    val installed = state.installed?.discord
    return when (track) {
        DiscordTrack.TESTED -> if (installed != null && installed.code > tested.code) {
            context.getString(R.string.track_tested_back, tested.label)
        } else {
            context.getString(R.string.track_tested_body, tested.label)
        }

        DiscordTrack.NEWEST -> track.pick(tested, state.latest.versions)
            ?.let { context.getString(R.string.track_newest_body, tagged(context, state, it, it.label)) }
            ?: context.getString(R.string.track_newest_unknown)

        else -> track.pick(tested, state.latest.versions)
            ?.let { tagged(context, state, it, it.number) }
            ?: context.getString(R.string.track_unknown)
    }
}

/**
 * [text] about [version], with whether it's the tested one, and whether it's installed: [isInstalled] is false where
 * the line itself is about the installed version.
 */
private fun tagged(context: Context, state: State, version: DiscordVersion, text: String, isInstalled: Boolean = true): String {
    val tags = listOfNotNull(
        R.string.tag_tested.takeIf { version.code == state.tested?.code },
        R.string.tag_installed.takeIf { isInstalled && version.code == state.installed?.discord?.code },
    )
    return (listOf(text) + tags.map(context::getString)).joinToString(" · ")
}

/** How Discord versions are chosen, in one line, for the rows that open [VersionsScreen]. */
internal fun trackText(context: Context, state: State): String =
    context.getString(R.string.discord_versions_body, context.getString(trackTitle(state.track)))

/**
 * What it means to install [version], for the question before that: whether it's tested, whether the user stays signed
 * in, and whether updates take it away again.
 */
internal fun installText(context: Context, state: State, version: DiscordVersion): String {
    val tested = state.tested
    val installed = state.installed
    val module = state.target?.moduleName.orEmpty()
    val parts = mutableListOf(context.getString(R.string.install_version_body, version.label, module))
    if (tested != null && version.code != tested.code) {
        parts += context.getString(R.string.install_version_untested, tested.label)
    }
    parts += when {
        installed == null -> context.getString(R.string.install_version_new)
        version.code < installed.discord.code -> context.getString(R.string.install_version_older, installed.discord.label)
        !installed.ours -> context.getString(R.string.install_version_foreign)
        else -> context.getString(R.string.install_version_stays)
    }
    if (tested != null) {
        val next = discordTarget(state.track, tested, state.latest.versions, version)
        if (next.code > version.code) {
            parts += context.getString(
                R.string.install_version_followed,
                context.getString(trackTitle(state.track)),
                next.label,
            )
        }
    }
    return parts.joinToString("\n\n")
}
