package app.duskcord.xposed.phoenix.screens

import java.io.File

/**
 * Keeps Duskcord's scripts off Phoenix's own screens after Phoenix closed by a crash while that was new.
 *
 * Plugins put views into Phoenix's screens and hide some of its own, in the chat that opens with the app. If that
 * closed Phoenix on a phone, it would close again and again. So the first time it happens with a version of
 * Duskcord, a crash counts against it, and the scripts stay off Phoenix's screens until the next version, which can
 * bring a fix. Once it went well for a while, a crash of Phoenix for another reason changes nothing.
 *
 * [crashed] tells how a process of the app ended: true for a crash or for not responding, false for another end, and
 * null if Android doesn't say.
 */
internal class ScreensGuard(
    private val dir: File,
    private val version: String,
    private val pid: Int,
    private val crashed: (pid: Int) -> Boolean?,
) {
    enum class Start {
        ALLOWED,

        /** Phoenix closed by a crash while this was new, at the start before this one. */
        TURNED_OFF,

        /** Off since an earlier start, until the next version. */
        OFF,
    }

    private val trialFile get() = File(dir, TRIAL_FILE)
    private val offFile get() = File(dir, OFF_FILE)
    private val provenFile get() = File(dir, PROVEN_FILE)

    /** Whether the scripts may change Phoenix's screens in this run. Called once, before any change. */
    fun start(): Start {
        val offFor = read(offFile)
        if (offFor == version) return Start.OFF
        if (offFor != null) offFile.delete()

        val triedBy = read(trialFile)?.toIntOrNull()
        trialFile.delete()
        if (triedBy == null || crashed(triedBy) != true) return Start.ALLOWED

        write(offFile, version)
        return Start.TURNED_OFF
    }

    /** Whether the scripts changed Phoenix's screens with this version without a crash. */
    val proven: Boolean
        get() = read(provenFile) == version

    /** The first view of a script goes into one of Phoenix's screens, or the first of Phoenix's views is hidden. */
    fun enter() = write(trialFile, pid.toString())

    /** The changes showed long enough without a crash. */
    fun prove() {
        write(provenFile, version)
        trialFile.delete()
    }

    /** Nothing of the scripts is on Phoenix's screens anymore, so a crash from here on isn't theirs. */
    fun leave() {
        trialFile.delete()
    }

    private fun read(file: File) = runCatching { file.readText().trim() }.getOrNull()?.takeIf { it.isNotEmpty() }

    private fun write(file: File, text: String) {
        runCatching {
            dir.mkdirs()
            file.writeText(text)
        }
    }

    companion object {
        const val TRIAL_FILE = "phoenix-screens-trial"
        const val OFF_FILE = "phoenix-screens-off"
        const val PROVEN_FILE = "phoenix-screens-proven"
    }
}
