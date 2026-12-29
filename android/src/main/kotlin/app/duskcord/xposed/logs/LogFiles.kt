package app.duskcord.xposed.logs

import java.io.File
import java.io.OutputStream
import java.io.RandomAccessFile
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlinx.serialization.Serializable

/** A log file, for Settings > Duskcord > Log files. */
@Serializable
internal data class LogFileInfo(
    val name: String,
    val size: Long,
    val modified: Long,
    /** Whether this run of the app writes to it. */
    val current: Boolean,
)

@Serializable
internal data class LogFileList(
    /** Newest first. */
    val files: List<LogFileInfo>,
)

/**
 * Log files of the console in [dir]. The texts come from the app with secrets already hidden.
 *
 * A run of the app writes to `duskcord-<start>-<pid>.log`, and goes on in `duskcord-<start>-<pid>-2.log` and so on
 * after [maxFileBytes]. Keeps the newest [maxFiles] files and at most [maxTotalBytes] of them, never the current one.
 */
internal class LogFiles(
    private val dir: File,
    private val pid: Int,
    private val now: () -> Long = System::currentTimeMillis,
    private val maxFileBytes: Long = MAX_FILE_BYTES,
    private val maxFiles: Int = MAX_FILES,
    private val maxTotalBytes: Long = MAX_TOTAL_BYTES,
) {
    private val lock = Any()
    private var start: String? = null
    private var part = 1

    /** Name of the file this run writes to, or null before the first append. */
    val currentName: String?
        get() = synchronized(lock) { start?.let { nameOf(it, part) } }

    fun append(text: String): Boolean = synchronized(lock) {
        if (text.isEmpty()) return true
        val bytes = text.toByteArray(Charsets.UTF_8)

        dir.mkdirs()
        val stamp = start ?: formatStart(now()).also { start = it }
        var file = File(dir, nameOf(stamp, part))
        val size = file.length()
        if (size > 0 && size + bytes.size > maxFileBytes) {
            part++
            file = File(dir, nameOf(stamp, part))
        }

        file.appendBytes(bytes)
        prune(file.name)
        true
    }

    /** Newest first. */
    fun files(): List<LogFileInfo> {
        val current = currentName
        return logFiles().map { (file, _) ->
            LogFileInfo(file.name, file.length(), file.lastModified(), file.name == current)
        }
    }

    /**
     * Reads a file. A file over [maxBytes] gives its end, from the start of a line.
     *
     * @return The text, or null for a name that is no log file or a file that is gone.
     */
    fun read(name: String, maxBytes: Int = MAX_READ_BYTES): String? {
        val file = fileOf(name) ?: return null
        if (!file.isFile) return null

        RandomAccessFile(file, "r").use { input ->
            val size = input.length()
            if (size <= maxBytes) {
                val bytes = ByteArray(size.toInt())
                input.readFully(bytes)
                return bytes.toString(Charsets.UTF_8)
            }

            val bytes = ByteArray(maxBytes)
            input.seek(size - maxBytes)
            input.readFully(bytes)
            // From the next line, so no character is cut in two
            val from = bytes.indexOf('\n'.code.toByte()) + 1
            val left = size - maxBytes + from
            return "... ($left earlier bytes left out)\n" + String(bytes, from, bytes.size - from, Charsets.UTF_8)
        }
    }

    /** Copies a whole file. Returns false for a name that is no log file or a file that is gone. */
    fun copyTo(name: String, output: OutputStream): Boolean {
        val file = fileOf(name) ?: return false
        if (!file.isFile) return false
        file.inputStream().use { it.copyTo(output) }
        return true
    }

    fun delete(name: String): Boolean = synchronized(lock) {
        val file = fileOf(name) ?: return false
        file.delete()
    }

    fun clear() = synchronized(lock) {
        logFiles().forEach { (file, _) -> file.delete() }
    }

    private fun fileOf(name: String) = if (parseName(name) != null) File(dir, name) else null

    /** Log files with their names read, newest first. */
    private fun logFiles(): List<Pair<File, LogFileName>> =
        dir.listFiles().orEmpty()
            .mapNotNull { file -> parseName(file.name)?.let { file to it } }
            .sortedWith(compareByDescending<Pair<File, LogFileName>> { it.second.start }.thenByDescending { it.second.part })

    private fun prune(current: String) {
        var total = 0L
        logFiles().forEachIndexed { index, (file, _) ->
            if (file.name == current) {
                total += file.length()
                return@forEachIndexed
            }
            val size = file.length()
            if (index >= maxFiles || total + size > maxTotalBytes) file.delete() else total += size
        }
    }

    private fun nameOf(start: String, part: Int) =
        if (part == 1) "$PREFIX$start-$pid$SUFFIX" else "$PREFIX$start-$pid-$part$SUFFIX"

    companion object {
        const val MAX_FILE_BYTES = 1L shl 20
        const val MAX_FILES = 10
        const val MAX_TOTAL_BYTES = 10L shl 20

        /** Most of a file that the app gets to show. */
        const val MAX_READ_BYTES = 256 * 1024

        private const val PREFIX = "duskcord-"
        private const val SUFFIX = ".log"
        private val NAME = Regex("""duskcord-(\d{8}-\d{6})-(\d+)(?:-(\d+))?\.log""")

        internal fun formatStart(time: Long): String = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(Date(time))

        /** Reads the name of a log file. Null for any other name, so no path can reach another file. */
        internal fun parseName(name: String): LogFileName? {
            val match = NAME.matchEntire(name) ?: return null
            val (start, pid, part) = match.destructured
            return LogFileName(start, pid.toIntOrNull() ?: return null, part.toIntOrNull() ?: 1)
        }
    }
}

internal data class LogFileName(val start: String, val pid: Int, val part: Int)
