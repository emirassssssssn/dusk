package app.duskcord.xposed.phoenix.js

import com.dokar.quickjs.QuickJs
import com.dokar.quickjs.QuickJsException
import com.dokar.quickjs.QuickJsInterruptedException
import com.dokar.quickjs.binding.function
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking

/** What the JS engine asks of the app. Every call comes on the engine's thread. */
internal interface EngineHost {
    /** A line that a script wrote to its console: 0 is a trace, 1 an information, 2 a warning and 3 an error. */
    fun log(level: Int, text: String)

    /** The engine couldn't run a script to its end. [text] says what happened, with the error of the script. */
    fun trouble(text: String)

    /** JS has a timer that is due in [delayMs]. The app has to call [JsEngine.pump] then. */
    fun wake(delayMs: Long)

    /** A call of a bridge method that JS waits for. Takes and returns JSON. */
    fun bridge(payload: String): String

    /** A call of a bridge method whose answer comes later, as the message `["bridge", id, answer]`. */
    fun bridgeAsync(id: Int, payload: String)

    /** Views that JS drew or changed, as JSON. See `bundle/phoenix/render/nodes.ts`. */
    fun ui(batch: String)
}

/**
 * The JavaScript engine that runs Duskcord's bundle and plugins in Discord's Phoenix client, which has none of its
 * own. See `docs/phoenix.md`.
 *
 * The engine is QuickJS. It runs on one thread: every method here but [post] has to be called on the thread that
 * made the engine. JS reaches the app through one function, `__phoenixHost`, and the app reaches JS through the three
 * functions that `bundle/phoenix/index.ts` puts on the global object.
 *
 * A script that fails doesn't stop the engine. Its error goes to the log, and the next call runs as usual. A script
 * that doesn't end is stopped after a while, and then the engine is [broken], as nobody knows what it left behind.
 */
internal class JsEngine(
    private val host: EngineHost,
    private val clock: () -> Double,
    /** How long a whole script may run, and how long a turn. A script that takes longer is stopped. */
    private val loadTimeoutMs: Long = LOAD_TIMEOUT_MS,
    private val turnTimeoutMs: Long = TURN_TIMEOUT_MS,
) : AutoCloseable {
    private val js = QuickJs.create(Dispatchers.Unconfined)

    /** What the app wants to tell JS, each a JSON list. JS takes them all at its next [pump]. */
    private val messages = ArrayDeque<String>()

    /** Why the engine takes no more work, if so: a script had to be stopped, or the engine itself failed. */
    @Volatile
    var brokenBy: String? = null
        private set

    val broken get() = brokenBy != null

    private var closed = false

    /** What the script that runs now told with its last step, see [run]. Null until it gets there. */
    private var told: Boolean? = null

    init {
        js.maxStackSize = STACK_BYTES
        js.memoryLimit = MEMORY_BYTES
        js.function(HOST_FUNCTION) { args -> call(args) }
    }

    /** Runs a whole script, such as the layer or the bundle. Returns whether it ran to its end. */
    fun load(name: String, source: String): Boolean = run(name, "$source\n;$TELL_DONE", name, loadTimeoutMs) != null

    /** Starts the bundle. The start goes on in later turns, so the app has to keep calling [pump]. */
    fun boot(): Boolean = run("the start", "$BOOT_FUNCTION();$TELL_DONE", "boot.js", loadTimeoutMs) != null

    /** Lets JS take its messages and run the timers that are due. */
    fun pump() {
        run("a turn", "$PUMP_FUNCTION();$TELL_DONE", "pump.js", turnTimeoutMs)
    }

    /**
     * The user went back from the page of [surface]. Returns whether something on the page took that, such as an
     * open sheet, so the page has to stay.
     */
    fun back(surface: Int): Boolean {
        val code = "$HOST_FUNCTION(\"$DONE\", $BACK_FUNCTION($surface) === true);"
        return run("going back", code, "back.js", turnTimeoutMs) == true
    }

    /** Queues a message for JS, from any thread. The caller has to make sure that [pump] runs soon. */
    fun post(message: String) {
        synchronized(messages) { messages.addLast(message) }
    }

    /** How much memory JS uses, for the log. */
    fun memoryBytes(): Long = if (closed) 0 else js.memoryUsage.memoryUsedSize

    override fun close() {
        if (closed) return
        closed = true
        runCatching { js.close() }
    }

    /**
     * Runs [code], whose last step tells the app that it got there, with a value. Returns that value, or null if the
     * script didn't get to its end.
     *
     * The engine throws the same error for a script that threw and for a promise that failed later without a script
     * taking its error. The last step tells the two apart. React Native says nothing about such a promise in an app
     * that is built for release. Here it is a warning, as the work of the script is done by then.
     */
    private fun run(what: String, code: String, file: String, timeoutMs: Long): Boolean? {
        if (closed || broken) return null
        told = null
        js.evaluationTimeoutMillis = timeoutMs
        try {
            runBlocking { js.evaluate<Any?>(code, file) }
        } catch (e: QuickJsInterruptedException) {
            brokenBy = "a script didn't end"
            host.trouble("A script ran for more than ${timeoutMs / 1000} seconds in $what, so it was stopped")
            return null
        } catch (e: QuickJsException) {
            if (told == null) {
                host.trouble("A script failed in $what: ${e.message}")
                return null
            }
            host.log(LEVEL_WARN, "A promise failed in $what and no script took its error: ${e.message}")
        } catch (e: Throwable) {
            // Nobody knows what the engine left behind
            brokenBy = "the engine failed"
            host.trouble("The engine failed in $what: $e")
            return null
        }
        return told
    }

    /** A call of `__phoenixHost(method, a, b)`. What it returns goes back to JS. */
    private fun call(args: Array<Any?>): Any? = when (args.getOrNull(0)) {
        "log" -> {
            host.log((args.getOrNull(1) as? Number)?.toInt() ?: LEVEL_INFO, args.getOrNull(2)?.toString().orEmpty())
            null
        }

        "now" -> clock()
        "wake" -> {
            host.wake(((args.getOrNull(1) as? Number)?.toDouble() ?: 0.0).coerceIn(0.0, MAX_WAKE_MS).toLong())
            null
        }

        "bridge" -> host.bridge(args.getOrNull(1) as? String ?: "")
        "bridgeAsync" -> {
            host.bridgeAsync((args.getOrNull(1) as? Number)?.toInt() ?: 0, args.getOrNull(2) as? String ?: "")
            null
        }

        "messages" -> takeMessages()
        DONE -> {
            told = args.getOrNull(1) == true
            null
        }

        "ui" -> {
            (args.getOrNull(1) as? String)?.let(host::ui)
            null
        }

        else -> throw IllegalArgumentException("The app has no ${args.getOrNull(0)} for JS")
    }

    /** All waiting messages as one JSON list, or null if there is none. */
    private fun takeMessages(): String? {
        val taken = synchronized(messages) {
            if (messages.isEmpty()) return null
            messages.toList().also { messages.clear() }
        }
        return taken.joinToString(",", "[", "]")
    }

    companion object {
        const val HOST_FUNCTION = "__phoenixHost"
        const val BOOT_FUNCTION = "__phoenixBoot"
        const val PUMP_FUNCTION = "__phoenixPump"
        const val BACK_FUNCTION = "__phoenixBack"

        /** What the last step of a script calls the app with, see [run]. */
        private const val DONE = "done"
        private const val TELL_DONE = "$HOST_FUNCTION(\"$DONE\", true);"

        const val LEVEL_INFO = 1
        const val LEVEL_WARN = 2
        const val LEVEL_ERROR = 3

        /**
         * React walks through its views by calling itself, once per level. The engine counts its own stack, so the
         * thread that runs it needs more than this, see [THREAD_STACK_BYTES].
         */
        const val STACK_BYTES = 4L * 1024 * 1024
        const val THREAD_STACK_BYTES = 8L * 1024 * 1024

        /** Far more than the bundle and plugins need. A script that takes more has gone wrong. */
        const val MEMORY_BYTES = 384L * 1024 * 1024

        /** The bundle and its plugins start in a few seconds on a slow phone. */
        const val LOAD_TIMEOUT_MS = 90_000L
        const val TURN_TIMEOUT_MS = 20_000L

        /** A timer further away than a day is asked for again later. */
        private const val MAX_WAKE_MS = 86_400_000.0
    }
}
