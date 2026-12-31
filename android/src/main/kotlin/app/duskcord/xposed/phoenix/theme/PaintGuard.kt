package app.duskcord.xposed.phoenix.theme

import java.io.File

/**
 * Keeps themes off Phoenix's own screens after Phoenix closed by a crash while they were new there.
 *
 * A theme changes every batch that Phoenix draws. If that closed Phoenix on a phone, it would close on every start. So
 * the first time themes show with a version of Duskcord, a crash counts against them, and they stay off until the
 * next version, which can bring a fix. Once they showed for a while without a crash, they are trusted, and a crash of
 * Phoenix for another reason doesn't turn them off.
 *
 * [crashed] tells how a process of the app ended: true for a crash or for not responding, false for another end, and
 * null if Android doesn't say.
 */
internal class PaintGuard(
    private val dir: File,
    private val version: String,
    private val pid: Int,
    private val crashed: (pid: Int) -> Boolean?,
) {
    enum class Start {
        ALLOWED,

        /** Phoenix closed by a crash while themes were new, at the start before this one. */
        TURNED_OFF,

        /** Off since an earlier start, until the next version. */
        OFF,
    }

    private val trialFile get() = File(dir, TRIAL_FILE)
    private val offFile get() = File(dir, OFF_FILE)
    private val provenFile get() = File(dir, PROVEN_FILE)

    /** Whether themes may show in this run. Called once, before any batch is changed. */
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

    /** Whether themes showed with this version without a crash. */
    val proven: Boolean
        get() = read(provenFile) == version

    /** The first batch gets the colors of a theme. */
    fun enter() = write(trialFile, pid.toString())

    /** Themes showed long enough without a crash. */
    fun prove() {
        write(provenFile, version)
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
        const val TRIAL_FILE = "phoenix-paint-trial"
        const val OFF_FILE = "phoenix-paint-off"
        const val PROVEN_FILE = "phoenix-paint-proven"
    }
}
