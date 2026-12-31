package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.tweaks.bridge.PlainJS
import java.util.concurrent.atomic.AtomicBoolean

/** Runs work on the one thread of the JS engine. */
internal interface EngineRunner {
    /** Runs [work] on the engine's thread, after the work that was posted before. */
    fun post(work: () -> Unit)

    /** Runs [work] on the engine's thread in [delayMs]. A new call replaces the one before. */
    fun wake(delayMs: Long, work: () -> Unit)
}

/** Duskcord's bridge methods, the same ones that the bundle calls in the other client. */
internal interface BridgeCalls {
    /** A call that JS waits for. Returns `{result}` or `{error}`. */
    fun sync(name: String, args: List<Any?>): Map<String, Any?>

    /** A call that JS doesn't wait for. [complete] gets `{result}` or `{error}`, on any thread. */
    fun async(name: String, args: List<Any?>, complete: (Map<String, Any?>) -> Unit)
}

/** Where the views of JS go: Duskcord's screen in Phoenix. */
internal interface ViewSink {
    /** Views that JS drew or changed. Comes on the engine's thread. */
    fun batch(batch: JsBatch)

    /** JS kept a page that the user went back from, so Phoenix has to show it again. */
    fun settled()

    /** JS can't draw anymore. Its views have to leave Phoenix. */
    fun failed()
}

/** What the engine tells the app around it. */
internal interface EngineOwner {
    /** A line that a script wrote to its console: 0 is a trace, 1 an information, 2 a warning and 3 an error. */
    fun console(level: Int, text: String)

    /** Something went wrong with the engine or with a script. For the log file. */
    fun trouble(text: String)

    /** The engine stopped for good, for [reason]. Called once. */
    fun stopped(reason: String)

    /** Phoenix shows its light or its dark theme. */
    fun theme(light: Boolean)

    /** Phoenix shows this one of Discord's themes. */
    fun base(name: String) = Unit

    /** The address of a file with the picture that [dataUri] carries, or null. */
    fun image(dataUri: String): String?
}

/**
 * Runs Duskcord's bundle in the JS engine and connects it to Phoenix. See `docs/phoenix.md`.
 *
 * Three threads meet here. The engine has one thread of its own, which [runner] stands for: scripts only run there.
 * Phoenix's core thread and its main thread call the [JsLink] methods, which only leave a message for JS and return.
 * Bridge methods answer on any thread.
 *
 * When something goes wrong that the engine can't recover from, it stops for good: [failed] turns true, the views
 * of JS leave Phoenix, and Duskcord's pages that are written in Kotlin show in their place.
 */
internal class EngineSession(
    private val runner: EngineRunner,
    private val calls: BridgeCalls,
    private val sink: ViewSink,
    private val owner: EngineOwner,
    private val clock: () -> Double,
    private val makeEngine: (EngineHost, () -> Double) -> JsEngine = { host, time -> JsEngine(host, time) },
) : EngineHost, JsLink, PlainJS {
    @Volatile
    private var engine: JsEngine? = null

    @Volatile
    override var failed = false
        private set

    /** Whether a turn of the engine is already asked for, so many messages share one. */
    private val turnAsked = AtomicBoolean(false)

    /**
     * Loads the layer that stands in for Discord, then Duskcord's bundle, and starts them. Runs on the engine's
     * thread. Returns whether they started. The start goes on in later turns.
     */
    fun start(layer: String, bundle: String): Boolean {
        if (failed) return false
        val engine = try {
            makeEngine(this, clock)
        } catch (e: Throwable) {
            fail("the engine couldn't be made: $e")
            return false
        }
        this.engine = engine

        val started = engine.load(LAYER_NAME, layer) && engine.load(BUNDLE_NAME, bundle) && engine.boot()
        if (!started) {
            fail("its scripts didn't start")
            return false
        }
        // What came while the scripts loaded
        askTurn()
        return true
    }

    /** How much memory JS uses, for the log. Runs on the engine's thread. */
    fun memoryBytes(): Long = engine?.memoryBytes() ?: 0

    /** Tells JS whether the app is on screen, as React Native does in the other client. */
    fun appState(active: Boolean) {
        send("appState", if (active) "active" else "background")
    }

    // region What the engine asks

    override fun log(level: Int, text: String) = owner.console(level, text)

    override fun trouble(text: String) = owner.trouble(text)

    override fun wake(delayMs: Long) = runner.wake(delayMs, ::turn)

    override fun bridge(payload: String): String = answer(
        try {
            val call = Call.parse(payload)
            calls.sync(call.name, call.args)
        } catch (e: Throwable) {
            error(e)
        },
    )

    override fun bridgeAsync(id: Int, payload: String) {
        try {
            val call = Call.parse(payload)
            calls.async(call.name, call.args) { result -> send("bridge", id, answer(result)) }
        } catch (e: Throwable) {
            send("bridge", id, answer(error(e)))
        }
    }

    override fun ui(batch: String) {
        if (failed) return
        val parsed = try {
            JsBatch.parse(batch)
        } catch (e: JsonException) {
            fail("it sent views that Duskcord can't read: ${e.message}")
            return
        }
        sink.batch(parsed)
    }

    // endregion

    // region What Phoenix tells

    override fun event(view: Int, name: String, payload: String?) {
        send("event", view, name, payload)
    }

    override fun back(surfaces: List<Int>) {
        if (failed || surfaces.isEmpty()) return
        runner.post {
            val engine = engine ?: return@post
            if (failed) return@post
            // The first page that keeps the press for itself stays, with the pages below it
            val kept = surfaces.any { surface -> engine.back(surface) }
            val broken = engine.brokenBy
            if (broken != null) fail(broken) else if (kept) sink.settled()
        }
    }

    override fun gone(surfaces: List<Int>) {
        for (surface in surfaces) send("gone", surface)
    }

    override fun theme(light: Boolean) {
        // Kept for the next start too, which comes before Phoenix shows its colors
        owner.theme(light)
        send("theme", light)
    }

    override fun base(name: String) {
        owner.base(name)
        send("base", name)
    }

    override fun broke(reason: String) = fail(reason)

    override fun image(dataUri: String): String? = owner.image(dataUri)

    // endregion

    /**
     * A call from Duskcord's Kotlin side into the bundle, see [PlainJS]. Throws if JS can't get it, as the caller may
     * wait for an answer.
     */
    override fun call(module: String, method: String, args: List<Any?>) {
        check(send("call", module, method, args)) { "Duskcord's JS engine doesn't run" }
    }

    /**
     * Leaves a message for JS and asks for a turn. From any thread. Returns whether JS gets it: not before the start,
     * and not after a failure.
     */
    private fun send(vararg message: Any?): Boolean {
        if (failed) return false
        val engine = engine ?: return false
        val text = try {
            PlainJson.write(message.asList())
        } catch (e: JsonException) {
            owner.trouble("A message for JS couldn't be written: ${e.message}")
            return false
        }
        engine.post(text)
        askTurn()
        return true
    }

    private fun askTurn() {
        if (turnAsked.compareAndSet(false, true)) runner.post(::turn)
    }

    /** Lets JS take its messages and run its timers. Runs on the engine's thread. */
    private fun turn() {
        turnAsked.set(false)
        val engine = engine ?: return
        if (failed) return
        engine.pump()
        engine.brokenBy?.let(::fail)
    }

    /** Stops for good. From any thread, also from inside a script, so the engine closes in a later turn. */
    private fun fail(reason: String) {
        synchronized(this) {
            if (failed) return
            failed = true
        }
        owner.trouble("Duskcord's JS engine stops, as $reason")
        runner.post {
            engine?.close()
            engine = null
        }
        sink.failed()
        owner.stopped(reason)
    }

    private fun error(e: Throwable): Map<String, Any?> = mapOf("error" to (e.message ?: e.javaClass.simpleName))

    /** The answer of a bridge method as JSON. A result that JSON can't hold becomes an error. */
    private fun answer(result: Map<String, Any?>): String = try {
        PlainJson.write(result)
    } catch (e: JsonException) {
        PlainJson.write(error(e))
    }

    /** A call of a bridge method, as the bundle writes it: `{duskcord: {method, args}}`. */
    private class Call(val name: String, val args: List<Any?>) {
        companion object {
            fun parse(payload: String): Call {
                val data = (PlainJson.parse(payload) as? Map<*, *>)?.get(DATA_KEY) as? Map<*, *>
                    ?: throw JsonException("Invalid native bridge call data")
                val name = data[METHOD_KEY] as? String ?: throw JsonException("Invalid native bridge call data")
                val args = data[ARGS_KEY] as? List<*> ?: throw JsonException("Invalid native bridge args (expected List)")
                return Call(name, args)
            }
        }
    }

    companion object {
        const val LAYER_NAME = "phoenix.js"
        const val BUNDLE_NAME = "duskcord.js"

        private const val DATA_KEY = "duskcord"
        private const val METHOD_KEY = "method"
        private const val ARGS_KEY = "args"
    }
}
