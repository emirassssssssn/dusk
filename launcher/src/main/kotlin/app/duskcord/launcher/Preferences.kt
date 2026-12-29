package app.duskcord.launcher

import android.content.SharedPreferences
import java.time.Instant
import kotlin.properties.ReadWriteProperty
import kotlin.reflect.KProperty

/** What the user chose in the settings, and what the launcher has to remember for them. */
internal class Preferences(private val store: SharedPreferences) {
    /** The language's tag, or null for the phone's language. Only for Android 12 and below, see [Language]. */
    var language: String? by text("language")

    /** Black instead of the usual dark gray, which turns the pixels of some screens off. */
    var blackBackground: Boolean by flag("blackBackground", false)
    var confirmReinstall: Boolean by flag("confirmReinstall", true)

    var checkOnOpen: Boolean by flag("checkOnOpen", true)

    /** Looks for updates once a day, also while the launcher is closed. */
    var notify: Boolean by flag("notify", false)

    /** Takes test builds too: pre-releases that come before a stable release. */
    var testBuilds: Boolean by flag("testBuilds", false)

    var askOnMobileData: Boolean by flag("askOnMobileData", true)

    /** How often a download tries again in a row before it gives up. */
    var tries: Int by number("tries", DiscordDownload.TRIES)
    var showDetails: Boolean by flag("showDetails", false)

    var checkedAt: Instant?
        get() = store.getLong("checkedAt", 0).takeIf { it > 0 }?.let(Instant::ofEpochMilli)
        set(value) = store.edit { putLong("checkedAt", value?.toEpochMilli() ?: 0) }

    /** The last update that there was a notification for, so there is only one for each. */
    var notifiedVersion: String? by text("notifiedVersion")

    /** Which Discord versions the launcher installs and updates to. */
    var track: DiscordTrack
        get() = DiscordTrack.named(store.getString("discordTrack", null))
        set(value) = store.edit { putString("discordTrack", value.name) }

    /**
     * The newest Discord of each channel, as the servers said it the last time. Only until they answer again: the
     * screens don't call it up to date.
     */
    var latest: Map<DiscordChannel, DiscordVersion>
        get() = latestOfText(store.getString("latestDiscord", null))
        set(value) = store.edit { putString("latestDiscord", latestToText(value)) }

    /** The Discord versions that the modded app had on this phone, the newest first. */
    var installedVersions: List<DiscordVersion>
        get() = store.getString("installedDiscord", null).orEmpty().split(',')
            .mapNotNull { it.toLongOrNull()?.let(::discordVersionOf) }
        set(value) = store.edit { putString("installedDiscord", value.joinToString(",") { it.code.toString() }) }

    private fun flag(name: String, default: Boolean) =
        property({ getBoolean(name, default) }, { putBoolean(name, it) })

    private fun number(name: String, default: Int) = property({ getInt(name, default) }, { putInt(name, it) })

    private fun text(name: String) = property({ getString(name, null) }, { putString(name, it) })

    private fun <T> property(
        read: SharedPreferences.() -> T,
        write: SharedPreferences.Editor.(T) -> Unit,
    ) = object : ReadWriteProperty<Any?, T> {
        override fun getValue(thisRef: Any?, property: KProperty<*>) = store.read()
        override fun setValue(thisRef: Any?, property: KProperty<*>, value: T) = store.edit { write(value) }
    }

    private fun SharedPreferences.edit(change: SharedPreferences.Editor.() -> Unit) = edit().apply(change).apply()
}
