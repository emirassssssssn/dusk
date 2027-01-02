package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.phoenix.style.PhoenixStyler
import app.duskcord.xposed.phoenix.style.StyleSet
import app.duskcord.xposed.phoenix.ui.Prop
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The style sheets in the real bundle, run by the engine: the rules it sends for the screens that Phoenix draws
 * itself, and what the app makes of them on Phoenix's views.
 */
class EngineStylesTest {
    private class World(ownPlugins: List<Pair<Map<*, *>, String>> = emptyList(), withPlugins: Boolean = false) {
        val app = FakeApp(withPlugins = withPlugins, ownPlugins = ownPlugins)
        val table = PropTable(
            listOf("accessibilityId", "hidden", "color", "background", "padding", "opacity", "fontSize", "text", "radius", "tint"),
        )

        /** Keeps a sheet as the Styles page does, by the file that holds it. */
        fun keepSheet(sheet: String, enabled: Boolean = true) {
            val text = sheet.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n")
            app.files["/data/files/duskcord/styles.json"] = """{"format":1,"enabled":$enabled,"sheet":"$text"}"""
        }

        fun start() {
            assertTrue(app.start(), "The scripts failed: ${app.errors}")
            app.settle(6000.0)
        }

        val rules: StyleSet get() = app.phoenixStyles.last()

        private fun create(id: Int, kind: String, vararg props: Pair<String, WireValue>) =
            UiOp.Create(id, kind, props.map { (name, value) -> Prop(table.key(name), value) })

        /**
         * What the rules make of a small screen of Phoenix: a composer with a gift button, a text in it, and a
         * picture. By the id of the view and the name of the prop.
         */
        fun screen(): Map<Int, Map<String, WireValue>> {
            val styler = PhoenixStyler(table) { rules }
            val batch = UiOps.encode(
                listOf(
                    create(1, "view", "accessibilityId" to WireValue.Str("composer"), "padding" to WireValue.Rect(1f, 2f, 3f, 4f)),
                    create(2, "view", "accessibilityId" to WireValue.Str("composer.gift")),
                    create(3, "text", "text" to WireValue.Str("Message")),
                    create(4, "image"),
                    create(5, "text", "text" to WireValue.Str("Outside")),
                    UiOp.Children(1, intArrayOf(2, 3, 4)),
                ),
            )
            val added = styler.restyle(batch, batch.size) ?: return emptyMap()
            return UiOps.decode(byteArrayOf(1) + added).associate { entry ->
                val op = entry.op as UiOp.Update
                op.id to op.props.associate { table.name(it.key)!! to it.value }
            }
        }

        fun assertHealthy() {
            assertFalse(app.session.failed, "The engine stopped: ${app.troubles}")
            assertEquals(emptyList(), app.errors.map { it.take(300) }, "JS reported errors")
            assertEquals(emptyList(), app.alerts)
            assertEquals(emptySet(), app.missing, "JS called methods that the test doesn't know")
        }

        /**
         * The same with the plugins that come with Duskcord. Some of them say that they miss a part of Discord,
         * which Phoenix doesn't have. That is theirs to say, and nothing of the styles.
         */
        fun assertStylesHealthy() {
            assertFalse(app.session.failed, "The engine stopped: ${app.troubles}")
            assertEquals(emptyList(), app.errors.filter { "style" in it.lowercase() || "rule" in it.lowercase() }.map { it.take(300) })
            assertEquals(emptyList(), app.alerts)
            assertEquals(emptySet(), app.missing, "JS called methods that the test doesn't know")
        }
    }

    @Test
    fun `sends no rules without a sheet`() = FakeApp.onEngineThread {
        val world = World()
        world.start()

        assertTrue(world.app.phoenixStyles.isNotEmpty(), "The bundle tells the app the rules at its start")
        assertEquals(0, world.rules.rules.size)
        assertEquals(emptyMap(), world.screen())
        world.assertHealthy()
    }

    @Test
    fun `the user's sheet changes the views that Phoenix draws itself`() = FakeApp.onEngineThread {
        val world = World()
        world.keepSheet(
            """
            [accessibilityId="composer.gift"] { display: none }
            [accessibilityId="composer"] { padding-left: 20; background: #112233 }
            [accessibilityId="composer"] > Text { color: red; font-size: 18 }
            [accessibilityId="composer"] Image { tint-color: #00ff00; opacity: 0.5 }
            """.trimIndent(),
        )
        world.start()

        val screen = world.screen()

        assertEquals(mapOf("hidden" to WireValue.Bool(true)), screen[2])
        assertEquals(
            mapOf("padding" to WireValue.Rect(20f, 2f, 3f, 4f), "background" to WireValue.color(0xFF112233)),
            screen[1],
        )
        assertEquals(mapOf("color" to WireValue.color(0xFFFF0000), "fontSize" to WireValue.F64(18.0)), screen[3])
        assertEquals(mapOf("tint" to WireValue.color(0xFF00FF00), "opacity" to WireValue.F64(0.5)), screen[4])
        // A text outside the composer stays as Phoenix made it
        assertNull(screen[5])
        world.assertHealthy()
    }

    @Test
    fun `a color of the theme is the one of the theme of Discord that Phoenix shows`() = FakeApp.onEngineThread {
        val world = World()
        world.keepSheet("""[accessibilityId="composer.gift"] { background: theme(TEXT_MUTED); border-radius: 6 }""")
        world.start()

        // Phoenix's own value of the color in Discord's Dark theme
        assertEquals(mapOf("background" to WireValue.color(0xFF96979E), "radius" to WireValue.F64(6.0)), world.screen()[2])
        world.assertHealthy()
    }

    @Test
    fun `rules for components stay in the bundle, and message rules hold only for messages`() = FakeApp.onEngineThread {
        val world = World()
        world.keepSheet(
            """
            Avatar { border-radius: 4 }
            message:self { background: red }
            [accessibilityLabel="Search"] { opacity: 0.5 }
            Text { opacity: 0.5 }
            """.trimIndent(),
        )
        world.start()

        assertEquals(2, world.rules.rules.size)
        assertEquals(setOf(3, 5), world.screen().keys)
        world.assertHealthy()
    }

    @Test
    fun `a sheet that is off sends no rules`() = FakeApp.onEngineThread {
        val world = World()
        world.keepSheet("""[accessibilityId="composer.gift"] { display: none }""", enabled = false)
        world.start()

        assertEquals(0, world.rules.rules.size)
        world.assertHealthy()
    }

    @Test
    fun `a plugin changes Phoenix's own views with its sheet`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(HIDER))
        world.start()

        assertEquals(mapOf("hidden" to WireValue.Bool(true)), world.screen()[2])
        world.assertHealthy()
    }

    @Test
    fun `the user's rule wins a tie with a plugin's`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(HIDER))
        world.keepSheet("""[accessibilityId="composer.gift"] { display: flex; opacity: 0.5 }""")
        world.start()

        assertEquals(mapOf("hidden" to WireValue.Bool(false), "opacity" to WireValue.F64(0.5)), world.screen()[2])
        world.assertHealthy()
    }

    @Test
    fun `Better Chatbox takes the buttons that the user took out of Phoenix's bar too`() = FakeApp.onEngineThread {
        val world = World(withPlugins = true)
        world.app.files["/data/files/duskcord/plugins/storage/emirassn.better-chatbox/storage.json"] =
            """{"layout":{"left":["plus"],"right":["emoji"],"hidden":["gift"]}}"""
        world.start()

        assertEquals(mapOf(2 to mapOf("hidden" to WireValue.Bool(true))), world.screen())
        world.assertStylesHealthy()
    }

    @Test
    fun `the plugins that come with Duskcord change nothing in Phoenix as they are installed`() = FakeApp.onEngineThread {
        val world = World(withPlugins = true)
        world.start()

        assertEquals(emptyMap(), world.screen())
        world.assertStylesHealthy()
    }

    private companion object {
        /** A plugin that hides the gift button of the chat box, with a sheet as `api.styles` takes it. */
        val HIDER: Pair<Map<*, *>, String> = mapOf(
            "id" to "test.hider",
            "name" to "Hider",
            "description" to "Hides the gift button",
            "author" to "Test",
            "version" to "1.0.0",
            "dependencies" to mapOf("duskcord.api" to mapOf("version" to ">=1.1 <2"), "discord" to mapOf("version" to "*")),
        ) to """
            (function () {
            "use strict";
            var exports = {};
            exports.default = plugin({
                start: function (api) {
                    api.styles.add('[accessibilityId="composer.gift"] { display: none }');
                }
            });
            return exports;
            })()
        """.trimIndent()
    }
}
