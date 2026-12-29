package app.duskcord.xposed.network.engine

import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.serialization.Serializable

@Serializable
internal class LogEntry(val time: Long, val level: String, val message: String)

/**
 * The engine's recent history, for the diagnostics.
 *
 * It's about the engine's own work only. Hosts the app connects to, addresses, and traffic never go in, and [redact]
 * makes sure of the parts that come from elsewhere.
 *
 * With [keep], it lasts longer than the app's process, so that what went wrong in the morning can still be read in the
 * evening. It stays on the device.
 */
internal class EngineLog(
    private val now: () -> Long = System::currentTimeMillis,
    /** What an earlier [keep] got. */
    previous: List<LogEntry> = emptyList(),
    /** Called with everything that's in the log, shortly after something was added. */
    private val keep: ((List<LogEntry>) -> Unit)? = null,
    /** Runs a task on another thread after a while. */
    private val later: (delayMs: Long, task: () -> Unit) -> Unit = { _, task -> task() },
    private val sink: (level: String, message: String) -> Unit = { _, _ -> },
) {
    private val entries = ArrayDeque(previous.takeLast(MAX_ENTRIES))
    private val keeping = AtomicBoolean()

    fun info(message: String) = add("info", message)
    fun warn(message: String) = add("warn", message)

    /** @param limit How many of the newest entries to return. */
    fun snapshot(limit: Int = MAX_ENTRIES): List<LogEntry> = synchronized(entries) { entries.takeLast(limit) }

    private fun add(level: String, message: String) {
        val text = redact(message)
        synchronized(entries) {
            if (entries.size == MAX_ENTRIES) entries.removeFirst()
            entries += LogEntry(now(), level, text)
        }
        sink(level, text)
        keepSoon()
    }

    /** Entries mostly come several at a time, and one write is enough for them. */
    private fun keepSoon() {
        val keep = keep ?: return
        if (!keeping.compareAndSet(false, true)) return
        try {
            later(KEEP_DELAY_MS) {
                // In this order, so that whatever is added during the write gets one of its own.
                keeping.set(false)
                keep(snapshot())
            }
        } catch (_: RuntimeException) {
            // The engine was stopped.
            keeping.set(false)
        } catch (_: OutOfMemoryError) {
            // That's also what the system throws when it has no threads left.
            keeping.set(false)
        }
    }

    companion object {
        /** A day with problems fills about a hundred. */
        const val MAX_ENTRIES = 400
        private const val KEEP_DELAY_MS = 1_000L

        private val URL = Regex("""\b\w+://\S+""")
        private val IPV4 = Regex("""\b\d{1,3}(\.\d{1,3}){3}\b""")
        private val IPV6 = Regex("""(?<![\w:])(?=[0-9a-fA-F:]*::|(?:[0-9a-fA-F]+:){4})[0-9a-fA-F:]{2,}(?![\w:])""")

        /** Discord's tokens, and any other long run of key-like characters. */
        private val SECRET = Regex("""[\w-]{20,}(\.[\w-]+)*""")

        fun redact(text: String): String = text
            .replace(URL, "<url>")
            .replace(SECRET, "<redacted>")
            .replace(IPV4, "<address>")
            .replace(IPV6, "<address>")
    }
}
