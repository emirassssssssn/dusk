package app.duskcord.xposed.phoenix

import app.duskcord.Logger
import app.duskcord.xposed.DuskcordJson
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Most lines of a stack trace that a line keeps. */
private const val MAX_TRACE = 12

/** Most characters of an error's message that a line keeps. */
private const val MAX_MESSAGE = 300

/**
 * Duskcord's lines about Phoenix, for the console of Duskcord's pages in Phoenix and for a log file in Settings >
 * Duskcord > Log files. See `docs/phoenix.md`.
 *
 * Phoenix runs without React Native, so it has no console of its own. The newest [maxRecent] lines stay here for the
 * console. The file gets them only while "Save logs to a file" is on: until Phoenix starts and Duskcord knows the
 * switch, the lines wait, at most [maxWaiting] of them. With the switch off, or in a Discord without Phoenix, the
 * waiting lines are dropped. The lines hold Duskcord's own words, numbers and the names of Phoenix's views, never a
 * text that the user wrote or sees. They look like the lines of the console's files.
 */
internal class PhoenixLog(
    private val now: () -> Long = System::currentTimeMillis,
    private val maxWaiting: Int = MAX_WAITING,
    private val maxRecent: Int = MAX_RECENT,
) {
    enum class Level(val letter: Char) { INFO('I'), WARN('W'), ERROR('E') }

    /** A line of the console. [text] has the error and its stack, if there was one. */
    data class Line(val time: Long, val level: Level, val text: String) {
        /** The line as the log file has it. */
        fun format() = buildString {
            append(stamp(time)).append(' ').append(level.letter).append(" [phoenix] ")
            append(text.replace(LINE_BREAK, "\n    ")).append('\n')
        }
    }

    private val lock = Any()

    /** Lines that wait for [open]. Null once they went to the file or were dropped. */
    private var waiting: MutableList<Line>? = ArrayList()

    private val recent = ArrayDeque<Line>()

    private var write: ((String) -> Unit)? = null

    /**
     * Grows by one with every line and with [clear], so the console knows when to draw its lines again, and how many
     * lines came while it was paused.
     */
    var version = 0L
        private set

    /** Whether lines go to a file. */
    val writing: Boolean get() = synchronized(lock) { write != null }

    /** Why the file stopped, as the console says it, until the next [open]. Null while nothing failed. */
    val failure: String? get() = synchronized(lock) { failed }

    private var failed: String? = null

    fun add(level: Level, text: String, error: Throwable? = null) {
        val line = Line(now(), level, describe(text, error))
        synchronized(lock) {
            version++
            recent.addLast(line)
            while (recent.size > maxRecent) recent.removeFirst()

            val write = write
            if (write != null) {
                send(write, line.format())
                return
            }
            val lines = waiting ?: return
            if (lines.size < maxWaiting) lines += line
        }
    }

    /**
     * Sends the lines to [write] from now on, [header] first. The lines that waited come after it. Dropped lines never
     * reach a file, so when the user turns the switch on later, the file starts with the lines after that.
     */
    fun open(header: String, write: (String) -> Unit) {
        synchronized(lock) {
            if (this.write != null) return
            val lines = waiting.orEmpty()
            waiting = null
            failed = null
            this.write = write
            send(write, header + lines.joinToString("") { it.format() })
        }
    }

    /** Stops the file, as the user turned the switch off. The console keeps its lines. */
    fun close() {
        synchronized(lock) {
            write = null
            waiting = null
        }
    }

    /** Drops the waiting lines, as the switch is off or this Discord has no Phoenix client. */
    fun drop() = close()

    /** The console's lines, oldest first. */
    fun lines(): List<Line> = synchronized(lock) { recent.toList() }

    /** The console's lines, oldest first, and the [version] that they belong to. */
    fun snapshot(): Pair<List<Line>, Long> = synchronized(lock) { recent.toList() to version }

    /** Empties the console. The file keeps its lines. */
    fun clear() {
        synchronized(lock) {
            recent.clear()
            version++
        }
    }

    /** A write that fails stops the file. Phoenix goes on. */
    private fun send(write: (String) -> Unit, text: String) {
        try {
            write(text)
        } catch (e: Exception) {
            this.write = null
            failed = shortError(e)
        }
    }

    private fun describe(text: String, error: Throwable?) = buildString {
        append(text)
        var cause = error
        var depth = 0
        while (cause != null && depth < 2) {
            append(if (depth == 0) "\n" else "\nCaused by: ")
            append(cause.javaClass.name)
            cause.message?.let { append(": ").append(it.take(MAX_MESSAGE).replace("\n", " ")) }
            cause.stackTrace.take(MAX_TRACE).forEach { append("\n    at ").append(it) }
            cause = cause.cause
            depth++
        }
    }

    companion object {
        /** Most lines that wait for the file. Later ones are left out. */
        const val MAX_WAITING = 300

        /** Lines that the console keeps. */
        const val MAX_RECENT = 500

        /** Local date and time to the millisecond, like the console's `2026-12-25 23:10:41.123`. */
        fun stamp(time: Long): String = SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSS", Locale.US).format(Date(time))

        private val LINE_BREAK = Regex("\r?\n")

        /** The name of an error's class in front of its message, like `java.io.IOException: `. */
        private val ERROR_CLASS = Regex("^(?:[\\w$]+\\.)+[\\w$]*(?:Exception|Error): ")

        /** The first line of an error's message without its class, as the other client's console names a failure. */
        fun shortError(error: Throwable): String {
            val first = error.message.orEmpty().lineSequence().first().trim().replace(ERROR_CLASS, "")
            return first.ifEmpty { error.javaClass.simpleName }
        }
    }
}

/** Logs to Android's log, and keeps the line for the log file of [file]. */
internal class PhoenixLogger(private val log: Logger, private val file: PhoenixLog) {
    fun i(text: String) {
        log.i(text)
        file.add(PhoenixLog.Level.INFO, text)
    }

    fun w(text: String, error: Throwable? = null) {
        log.w(text, error)
        file.add(PhoenixLog.Level.WARN, text, error)
    }

    fun e(text: String, error: Throwable? = null) {
        log.e(text, error)
        file.add(PhoenixLog.Level.ERROR, text, error)
    }
}

/** Whether "Save logs to a file" is on, in the preferences that Duskcord's script keeps in [file]. Off by default. */
internal fun savesLogs(file: File): Boolean = runCatching {
    DuskcordJson.parseToJsonElement(file.readText()).jsonObject["saveLogs"]?.jsonPrimitive?.booleanOrNull
}.getOrNull() == true
