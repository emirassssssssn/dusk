package app.duskcord.xposed.phoenix.js

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import app.duskcord.Logger
import app.duskcord.xposed.phoenix.PhoenixBridge
import app.duskcord.xposed.phoenix.PhoenixLogger
import app.duskcord.xposed.phoenix.ui.fileUri
import app.duskcord.xposed.tweaks.bridge.DuskcordBridgeRegistry
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.CountDownLatch

/** Duskcord's bridge methods, as every tweak registered them. */
internal object RegistryCalls : BridgeCalls {
    override fun sync(name: String, args: List<Any?>) = DuskcordBridgeRegistry.dispatchPlain(name, args)

    override fun async(name: String, args: List<Any?>, complete: (Map<String, Any?>) -> Unit) =
        DuskcordBridgeRegistry.dispatchPlainAsync(name, args, complete)
}

/**
 * Which theme Phoenix shows, kept in files. Phoenix only tells its theme with the colors of the first screen that
 * Duskcord reads, which is long after JS started. So JS starts with the theme of last time.
 *
 * [light] is what the colors of a settings screen tell. [base] is the one of Discord's four themes, which only the
 * colors of a theme's file can tell, see `PhoenixPainter`.
 */
internal class ThemeMemory(private val file: File) {
    @Volatile
    private var known: Boolean? = null

    @Volatile
    private var knownBase: String? = null

    @Volatile
    private var readBase = false
    private val baseFile get() = File(file.path + "-base")

    val light: Boolean
        get() = known ?: (runCatching { file.readText().trim() == LIGHT }.getOrDefault(false)).also { known = it }

    /** Discord's own name of the theme, such as `darker`, or null if Duskcord never could tell it. */
    val base: String?
        get() {
            if (!readBase) {
                knownBase = runCatching { baseFile.readText().trim() }.getOrNull()?.takeIf { it in BASES }
                readBase = true
            }
            return knownBase
        }

    fun set(light: Boolean) {
        if (this.light == light) return
        known = light
        runCatching {
            file.parentFile?.mkdirs()
            file.writeText(if (light) LIGHT else DARK)
        }
        // The base of last time is another theme then
        val base = base
        if (base != null && (base == LIGHT) != light) forgetBase()
    }

    fun setBase(name: String) {
        if (name !in BASES || base == name) return
        knownBase = name
        runCatching {
            file.parentFile?.mkdirs()
            baseFile.writeText(name)
        }
        set(name == LIGHT)
    }

    private fun forgetBase() {
        knownBase = null
        runCatching { baseFile.delete() }
    }

    private companion object {
        const val LIGHT = "light"
        const val DARK = "dark"
        val BASES = listOf("light", "dark", "darker", "midnight")
    }
}

/**
 * Duskcord's JS engine in Discord's Phoenix client: the thread that runs it, what it writes to the logs, and the
 * files it keeps. [EngineSession] does the work. See `docs/phoenix.md`.
 *
 * [layer] and [bundle] are the two scripts of the module's `assets/phoenix`: what stands in for Discord's React
 * Native side, and Duskcord's bundle. [stopped] runs once if the engine stops for good.
 */
internal class PhoenixEngine(
    private val bridge: PhoenixBridge,
    private val log: PhoenixLogger,
    private val console: Logger,
    private val layer: ByteArray,
    private val bundle: ByteArray,
    private val guard: EngineGuard,
    private val theme: ThemeMemory,
    private val pictures: File,
    private val stopped: (reason: String) -> Unit,
) : EngineOwner, EngineRunner {
    @Volatile
    private var handler: Handler? = null
    private val started = SystemClock.elapsedRealtimeNanos()

    /** The work that [wake] asked for last. */
    @Volatile
    private var wakeWork: (() -> Unit)? = null
    private val wakeUp = Runnable { wakeWork?.let(::guarded) }

    /** Pictures that were saved in this run, by the name of their file. */
    private val saved = HashSet<String>()

    val session = EngineSession(
        runner = this,
        calls = RegistryCalls,
        sink = object : ViewSink {
            override fun batch(batch: JsBatch) = bridge.jsBatch(batch)
            override fun settled() = bridge.jsSettled()
            override fun failed() = bridge.jsFailed()
        },
        owner = this,
        clock = { (SystemClock.elapsedRealtimeNanos() - started) / NANOS_PER_MS },
    )

    /** Starts the thread of the engine and lets it load Duskcord's scripts. Returns right away. */
    fun start() {
        val ready = CountDownLatch(1)
        // The engine counts the stack that its scripts use, and React needs a deep one
        Thread(null, {
            Looper.prepare()
            handler = Handler(Looper.myLooper()!!)
            ready.countDown()
            Looper.loop()
        }, THREAD_NAME, JsEngine.THREAD_STACK_BYTES).apply { isDaemon = true }.start()
        ready.await()

        post {
            // A crash from here on counts against the engine, until its start went well
            guard.enter(EngineGuard.Phase.STARTING)
            DuskcordBridgeRegistry.attachPlainJS(session)
            val began = SystemClock.elapsedRealtime()
            val ran = session.start(String(layer, Charsets.UTF_8), String(bundle, Charsets.UTF_8))
            if (!ran) {
                // A failure that Duskcord saw is no crash
                guard.leave(EngineGuard.Phase.STARTING)
                return@post
            }
            val took = SystemClock.elapsedRealtime() - began
            log.i("Duskcord's scripts loaded in $took ms, ${(layer.size + bundle.size) / 1024} KB of them")
            handler?.postDelayed({
                guard.leave(EngineGuard.Phase.STARTING)
                if (!session.failed) log.i("Duskcord's JS engine runs, with ${session.memoryBytes() / 1024} KB in use")
            }, START_WATCH_MS)
        }
    }

    /** Phoenix has views that JS drew, or has them no more. A crash while it has them counts against the engine. */
    fun showing(on: Boolean) {
        if (on) guard.enter(EngineGuard.Phase.SHOWING) else guard.leave(EngineGuard.Phase.SHOWING)
    }

    // region EngineRunner

    override fun post(work: () -> Unit) {
        handler?.post { guarded(work) }
    }

    override fun wake(delayMs: Long, work: () -> Unit) {
        val handler = handler ?: return
        wakeWork = work
        handler.removeCallbacks(wakeUp)
        handler.postDelayed(wakeUp, delayMs)
    }

    /** Nothing that goes wrong on the engine's thread may close the app. */
    private fun guarded(work: () -> Unit) {
        try {
            work()
        } catch (e: Throwable) {
            log.e("Work on the thread of Duskcord's JS engine failed", e)
        }
    }

    // endregion

    // region EngineOwner

    /** Console lines go where React Native's go: to Android's log. Duskcord's console keeps them itself. */
    override fun console(level: Int, text: String) {
        when {
            level >= JsEngine.LEVEL_ERROR -> console.e(text)
            level == JsEngine.LEVEL_WARN -> console.w(text)
            level == JsEngine.LEVEL_INFO -> console.i(text)
            else -> console.d(text)
        }
    }

    override fun trouble(text: String) = log.e(if (text.length > MAX_TROUBLE) text.take(MAX_TROUBLE) + " [cut]" else text)

    override fun stopped(reason: String) {
        DuskcordBridgeRegistry.attachPlainJS(null)
        guard.leave(EngineGuard.Phase.STARTING)
        guard.leave(EngineGuard.Phase.SHOWING)
        stopped.invoke(reason)
    }

    override fun theme(light: Boolean) = theme.set(light)

    override fun base(name: String) = theme.setBase(name)

    /**
     * Saves the picture that [dataUri] carries where Phoenix can read it. The name of the file comes from what the
     * address holds, so the same picture is saved once.
     */
    override fun image(dataUri: String): String? = try {
        if (dataUri.length > MAX_PICTURE_CHARS) throw IllegalArgumentException("The picture is too large")
        val picture = DataUri.parse(dataUri)?.takeIf { it.bytes.isNotEmpty() }
            ?: throw IllegalArgumentException("The address holds no picture")
        val name = hash(dataUri) + picture.extension
        val file = File(pictures, name)
        synchronized(saved) {
            if (saved.add(name)) {
                if (!file.isFile || file.length() != picture.bytes.size.toLong()) {
                    pictures.mkdirs()
                    file.writeBytes(picture.bytes)
                } else {
                    // So the cleanup at a later start keeps the pictures that are in use
                    file.setLastModified(System.currentTimeMillis())
                }
            }
        }
        fileUri(file.absolutePath)
    } catch (e: Exception) {
        log.w("A picture that Duskcord's JS drew couldn't be saved: ${e.message}")
        null
    }

    // endregion

    /** Removes pictures that no start used for [PICTURE_DAYS] days. Runs away from the engine's thread. */
    fun cleanPictures() {
        val before = System.currentTimeMillis() - PICTURE_DAYS * 24 * 60 * 60 * 1000
        runCatching { pictures.listFiles()?.forEach { if (it.isFile && it.lastModified() < before) it.delete() } }
    }

    private fun hash(text: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(text.toByteArray(Charsets.UTF_8))
        return digest.take(HASH_BYTES).joinToString("") { "%02x".format(it) }
    }

    private companion object {
        const val THREAD_NAME = "Duskcord JS"
        const val NANOS_PER_MS = 1_000_000.0

        /** How long after its start the engine counts as starting. Plugins start in this time. */
        const val START_WATCH_MS = 15_000L

        /** A script's error with its stack. More than this is no help in the log file. */
        const val MAX_TROUBLE = 4000

        /** About 12 MB of picture. */
        const val MAX_PICTURE_CHARS = 16 * 1024 * 1024
        const val PICTURE_DAYS = 30L
        const val HASH_BYTES = 16
    }
}
