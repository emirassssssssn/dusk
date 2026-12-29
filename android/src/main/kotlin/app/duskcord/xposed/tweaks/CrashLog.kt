package app.duskcord.xposed.tweaks

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import android.os.Process
import androidx.annotation.RequiresApi
import app.duskcord.bridge.asDelegate
import app.duskcord.core.hostVersion
import app.duskcord.core.toNativeMap
import app.duskcord.xposed.DuskcordConstants
import app.duskcord.xposed.api.registerNativeMethod
import app.duskcord.xposed.hook
import app.duskcord.xposed.method
import app.duskcord.xposed.tweak
import app.duskcord.xposed.crashes.CrashHandler
import app.duskcord.xposed.crashes.CrashList
import app.duskcord.xposed.crashes.CrashRecord
import app.duskcord.xposed.crashes.CrashStore
import app.duskcord.xposed.crashes.CrashText
import app.duskcord.xposed.crashes.ExitRecord
import app.duskcord.xposed.crashes.ExitReasons
import app.duskcord.xposed.crashes.exitReasonName
import java.io.File
import java.io.InputStream
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/** Largest part of an ANR trace that is read. The main thread comes first. */
private const val MAX_TRACE_BYTES = 256 * 1024

/**
 * Saves crashes on the phone, and lists them with Android's exit reasons for Settings > Duskcord > Crash log.
 * Records hold no private data, and nothing leaves the phone.
 */
val crashLog by tweak {
    val store = CrashStore(File(appInfo.dataDir, "${DuskcordConstants.FILES_DIR}/crashes"))
    val packageName = appInfo.packageName
    val appContext = AtomicReference<Context?>(null)
    val lastError = AtomicReference<Throwable?>(null)

    fun save(kind: String, thread: String?, type: String, message: String, stack: String, plugins: List<String>) =
        store.write(
            CrashRecord(
                kind = kind,
                time = System.currentTimeMillis(),
                pid = Process.myPid(),
                thread = thread,
                type = CrashText.clean(type, CrashText.MAX_DESCRIPTION),
                message = CrashText.clean(message, CrashText.MAX_MESSAGE),
                stack = CrashText.clean(stack, CrashText.MAX_STACK),
                duskcord = DuskcordConstants.LOADER_VERSION,
                discord = runCatching { hostVersion.toString() }.getOrNull(),
                android = "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT}), ${Build.MANUFACTURER}",
                plugins = plugins,
            ),
        )

    fun recordJava(thread: Thread, error: Throwable) {
        if (lastError.getAndSet(error) === error) return
        save("java", thread.name, error.javaClass.name, error.message.orEmpty(), error.stackTraceToString(), emptyList())
    }

    // Android only says "closed itself" for these, so the stack tells who did it
    val exited = AtomicBoolean(false)
    fun recordExit(how: String) {
        // A crash closes the app this way too, and it has its own record
        if (lastError.get() != null || exited.getAndSet(true)) return
        val thread = Thread.currentThread()
        save("exit", thread.name, how, "", CrashText.callerStack(thread.stackTrace), emptyList())
    }

    // Other crash reporters install theirs while the app starts, so this wraps them again later
    fun install() {
        val current = Thread.getDefaultUncaughtExceptionHandler()
        if (current is CrashHandler) return
        Thread.setDefaultUncaughtExceptionHandler(CrashHandler(current, ::recordJava))
    }

    runCatching {
        Runtime::class.java.method("exit", Int::class.javaPrimitiveType).hook {
            before { recordExit("Runtime.exit(${args[0]})") }
        }
        Process::class.java.method("killProcess", Int::class.javaPrimitiveType).hook {
            before { if (args[0] == Process.myPid()) recordExit("Process.killProcess") }
        }
    }.onFailure { log.e(it) { "Failed to watch exits" } }

    install()
    withAppContext { ctx ->
        appContext.set(ctx)
        install()
    }
    withAppActivity { install() }

    // Sync, as the app closes right after a fatal JavaScript error
    registerNativeMethod("duskcord.crashes.record") { args ->
        val argv = args.asDelegate()
        val type by argv.string()
        val message by argv.string()
        val stack by argv.string()
        val plugins by argv.arrayList()

        save("js", null, type, message, stack, plugins.take(100))
    }

    registerNativeMethod("duskcord.crashes.list") {
        val clearedAt = store.clearedAt
        val supported = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
        val exits = appContext.get()?.takeIf { supported }?.let { ctx ->
            runCatching { readExits(ctx, packageName, clearedAt) }
                .onFailure { log.e(it) { "Failed to read exit reasons" } }
                .getOrNull()
        }.orEmpty()

        CrashList(
            records = store.records(),
            exits = exits,
            exitsSupported = supported,
            clearedAt = clearedAt,
        ).toNativeMap()
    }

    registerNativeMethod("duskcord.crashes.clear") {
        store.clear()
        true
    }
}

@RequiresApi(Build.VERSION_CODES.R)
internal fun readExits(ctx: Context, packageName: String, clearedAt: Long?): List<ExitRecord> =
    ctx.getSystemService(ActivityManager::class.java)
        .getHistoricalProcessExitReasons(packageName, 0, 0)
        // Discord's ":phoenix" process only restarts the app
        .filter { it.processName == packageName && (clearedAt == null || it.timestamp > clearedAt) }
        .sortedByDescending { it.timestamp }
        .map { info ->
            ExitRecord(
                reason = exitReasonName(info.reason),
                time = info.timestamp,
                pid = info.pid,
                importance = info.importance,
                status = info.status,
                description = info.description?.let { CrashText.clean(it, CrashText.MAX_DESCRIPTION) },
                pssKb = info.pss,
                rssKb = info.rss,
                trace = if (info.reason == ExitReasons.ANR) readTrace(info) else null,
            )
        }

@RequiresApi(Build.VERSION_CODES.R)
private fun readTrace(info: ApplicationExitInfo): String? = runCatching {
    info.traceInputStream?.use { CrashText.mainThreadOf(it.readStart(MAX_TRACE_BYTES).decodeToString()) }
}.getOrNull()

private fun InputStream.readStart(max: Int): ByteArray {
    val buffer = ByteArray(max)
    var size = 0
    while (size < max) {
        val read = read(buffer, size, max - size)
        if (read < 0) break
        size += read
    }
    return buffer.copyOf(size)
}
