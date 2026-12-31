package app.duskcord.xposed.phoenix.style

import java.io.File

/**
 * Keeps a set of style rules off Phoenix's own screens after Phoenix closed by a crash while the rules were new
 * there.
 *
 * A style sets props on the views that Phoenix draws. If a rule closed Phoenix on a phone, it would close on every
 * start. So while a set of rules is new, a crash counts against it, and that set stays off. Other rules still show:
 * once the user changes the sheet or turns a plugin off, the styles get their next try. A set that showed for a
 * while without a crash is trusted, and a crash of Phoenix for another reason doesn't turn it off.
 *
 * [crashed] tells how a process of the app ended: true for a crash or for not responding, false for another end, and
 * null if Android doesn't say.
 */
internal class StyleGuard(
    private val dir: File,
    private val pid: Int,
    private val crashed: (pid: Int) -> Boolean?,
) {
    private val trialFile get() = File(dir, TRIAL_FILE)
    private val offFile get() = File(dir, OFF_FILE)
    private val provenFile get() = File(dir, PROVEN_FILE)

    private var off: List<String> = emptyList()
    private var proven: List<String> = emptyList()

    /**
     * Reads what the last runs left. Called once, before any rule shows. Returns true if Phoenix closed by a crash
     * while a set of rules was new, at the start before this one.
     */
    @Synchronized
    fun start(): Boolean {
        off = lines(offFile)
        proven = lines(provenFile)

        val trial = read(trialFile)?.split(' ')
        trialFile.delete()
        val triedBy = trial?.getOrNull(0)?.toIntOrNull()
        val signature = trial?.getOrNull(1)?.takeIf(::isSignature)
        if (triedBy == null || signature == null || crashed(triedBy) != true) return false

        off = (off - signature + signature).takeLast(KEPT)
        proven = proven - signature
        write(offFile, off.joinToString("\n"))
        write(provenFile, proven.joinToString("\n"))
        return true
    }

    /** Whether the rules with this signature may show. */
    @Synchronized
    fun allows(signature: String): Boolean = signature !in off

    /** Whether the rules with this signature showed without a crash before. */
    @Synchronized
    fun isProven(signature: String): Boolean = signature in proven

    /** The first view gets the props of rules that are new. */
    @Synchronized
    fun enter(signature: String) {
        if (isSignature(signature)) write(trialFile, "$pid $signature")
    }

    /** The rules showed long enough without a crash. */
    @Synchronized
    fun prove(signature: String) {
        if (!isSignature(signature)) return
        proven = (proven - signature + signature).takeLast(KEPT)
        write(provenFile, proven.joinToString("\n"))
        trialFile.delete()
    }

    /** No rules show anymore, so a crash from here on isn't theirs. */
    @Synchronized
    fun leave() {
        trialFile.delete()
    }

    private fun lines(file: File) = read(file)?.lines()?.map { it.trim() }?.filter(::isSignature)?.takeLast(KEPT) ?: emptyList()

    private fun read(file: File) = runCatching { file.readText().trim() }.getOrNull()?.takeIf { it.isNotEmpty() }

    private fun write(file: File, text: String) {
        runCatching {
            dir.mkdirs()
            file.writeText(text)
        }
    }

    companion object {
        const val TRIAL_FILE = "phoenix-style-trial"
        const val OFF_FILE = "phoenix-style-off"
        const val PROVEN_FILE = "phoenix-style-proven"

        /** How many sets of rules are kept as off, and as many as trusted. */
        const val KEPT = 16

        private fun isSignature(text: String) = text.length in 1..64 && text.all { it in '0'..'9' || it in 'a'..'f' }
    }
}
