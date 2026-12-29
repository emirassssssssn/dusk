package app.duskcord.xposed.crashes

import java.io.File
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * A crash that Duskcord saw, saved on the phone.
 *
 * No field has a default value, as the bridge leaves those out.
 */
@Serializable
internal data class CrashRecord(
    /** `java` or `js`. */
    val kind: String,
    val time: Long,
    val pid: Int,
    val thread: String?,
    /** Class of the exception, or name of the JavaScript error. */
    val type: String,
    val message: String,
    val stack: String,
    val duskcord: String,
    val discord: String?,
    val android: String,
    /** External plugins that ran, as `id version`. */
    val plugins: List<String>,
)

/** Why Android says that the main process ended, from `ApplicationExitInfo`. */
@Serializable
internal data class ExitRecord(
    /** One of [exitReasonName]. */
    val reason: String,
    val time: Long,
    val pid: Int,
    /** `RunningAppProcessInfo.IMPORTANCE_*` when the process ended. */
    val importance: Int,
    /** Exit code, or signal for [ExitReasons.SIGNALED]. */
    val status: Int,
    val description: String?,
    val pssKb: Long,
    val rssKb: Long,
    /** Start of the main thread's trace, for [ExitReasons.ANR]. */
    val trace: String?,
)

@Serializable
internal data class CrashList(
    /** Newest first. */
    val records: List<CrashRecord>,
    /** Newest first. */
    val exits: List<ExitRecord>,
    /** Android tells why the app closed from Android 11. */
    val exitsSupported: Boolean,
    val clearedAt: Long?,
)

/**
 * Records in [dir], newest first. Never throws, as it runs while the app crashes.
 * Keeps [MAX_RECORDS] of each kind, so restarts don't push out crashes.
 */
internal class CrashStore(
    private val dir: File,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private val json = Json { ignoreUnknownKeys = true }
    private val clearedAtFile get() = File(dir, CLEARED_AT_FILE)

    /** Time of the last [clear], which hides older exits. */
    val clearedAt: Long?
        get() = runCatching { clearedAtFile.readText().trim().toLong() }.getOrNull()

    fun write(record: CrashRecord): Boolean = runCatching {
        dir.mkdirs()
        File(dir, "${record.time}-${record.kind}-${record.pid}$RECORD_SUFFIX")
            .writeText(json.encodeToString(CrashRecord.serializer(), record))
        recordFiles()
            .filter { it.name.contains("-${record.kind}-") }
            .drop(MAX_RECORDS)
            .forEach { it.delete() }
        true
    }.getOrDefault(false)

    fun records(): List<CrashRecord> = recordFiles().mapNotNull { file ->
        runCatching { json.decodeFromString(CrashRecord.serializer(), file.readText()) }.getOrNull()
    }

    fun clear() {
        recordFiles().forEach { it.delete() }
        runCatching {
            dir.mkdirs()
            clearedAtFile.writeText(now().toString())
        }
    }

    /** Newest first, by the time at the start of the name. */
    private fun recordFiles(): List<File> =
        dir.listFiles { file -> file.isFile && file.name.endsWith(RECORD_SUFFIX) }
            ?.sortedByDescending { it.name.substringBefore('-').toLongOrNull() ?: 0 }
            .orEmpty()

    companion object {
        const val MAX_RECORDS = 20
        private const val RECORD_SUFFIX = ".json"
        private const val CLEARED_AT_FILE = "cleared-at"
    }
}

/** Keeps records short and free of private data. */
internal object CrashText {
    const val MAX_MESSAGE = 2_000
    const val MAX_STACK = 12_000
    const val MAX_TRACE = 8_000
    const val MAX_DESCRIPTION = 500

    private const val CUT_NOTE = "\n[cut]"

    private val replacements = listOf(
        // Discord tokens, also the old MFA ones
        Regex("""(?<![\w-])[\w-]{24,28}\.[\w-]{6}\.[\w-]{25,110}(?![\w-])""") to "[token]",
        Regex("""(?<![\w-])mfa\.[\w-]{20,}""") to "[token]",
        Regex("""(?i)\b(authorization|token|password|secret)(["']?\s*[:=]\s*["']?)[^\s"',;]+""") to "$1$2[removed]",
        Regex("""[\w.+-]+@[\w-]+\.[\w.-]+""") to "[email]",
        // Queries and fragments of links can hold keys
        Regex("""(https?://[^\s?#"']+)[?#][^\s"']*""") to "$1?[removed]",
    )

    fun redact(text: String): String =
        replacements.fold(text) { result, (pattern, replacement) -> pattern.replace(result, replacement) }

    fun cut(text: String, max: Int): String =
        if (text.length <= max) text else text.take(max - CUT_NOTE.length) + CUT_NOTE

    /** Redacts and cuts. */
    fun clean(text: String, max: Int) = cut(redact(text), max)

    /** Frames of the hook itself, which come first in the stack of a hooked call. */
    private val hookFrames = listOf(
        "dalvik.system.VMStack",
        "java.lang.Thread",
        "java.lang.reflect.",
        "de.robv.android.xposed.",
        "org.lsposed.",
        "LSPHooker",
        "app.duskcord.xposed.HookScope",
        "app.duskcord.xposed.MethodHookBuilder",
        "app.duskcord.xposed.HookHelper",
        "app.duskcord.xposed.tweaks.CrashLog",
        "app.duskcord.xposed.crashes.",
    )

    /** Stack of the code that called a hooked method, without the hook's own frames. */
    fun callerStack(frames: Array<StackTraceElement>, max: Int = 40): String =
        frames.asSequence()
            .dropWhile { frame -> hookFrames.any { frame.className.startsWith(it) } }
            .take(max)
            .joinToString("\n") { "\tat $it" }
            .let { clean(it, MAX_STACK) }

    /** Block of the `"main"` thread from an ANR trace, or its start without one. */
    fun mainThreadOf(trace: String): String {
        val start = trace.indexOf("\n\"main\"").let { if (it < 0) trace.indexOf("\"main\"") else it + 1 }
        if (start < 0) return clean(trace, MAX_TRACE)
        val end = trace.indexOf("\n\n", start).let { if (it < 0) trace.length else it }
        return clean(trace.substring(start, end), MAX_TRACE)
    }
}

/** `ApplicationExitInfo.REASON_*`, which the unit tests can't read from Android. */
internal object ExitReasons {
    const val UNKNOWN = 0
    const val EXIT_SELF = 1
    const val SIGNALED = 2
    const val LOW_MEMORY = 3
    const val CRASH = 4
    const val CRASH_NATIVE = 5
    const val ANR = 6
    const val INITIALIZATION_FAILURE = 7
    const val PERMISSION_CHANGE = 8
    const val EXCESSIVE_RESOURCE_USAGE = 9
    const val USER_REQUESTED = 10
    const val USER_STOPPED = 11
    const val DEPENDENCY_DIED = 12
    const val OTHER = 13
    const val FREEZER = 14
    const val PACKAGE_STATE_CHANGE = 15
    const val PACKAGE_UPDATED = 16
}

internal fun exitReasonName(reason: Int): String = when (reason) {
    ExitReasons.EXIT_SELF -> "exit-self"
    ExitReasons.SIGNALED -> "signaled"
    ExitReasons.LOW_MEMORY -> "low-memory"
    ExitReasons.CRASH -> "crash"
    ExitReasons.CRASH_NATIVE -> "crash-native"
    ExitReasons.ANR -> "anr"
    ExitReasons.INITIALIZATION_FAILURE -> "initialization-failure"
    ExitReasons.PERMISSION_CHANGE -> "permission-change"
    ExitReasons.EXCESSIVE_RESOURCE_USAGE -> "excessive-resource-usage"
    ExitReasons.USER_REQUESTED -> "user-requested"
    ExitReasons.USER_STOPPED -> "user-stopped"
    ExitReasons.DEPENDENCY_DIED -> "dependency-died"
    ExitReasons.OTHER -> "other"
    ExitReasons.FREEZER -> "freezer"
    ExitReasons.PACKAGE_STATE_CHANGE -> "package-state-change"
    ExitReasons.PACKAGE_UPDATED -> "package-updated"
    else -> "unknown"
}

/**
 * Records uncaught exceptions, then hands them to the handler before it, so the app closes as before.
 *
 * Can wrap another instance, which then sees the same exception again. [record] skips that one.
 */
internal class CrashHandler(
    private val previous: Thread.UncaughtExceptionHandler?,
    private val record: (Thread, Throwable) -> Unit,
) : Thread.UncaughtExceptionHandler {
    override fun uncaughtException(thread: Thread, error: Throwable) {
        try {
            record(thread, error)
        } catch (_: Throwable) {
        }
        previous?.uncaughtException(thread, error)
    }
}
