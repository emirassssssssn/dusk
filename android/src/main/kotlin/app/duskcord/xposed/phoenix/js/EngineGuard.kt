package app.duskcord.xposed.phoenix.js

import java.io.File

/**
 * Keeps Duskcord's JS engine off after Phoenix closed by a crash while the engine did something that can go wrong.
 *
 * The engine runs scripts of plugins, and Phoenix draws what they ask for. If that closes Phoenix, the engine stays off
 * until the user turns it on again, or until the next version of Duskcord, which can bring a fix. Duskcord's pages
 * that are written in Kotlin show in its place then, so the user still reaches Duskcord's settings and Phoenix's
 * Switch Back button.
 *
 * [crashed] tells how a process of the app ended: true for a crash or for not responding, false for another end, and
 * null if Android doesn't say.
 */
internal class EngineGuard(
    private val dir: File,
    private val version: String,
    private val pid: Int,
    private val crashed: (pid: Int) -> Boolean?,
) {
    enum class Start {
        ALLOWED,

        /** Phoenix closed by a crash in a [Phase] of the engine, at the start before this one. */
        TURNED_OFF,

        /** Off since an earlier start, until the next version. */
        OFF,
    }

    /** What the engine does while a crash counts against it. */
    enum class Phase(val file: String) {
        /** The scripts load and start. */
        STARTING("phoenix-engine-starting"),

        /** Phoenix has views that JS drew. */
        SHOWING("phoenix-engine-showing"),
    }

    private val offFile get() = File(dir, OFF_FILE)

    /** The phase in which Phoenix closed by a crash, after [start] returned [Start.TURNED_OFF]. */
    var crashedIn: Phase? = null
        private set

    /** Whether the engine stays off in this run, as [start] found. */
    val off: Boolean
        get() = read(offFile) == version

    /** Lets the engine start again from the next run on, as the user asked. */
    fun allow() {
        offFile.delete()
    }

    /** Whether the engine may start in this run. Called once, before the engine starts. */
    fun start(): Start {
        val offFor = read(offFile)
        if (offFor == version) return Start.OFF
        if (offFor != null) offFile.delete()

        for (phase in Phase.entries) {
            val file = File(dir, phase.file)
            val by = read(file)?.toIntOrNull()
            file.delete()
            if (by != null && crashedIn == null && crashed(by) == true) crashedIn = phase
        }
        if (crashedIn == null) return Start.ALLOWED

        write(offFile, version)
        return Start.TURNED_OFF
    }

    /** The engine begins [phase]. */
    fun enter(phase: Phase) = write(File(dir, phase.file), pid.toString())

    /** [phase] ended well. */
    fun leave(phase: Phase) {
        File(dir, phase.file).delete()
    }

    private fun read(file: File) = runCatching { file.readText().trim() }.getOrNull()?.takeIf { it.isNotEmpty() }

    private fun write(file: File, text: String) {
        runCatching {
            dir.mkdirs()
            file.writeText(text)
        }
    }

    companion object {
        const val OFF_FILE = "phoenix-engine-off"
    }
}
