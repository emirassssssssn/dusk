package app.duskcord.xposed.tweaks.bridge

import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

/** The bridge with JS that runs without React Native, as Duskcord's engine in Phoenix does. */
class PlainJsCallsTest {
    /** Keeps the calls that the bridge makes into JS. */
    private class Js(private val fails: Boolean = false) : PlainJS {
        val calls = ArrayList<List<Any?>>()

        override fun call(module: String, method: String, args: List<Any?>) {
            check(!fails) { "The engine doesn't run" }
            calls += listOf(module, method, args)
        }
    }

    @AfterTest
    fun detach() = DuskcordBridgeRegistry.attachPlainJS(null)

    @Test
    fun `is ready while the engine runs`() {
        assertFalse(DuskcordBridgeRegistry.isReady)
        val js = Js()

        DuskcordBridgeRegistry.attachPlainJS(js)

        assertTrue(DuskcordBridgeRegistry.isReady)
        assertSame(js, DuskcordBridgeRegistry.currentJS)

        DuskcordBridgeRegistry.attachPlainJS(null)
        assertFalse(DuskcordBridgeRegistry.isReady)
        assertNull(DuskcordBridgeRegistry.currentJS)
    }

    @Test
    fun `a call into the bundle gets the answers in the order of the calls`(): Unit = runBlocking {
        val js = Js()
        DuskcordBridgeRegistry.attachPlainJS(js)

        val first = async(start = CoroutineStart.UNDISPATCHED) { DuskcordBridgeRegistry.callJSMethod("one", listOf(1.0, "a")) }
        // Caught inside, as a failed `async` would end the whole test
        val second = async(start = CoroutineStart.UNDISPATCHED) { runCatching { DuskcordBridgeRegistry.callJSMethod("two", emptyList()) } }

        val module = DuskcordBridgeRegistry.JS_CALLABLE_MODULE_NAME
        val expected: List<List<Any?>> = listOf(listOf(module, "one", listOf(1.0, "a")), listOf(module, "two", emptyList<Any?>()))
        assertEquals(expected, js.calls)

        DuskcordBridgeRegistry.completeNextJSCallable(mapOf("n" to 1.0), null)
        DuskcordBridgeRegistry.completeNextJSCallable(null, "it broke")

        assertEquals(mapOf("n" to 1.0), first.await(), "the value stays as plain as it came")
        val failure = second.await().exceptionOrNull()
        assertTrue(failure is Error && "it broke" in failure.message.orEmpty(), "The call ended with $failure")
    }

    @Test
    fun `calls that wait for the engine fail when it stops`(): Unit = runBlocking {
        DuskcordBridgeRegistry.attachPlainJS(Js())
        val waiting = async(start = CoroutineStart.UNDISPATCHED) { runCatching { DuskcordBridgeRegistry.callJSMethod("one", emptyList()) } }

        DuskcordBridgeRegistry.attachPlainJS(null)

        val failure = withTimeout(5000) { waiting.await() }.exceptionOrNull()
        assertTrue(failure is Error && "stopped" in failure.message.orEmpty(), "The call ended with $failure")

        // A new engine doesn't get the answer of the old one's call
        val js = Js()
        DuskcordBridgeRegistry.attachPlainJS(js)
        val next = async(start = CoroutineStart.UNDISPATCHED) { DuskcordBridgeRegistry.callJSMethod("two", emptyList()) }
        DuskcordBridgeRegistry.completeNextJSCallable("second", null)
        assertEquals("second", next.await())
    }

    @Test
    fun `a call that the engine can't take leaves no answer behind`(): Unit = runBlocking {
        DuskcordBridgeRegistry.attachPlainJS(Js(fails = true))
        assertFailsWith<IllegalStateException> { DuskcordBridgeRegistry.callJSMethod("one", emptyList()) }

        val js = Js()
        DuskcordBridgeRegistry.attachPlainJS(js)
        val next = async(start = CoroutineStart.UNDISPATCHED) { DuskcordBridgeRegistry.callJSMethod("two", emptyList()) }
        DuskcordBridgeRegistry.completeNextJSCallable("for two", null)

        assertEquals("for two", next.await())
    }

    @Test
    fun `without an engine a call fails right away`(): Unit = runBlocking {
        assertFailsWith<IllegalStateException> { withTimeout(5000) { DuskcordBridgeRegistry.callJSMethod("one", emptyList()) } }
    }

    @Test
    fun `an event goes to the emitter of the bundle`() {
        val js = Js()

        assertTrue(DuskcordBridgeRegistry.emitDeviceEvent(js, "duskcordReload"))

        val expected: List<List<Any?>> = listOf(listOf(DuskcordBridgeRegistry.DEVICE_EVENT_MODULE_NAME, "emit", listOf("duskcordReload")))
        assertEquals(expected, js.calls)
    }

    @Test
    fun `a method answers the engine with plain values`() {
        DuskcordBridgeRegistry.registerMethod("test.plain.echo") { args -> mapOf("got" to args, "list" to listOf(1, "a", null)) }
        DuskcordBridgeRegistry.registerMethod("test.plain.nothing") { }
        DuskcordBridgeRegistry.registerMethod("test.plain.fails") { error("no luck") }
        DuskcordBridgeRegistry.registerAsyncMethod("test.plain.later") { "later" }

        val echo = DuskcordBridgeRegistry.dispatchPlain("test.plain.echo", listOf(1.0, mapOf("a" to true)))
        assertEquals(mapOf("result" to mapOf("got" to listOf(1.0, mapOf("a" to true)), "list" to listOf(1, "a", null))), echo)

        assertEquals(mapOf<String, Any?>("result" to null), DuskcordBridgeRegistry.dispatchPlain("test.plain.nothing", emptyList()))

        val failed = DuskcordBridgeRegistry.dispatchPlain("test.plain.fails", emptyList())
        assertEquals(setOf("error"), failed.keys)
        assertTrue("no luck" in failed["error"] as String)

        assertTrue("async-only" in DuskcordBridgeRegistry.dispatchPlain("test.plain.later", emptyList())["error"] as String)
        assertTrue("not registered" in DuskcordBridgeRegistry.dispatchPlain("test.plain.missing", emptyList())["error"] as String)
    }

    @Test
    fun `a method that takes its time answers the engine later`() {
        DuskcordBridgeRegistry.registerAsyncMethod("test.plain.slow") { args -> mapOf("got" to args[0]) }
        DuskcordBridgeRegistry.registerAsyncMethod("test.plain.slowFails") { error("no luck") }
        DuskcordBridgeRegistry.registerMethod("test.plain.quick") { "quick" }

        fun ask(name: String, vararg args: Any?): Map<String, Any?> {
            val done = CountDownLatch(1)
            var answer: Map<String, Any?>? = null
            DuskcordBridgeRegistry.dispatchPlainAsync(name, args.toList()) {
                answer = it
                done.countDown()
            }
            assertTrue(done.await(5, TimeUnit.SECONDS), "$name gave no answer")
            return answer!!
        }

        assertEquals(mapOf("result" to mapOf("got" to 7.0)), ask("test.plain.slow", 7.0))
        assertTrue("no luck" in ask("test.plain.slowFails")["error"] as String)
        assertEquals(mapOf<String, Any?>("result" to "quick"), ask("test.plain.quick"))
        assertTrue("not registered" in ask("test.plain.missing")["error"] as String)
    }
}
