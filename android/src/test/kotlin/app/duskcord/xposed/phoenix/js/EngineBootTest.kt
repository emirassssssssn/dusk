package app.duskcord.xposed.phoenix.js

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Starts the real bundle on the real engine, as the app does in Discord's Phoenix client. */
class EngineBootTest {
    @Test
    fun `the bundle starts in the engine and draws Duskcord's section`() = FakeApp.onEngineThread {
        val app = FakeApp()
        val started = System.nanoTime()
        val loaded = app.start()
        val loadMs = (System.nanoTime() - started) / 1_000_000
        app.settle(6000.0)
        val allMs = (System.nanoTime() - started) / 1_000_000

        println("The scripts loaded in $loadMs ms, the start took $allMs ms, JS uses ${app.session.memoryBytes() / 1024} KB")
        println("Bridge calls: ${app.calls}")
        app.logs.filter { it.first >= JsEngine.LEVEL_WARN }.forEach { println("[${it.first}] ${it.second.take(600)}") }

        assertTrue(loaded, "The scripts failed: ${app.errors}")
        assertFalse(app.session.failed, "The engine stopped: ${app.troubles}")
        assertNull(app.stoppedFor)
        assertEquals(emptySet(), app.missing, "JS called methods that the test doesn't know")
        assertEquals(emptyList(), app.alerts, "Duskcord showed an error at its start")
        assertEquals(emptyList(), app.logs.map { it.second }.filter { it.startsWith("A promise failed") })

        val entry = app.batches.filter { !it.page }
        assertTrue(entry.isNotEmpty(), "The section wasn't drawn")
        val texts = entry.flatMap { it.ops }.filterIsInstance<JsOp.Create>().mapNotNull { it.props["text"] as? String }
        assertTrue("Duskcord" in texts, "The section lacks its title: $texts")
        assertTrue(app.batches.none { it.page }, "A page opened by itself")
    }

    @Test
    fun `the plugins that the build makes start in the engine`() = FakeApp.onEngineThread {
        val app = FakeApp(withPlugins = true)
        assertTrue(app.start(), "The scripts failed: ${app.errors}")
        app.settle(6000.0)

        println("${app.installedPlugins.size} plugins, JS uses ${app.session.memoryBytes() / 1024} KB")
        app.logs.filter { it.first >= JsEngine.LEVEL_WARN }.forEach { println("[${it.first}] ${it.second.take(600)}") }

        assertTrue(app.installedPlugins.isNotEmpty(), "The build made no plugins")
        assertFalse(app.session.failed, "The engine stopped: ${app.troubles}")
        assertEquals(emptySet(), app.missing, "JS called methods that the test doesn't know")
        assertEquals(emptyList(), app.alerts, "Duskcord showed an error at its start")
        assertEquals(emptyList(), app.troubles, "A script failed")
    }
}
