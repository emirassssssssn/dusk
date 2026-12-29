package app.duskcord.xposed.phoenix.js

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class JsEngineTest {
    private class Host : EngineHost {
        val logs = ArrayList<Pair<Int, String>>()
        val troubles = ArrayList<String>()
        val wakes = ArrayList<Long>()
        val batches = ArrayList<String>()
        val later = ArrayList<Pair<Int, String>>()

        /** What JS called the bridge with, and what it gets back. */
        val asked = ArrayList<String>()
        var answer: (String) -> String = { "" }

        override fun log(level: Int, text: String) {
            logs += level to text
        }

        override fun trouble(text: String) {
            troubles += text
        }

        override fun wake(delayMs: Long) {
            wakes += delayMs
        }

        override fun bridge(payload: String): String {
            asked += payload
            return answer(payload)
        }

        override fun bridgeAsync(id: Int, payload: String) {
            later += id to payload
        }

        override fun ui(batch: String) {
            batches += batch
        }
    }

    private val host = Host()

    /** Runs [block] with an engine, on a thread with the stack that it needs. */
    private fun withEngine(loadMs: Long = 20_000, turnMs: Long = 20_000, block: (JsEngine) -> Unit) = FakeApp.onEngineThread {
        JsEngine(host, { 1234.5 }, loadMs, turnMs).use(block)
    }

    @Test
    fun `a script that runs to its end loads`() = withEngine { engine ->
        assertTrue(engine.load("a.js", "globalThis.x = 1"))
        // Also one that ends in a comment
        assertTrue(engine.load("b.js", "globalThis.y = 2 // the end"))
        assertEquals(emptyList(), host.troubles)
        assertEquals(emptyList(), host.logs)
        assertFalse(engine.broken)
    }

    @Test
    fun `a script that throws doesn't load, and the engine goes on`() = withEngine { engine ->
        assertFalse(engine.load("bad.js", "globalThis.before = 1; throw new Error('no way')"))

        val trouble = host.troubles.single()
        assertTrue(trouble.startsWith("A script failed in bad.js: "), trouble)
        assertTrue("no way" in trouble, trouble)
        assertFalse(engine.broken)
        assertTrue(engine.load("ok.js", "if (globalThis.before !== 1) throw new Error('lost')"))
    }

    @Test
    fun `a script that is no JavaScript doesn't load`() = withEngine { engine ->
        assertFalse(engine.load("bad.js", "function ("))
        assertTrue(host.troubles.single().startsWith("A script failed in bad.js: "))
    }

    @Test
    fun `a promise that fails without a script taking its error is a warning`() = withEngine { engine ->
        assertTrue(engine.load("p.js", "Promise.reject(new Error('nobody took this')); globalThis.after = 1"))

        assertEquals(emptyList(), host.troubles)
        val (level, text) = host.logs.single()
        assertEquals(JsEngine.LEVEL_WARN, level)
        assertTrue(text.startsWith("A promise failed in p.js and no script took its error: "), text)
        assertTrue("nobody took this" in text, text)
        assertTrue(engine.load("ok.js", "if (globalThis.after !== 1) throw new Error('lost')"))
    }

    @Test
    fun `a promise whose error a script takes says nothing`() = withEngine { engine ->
        assertTrue(engine.load("p.js", "Promise.reject(new Error('taken')).catch(function () {})"))
        assertEquals(emptyList(), host.troubles)
        assertEquals(emptyList(), host.logs)
    }

    @Test
    fun `the start runs the function of the layer`() = withEngine { engine ->
        assertTrue(engine.load("layer.js", "globalThis.__phoenixBoot = function () { __phoenixHost('log', 1, 'started') }"))
        assertTrue(engine.boot())
        assertEquals(listOf(JsEngine.LEVEL_INFO to "started"), host.logs)
    }

    @Test
    fun `a start that throws fails`() = withEngine { engine ->
        assertTrue(engine.load("layer.js", "globalThis.__phoenixBoot = function () { throw new Error('no start') }"))
        assertFalse(engine.boot())
        assertTrue(host.troubles.single().startsWith("A script failed in the start: "))

        // Without the function too
        host.troubles.clear()
        assertTrue(engine.load("layer.js", "delete globalThis.__phoenixBoot"))
        assertFalse(engine.boot())
        assertEquals(1, host.troubles.size)
    }

    @Test
    fun `a turn runs the pump, and tells a failed script from a failed promise`() = withEngine { engine ->
        assertTrue(
            engine.load(
                "layer.js",
                """
                globalThis.turns = 0
                globalThis.__phoenixPump = function () {
                    turns++
                    if (turns === 2) Promise.reject(new Error('a promise'))
                    if (turns === 3) throw new Error('a script')
                    __phoenixHost('log', 1, 'turn ' + turns)
                }
                """.trimIndent(),
            ),
        )

        engine.pump()
        assertEquals(listOf(JsEngine.LEVEL_INFO to "turn 1"), host.logs)

        engine.pump()
        assertEquals(emptyList(), host.troubles)
        assertEquals(JsEngine.LEVEL_INFO to "turn 2", host.logs[1])
        assertEquals(JsEngine.LEVEL_WARN, host.logs[2].first)
        assertTrue(host.logs[2].second.startsWith("A promise failed in a turn and no script took its error: "))

        engine.pump()
        assertTrue(host.troubles.single().startsWith("A script failed in a turn: "))
        assertEquals(3, host.logs.size)

        engine.pump()
        assertEquals(JsEngine.LEVEL_INFO to "turn 4", host.logs.last())
        assertFalse(engine.broken)
    }

    @Test
    fun `going back returns what the page says`() = withEngine { engine ->
        assertTrue(
            engine.load(
                "layer.js",
                """
                globalThis.__phoenixBack = function (surface) {
                    if (surface === 9) Promise.reject(new Error('lost on the way'))
                    if (surface === 5) throw new Error('no page')
                    return surface === 7 || surface === 9 ? true : surface === 8 ? 'yes' : false
                }
                """.trimIndent(),
            ),
        )

        assertTrue(engine.back(7))
        assertFalse(engine.back(6))
        // Only a real yes keeps the page
        assertFalse(engine.back(8))
        assertEquals(emptyList(), host.logs)

        // The answer counts, whatever became of a promise
        assertTrue(engine.back(9))
        assertEquals(JsEngine.LEVEL_WARN, host.logs.single().first)

        assertFalse(engine.back(5))
        assertTrue(host.troubles.single().startsWith("A script failed in going back: "))
    }

    @Test
    fun `JS takes all waiting messages at once, in order`() = withEngine { engine ->
        engine.post("""["event",1,"press",null]""")
        engine.post("""["theme",true]""")

        assertTrue(engine.load("a.js", "__phoenixHost('bridge', String(__phoenixHost('messages')))"))
        assertTrue(engine.load("b.js", "__phoenixHost('bridge', String(__phoenixHost('messages')))"))

        assertEquals(listOf("""[["event",1,"press",null],["theme",true]]""", "null"), host.asked)
    }

    @Test
    fun `the functions of the app answer JS`() = withEngine { engine ->
        host.answer = { payload -> "answer to $payload" }
        assertTrue(
            engine.load(
                "a.js",
                """
                __phoenixHost('log', 3, 'an error line')
                __phoenixHost('log', 0, 12)
                __phoenixHost('wake', 250.7)
                __phoenixHost('wake', -5)
                __phoenixHost('wake', 1e12)
                __phoenixHost('bridgeAsync', 41, 'for later')
                __phoenixHost('ui', '{"s":1}')
                var got = __phoenixHost('bridge', 'a question')
                __phoenixHost('bridge', got + ', at ' + __phoenixHost('now'))
                """.trimIndent(),
            ),
        )

        assertEquals(listOf(3 to "an error line", 0 to "12"), host.logs)
        // A timer is never further away than a day
        assertEquals(listOf(250L, 0L, 86_400_000L), host.wakes)
        assertEquals(listOf(41 to "for later"), host.later)
        assertEquals(listOf("""{"s":1}"""), host.batches)
        assertEquals(listOf("a question", "answer to a question, at 1234.5"), host.asked)
    }

    @Test
    fun `a function that the app lacks throws inside JS`() = withEngine { engine ->
        val script = "try { __phoenixHost('nothing') } catch (error) { __phoenixHost('bridge', 'caught') }"
        assertTrue(engine.load("a.js", script))
        assertEquals(listOf("caught"), host.asked)
        assertFalse(engine.broken)
    }

    @Test
    fun `texts pass unchanged in both directions`() = withEngine { engine ->
        // A letter of Turkish, a smiley of two units, a zero, half a smiley, and the line breaks that JS knows
        val text = "Ağ 😀 \u0000 \uD83D end    \"quoted\" \\ \n"
        host.answer = { text }

        assertTrue(engine.load("a.js", "var got = __phoenixHost('bridge', 'ask'); __phoenixHost('bridge', got)"))
        assertEquals(text, host.asked[1])

        // Also in the text of a script
        assertTrue(engine.load("b.js", "__phoenixHost('bridge', 'Ağ 😀')"))
        assertEquals("Ağ 😀", host.asked[2])
    }

    @Test
    fun `a script that doesn't end is stopped, and the engine takes no more work`() = withEngine(loadMs = 300) { engine ->
        assertFalse(engine.load("loop.js", "for (;;) {}"))

        assertTrue(engine.broken)
        assertEquals("a script didn't end", engine.brokenBy)
        assertTrue("so it was stopped" in host.troubles.single())

        assertFalse(engine.load("ok.js", "1"))
        assertFalse(engine.boot())
        assertFalse(engine.back(1))
        engine.pump()
        assertEquals(1, host.troubles.size)
    }

    @Test
    fun `a turn that doesn't end is stopped too`() = withEngine(turnMs = 300) { engine ->
        assertTrue(engine.load("layer.js", "globalThis.__phoenixPump = function () { for (;;) {} }"))
        engine.pump()
        assertTrue(engine.broken)
        assertEquals("a script didn't end", engine.brokenBy)
    }

    @Test
    fun `a script that calls itself without end fails, and the engine goes on`() = withEngine { engine ->
        val script = """
            function deeper(n) { return deeper(n + 1) + 1 }
            try { deeper(0) } catch (error) { __phoenixHost('bridge', 'caught ' + error.name) }
        """.trimIndent()
        assertTrue(engine.load("deep.js", script))

        assertEquals(1, host.asked.size)
        assertTrue(host.asked.single().startsWith("caught "), host.asked.single())
        assertFalse(engine.broken)
        assertTrue(engine.load("ok.js", "1"))
    }

    @Test
    fun `tells how much memory JS uses, until it is closed`() = FakeApp.onEngineThread {
        val engine = JsEngine(host, { 0.0 })
        assertTrue(engine.memoryBytes() > 0)

        engine.close()
        engine.close()

        assertEquals(0, engine.memoryBytes())
        assertFalse(engine.load("late.js", "1"))
        assertNull(engine.brokenBy)
    }
}
