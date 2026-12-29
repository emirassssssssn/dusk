package app.duskcord.xposed.phoenix.js

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** The session with two small scripts in place of the layer and the bundle. */
class EngineSessionTest {
    /** The app around the session. Work for the engine's thread waits until [run]. */
    private class App : BridgeCalls, EngineRunner, EngineOwner, ViewSink {
        val posted = ArrayDeque<() -> Unit>()
        val wakes = ArrayList<Long>()
        var wakeWork: (() -> Unit)? = null

        val console = ArrayList<Pair<Int, String>>()
        val troubles = ArrayList<String>()
        val stops = ArrayList<String>()
        val themes = ArrayList<Boolean>()

        val batches = ArrayList<JsBatch>()
        var settled = 0
        var failed = 0

        /** Calls of bridge methods, each with its arguments. */
        val calls = ArrayList<Pair<String, List<Any?>>>()

        /** Calls that JS doesn't wait for, each with the way to answer it. */
        val waiting = ArrayList<(Map<String, Any?>) -> Unit>()

        fun run() {
            while (true) (posted.removeFirstOrNull() ?: return).invoke()
        }

        /** The arguments of every call of [method]. */
        fun argsOf(method: String) = calls.filter { it.first == method }.map { it.second }

        override fun post(work: () -> Unit) {
            posted += work
        }

        override fun wake(delayMs: Long, work: () -> Unit) {
            wakes += delayMs
            wakeWork = work
        }

        override fun sync(name: String, args: List<Any?>): Map<String, Any?> {
            calls += name to args
            return when (name) {
                "add" -> mapOf("result" to (args[0] as Double) + (args[1] as Double))
                "fail" -> throw IllegalStateException("the method failed")
                "refuse" -> mapOf("error" to "not allowed")
                else -> mapOf("result" to null)
            }
        }

        override fun async(name: String, args: List<Any?>, complete: (Map<String, Any?>) -> Unit) {
            calls += name to args
            waiting += complete
        }

        override fun console(level: Int, text: String) {
            console += level to text
        }

        override fun trouble(text: String) {
            troubles += text
        }

        override fun stopped(reason: String) {
            stops += reason
        }

        override fun theme(light: Boolean) {
            themes += light
        }

        override fun image(dataUri: String): String? = "file:///picture"

        override fun batch(batch: JsBatch) {
            batches += batch
        }

        override fun settled() {
            settled++
        }

        override fun failed() {
            failed++
        }
    }

    private val app = App()

    private fun session(turnMs: Long = 20_000) =
        EngineSession(app, app, app, app, { 0.0 }) { host, clock -> JsEngine(host, clock, 20_000, turnMs) }

    private fun started(bundle: String = "", turnMs: Long = 20_000): EngineSession {
        val session = session(turnMs)
        assertTrue(session.start(LAYER, bundle), "The scripts failed: ${app.troubles}")
        app.run()
        return session
    }

    @Test
    fun `loads the layer, then the bundle, and starts them`() = FakeApp.onEngineThread {
        val session = started("tell('loaded', typeof __phoenixPump)")

        assertFalse(session.failed)
        assertEquals(listOf(listOf<Any?>("function")), app.argsOf("loaded"))
        assertEquals(listOf(JsEngine.LEVEL_INFO to "booted"), app.console)
        assertTrue(session.memoryBytes() > 0)
        assertEquals(emptyList(), app.troubles)
    }

    @Test
    fun `a bundle that fails stops the engine for good`() = FakeApp.onEngineThread {
        val session = session()

        assertFalse(session.start(LAYER, "throw new Error('a broken bundle')"))
        app.run()

        assertTrue(session.failed)
        assertEquals(listOf("its scripts didn't start"), app.stops)
        assertEquals(1, app.failed)
        assertTrue(app.troubles.any { "a broken bundle" in it }, app.troubles.toString())
        assertEquals(0, session.memoryBytes())
        // And it doesn't start again
        assertFalse(session.start(LAYER, ""))
    }

    @Test
    fun `a call of a bridge method gets its result or its error`() = FakeApp.onEngineThread {
        started(
            """
            tell('got', __phoenixHost('bridge', JSON.stringify({ duskcord: { method: 'add', args: [1, 2.5] } })))
            tell('got', __phoenixHost('bridge', JSON.stringify({ duskcord: { method: 'refuse', args: [] } })))
            tell('got', __phoenixHost('bridge', JSON.stringify({ duskcord: { method: 'fail', args: [] } })))
            tell('got', __phoenixHost('bridge', JSON.stringify({ other: 1 })))
            tell('got', __phoenixHost('bridge', 'no JSON'))
            tell('got', __phoenixHost('bridge', JSON.stringify({ duskcord: { method: 'add' } })))
            """.trimIndent(),
        )

        val got = app.argsOf("got").map { it.single() }
        assertEquals("""{"result":3.5}""", got[0])
        assertEquals("""{"error":"not allowed"}""", got[1])
        assertEquals("""{"error":"the method failed"}""", got[2])
        assertEquals("""{"error":"Invalid native bridge call data"}""", got[3])
        assertTrue((got[4] as String).startsWith("""{"error":"""), got[4].toString())
        assertEquals("""{"error":"Invalid native bridge args (expected List)"}""", got[5])
        assertEquals(listOf<Any?>(1.0, 2.5), app.argsOf("add").single())
    }

    @Test
    fun `the answer of a call that JS doesn't wait for comes as a message`() = FakeApp.onEngineThread {
        started("__phoenixHost('bridgeAsync', 41, JSON.stringify({ duskcord: { method: 'slow', args: ['a'] } }))")
        assertEquals(listOf<Any?>("a"), app.argsOf("slow").single())
        assertEquals(emptyList(), app.argsOf("message"))

        app.waiting.single().invoke(mapOf("result" to listOf(1, "two")))
        app.run()

        assertEquals(listOf<Any?>(listOf("bridge", 41.0, """{"result":[1,"two"]}""")), app.argsOf("message").single())
    }

    @Test
    fun `a call that JS doesn't wait for and that can't be read gets an error`() = FakeApp.onEngineThread {
        started("__phoenixHost('bridgeAsync', 7, 'no JSON')")
        app.run()

        val message = app.argsOf("message").single().single() as List<*>
        assertEquals(listOf<Any?>("bridge", 7.0), message.take(2))
        assertTrue((message[2] as String).startsWith("""{"error":"""))
    }

    @Test
    fun `what Phoenix tells reaches JS in order, in one turn`() = FakeApp.onEngineThread {
        val session = started()
        val turns = app.argsOf("turn").size

        session.event(12, "press", null)
        session.event(13, "change", """{"text":"a"}""")
        session.theme(true)
        session.gone(listOf(3, 4))
        session.appState(false)
        session.appState(true)
        session.call("DuskcordBridge", "run", listOf(1, "x", null, mapOf("deep" to listOf(true))))
        app.run()

        assertEquals(
            listOf<Any?>(
                listOf("event", 12.0, "press", null),
                listOf("event", 13.0, "change", """{"text":"a"}"""),
                listOf("theme", true),
                listOf("gone", 3.0),
                listOf("gone", 4.0),
                listOf("appState", "background"),
                listOf("appState", "active"),
                listOf("call", "DuskcordBridge", "run", listOf(1.0, "x", null, mapOf("deep" to listOf(true)))),
            ),
            app.argsOf("message").map { it.single() },
        )
        assertEquals(turns + 1, app.argsOf("turn").size)
        // The theme is kept for the next start too
        assertEquals(listOf(true), app.themes)
    }

    @Test
    fun `a timer of JS wakes the engine for a turn`() = FakeApp.onEngineThread {
        started("__phoenixHost('wake', 50)")
        assertEquals(listOf(50L), app.wakes)
        val turns = app.argsOf("turn").size

        app.wakeWork!!.invoke()

        assertEquals(turns + 1, app.argsOf("turn").size)
    }

    @Test
    fun `going back asks the pages from the top, up to one that keeps the press`() = FakeApp.onEngineThread {
        val session = started("keeps.push(2)")

        session.back(listOf(3, 2, 1))
        app.run()

        assertEquals(listOf(listOf<Any?>(3.0), listOf<Any?>(2.0)), app.argsOf("back"))
        assertEquals(1, app.settled)

        session.back(listOf(3, 1))
        session.back(emptyList())
        app.run()

        assertEquals(4, app.argsOf("back").size)
        assertEquals(1, app.settled)
    }

    @Test
    fun `views that JS draws go to Phoenix`() = FakeApp.onEngineThread {
        val session = started("""__phoenixHost('ui', '{"s":1,"k":"entry","o":[["c",1,"view",{}],["r",[1]]]}')""")

        val batch = app.batches.single()
        assertEquals(1, batch.surface)
        assertFalse(batch.page)
        assertEquals(2, batch.ops.size)
        assertFalse(session.failed)
    }

    @Test
    fun `views that Duskcord can't read stop the engine`() = FakeApp.onEngineThread {
        val session = started("""__phoenixHost('ui', '{"s":0,"k":"entry","o":[]}'); tell('after')""")

        assertTrue(session.failed)
        assertEquals(emptyList(), app.batches)
        assertEquals(1, app.failed)
        assertTrue(app.stops.single().startsWith("it sent views that Duskcord can't read"), app.stops.toString())
        // The script that drew them still ran to its end
        assertEquals(1, app.argsOf("after").size)
    }

    @Test
    fun `stops when the app can't show its views, once`() = FakeApp.onEngineThread {
        val session = started()

        session.broke("Phoenix couldn't show what it drew")
        session.broke("again")
        app.run()

        assertTrue(session.failed)
        assertEquals(listOf("Phoenix couldn't show what it drew"), app.stops)
        assertEquals(1, app.failed)
        assertEquals(0, session.memoryBytes())

        // Nothing reaches JS anymore
        session.event(1, "press", null)
        session.back(listOf(1))
        session.theme(false)
        assertTrue(app.posted.isEmpty())
    }

    @Test
    fun `a turn that doesn't end stops the engine`() = FakeApp.onEngineThread {
        val session = started("hang = true", turnMs = 300)

        session.event(1, "press", null)
        app.run()

        assertTrue(session.failed)
        assertEquals(listOf("a script didn't end"), app.stops)
        assertEquals(1, app.failed)
    }

    @Test
    fun `going back that doesn't end stops the engine`() = FakeApp.onEngineThread {
        val session = started("hangBack = true", turnMs = 300)

        session.back(listOf(1))
        app.run()

        assertTrue(session.failed)
        assertEquals(listOf("a script didn't end"), app.stops)
        assertEquals(0, app.settled)
    }

    @Test
    fun `a call can't reach an engine that doesn't run`(): Unit = FakeApp.onEngineThread {
        val before = session()
        assertFailsWith<IllegalStateException> { before.call("DuskcordBridge", "run", emptyList()) }

        val session = started()
        session.call("DuskcordBridge", "run", emptyList())

        session.broke("it stopped")
        assertFailsWith<IllegalStateException> { session.call("DuskcordBridge", "run", emptyList()) }
    }

    @Test
    fun `a failed promise of the bundle doesn't stop the start`() = FakeApp.onEngineThread {
        val session = started("Promise.reject(new Error('nobody took this'))")

        assertFalse(session.failed)
        assertEquals(emptyList(), app.troubles)
        assertTrue(app.console.any { (level, text) -> level == JsEngine.LEVEL_WARN && "nobody took this" in text })
    }

    private companion object {
        /**
         * Stands in for the layer: the three functions that the app calls. `tell(name, ...)` calls the bridge method
         * [name], so the test sees what JS got.
         */
        val LAYER = """
            globalThis.keeps = []
            globalThis.hang = false
            globalThis.hangBack = false
            globalThis.tell = function (method) {
                var args = Array.prototype.slice.call(arguments, 1)
                return __phoenixHost('bridge', JSON.stringify({ duskcord: { method: method, args: args } }))
            }
            globalThis.__phoenixBoot = function () { __phoenixHost('log', 1, 'booted') }
            globalThis.__phoenixPump = function () {
                tell('turn')
                var waiting = __phoenixHost('messages')
                if (waiting) JSON.parse(waiting).forEach(function (message) { tell('message', message) })
                while (hang) {}
            }
            globalThis.__phoenixBack = function (surface) {
                tell('back', surface)
                while (hangBack) {}
                return keeps.indexOf(surface) >= 0
            }
        """.trimIndent()
    }
}
