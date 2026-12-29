package app.duskcord.xposed.phoenix.settings

import java.io.File

/**
 * Keeps Duskcord's section out of Phoenix's settings after Phoenix closed by a crash while the section was there.
 *
 * Phoenix's Switch Back button is in its settings. So a section that crashes them must stay out, or the user couldn't
 * leave Phoenix. It stays out until the next version of Duskcord, which can bring a fix.
 *
 * [crashed] tells how a process of the app ended: true for a crash or for not responding, false for another end, and
 * null if Android doesn't say.
 */
internal class PagesGuard(
    private val dir: File,
    private val version: String,
    private val pid: Int,
    private val crashed: (pid: Int) -> Boolean?,
) {
    enum class Start {
        ALLOWED,

        /** Phoenix closed by a crash while the section was there, at the start before this one. */
        TURNED_OFF,

        /** Off since an earlier start, until the next version. */
        OFF,
    }

    private val shownFile get() = File(dir, SHOWN_FILE)
    private val offFile get() = File(dir, OFF_FILE)

    /** Whether the section may go into Phoenix's settings in this run. Called once, before the section shows. */
    fun start(): Start {
        val offFor = read(offFile)
        if (offFor == version) return Start.OFF
        if (offFor != null) offFile.delete()

        val shownBy = read(shownFile)?.toIntOrNull()
        shownFile.delete()
        if (shownBy == null || crashed(shownBy) != true) return Start.ALLOWED

        write(offFile, version)
        return Start.TURNED_OFF
    }

    /** Duskcord's views are about to show in Phoenix's settings. */
    fun shown() = write(shownFile, pid.toString())

    /** Duskcord's views left Phoenix's settings. */
    fun hidden() {
        shownFile.delete()
    }

    private fun read(file: File) = runCatching { file.readText().trim() }.getOrNull()?.takeIf { it.isNotEmpty() }

    private fun write(file: File, text: String) {
        runCatching {
            dir.mkdirs()
            file.writeText(text)
        }
    }

    companion object {
        const val SHOWN_FILE = "phoenix-pages-shown"
        const val OFF_FILE = "phoenix-pages-off"
    }
}
