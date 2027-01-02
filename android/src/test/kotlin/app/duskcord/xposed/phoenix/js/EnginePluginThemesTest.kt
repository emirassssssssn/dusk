package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.phoenix.settings.FakePageHost
import app.duskcord.xposed.phoenix.theme.ColorUse
import app.duskcord.xposed.phoenix.theme.PhoenixColors
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

/** Themes that come from a plugin, run with the built Better Themes: they color Phoenix's screens as Duskcord's own do. */
class EnginePluginThemesTest {
    private class World(library: String?, plugin: Pair<Map<*, *>, String> = FakeApp.builtPlugins().single { it.first["id"] == THEMES }) {
        val app = FakeApp(ownPlugins = listOf(plugin))
        val phoenix = FakePhoenix(FakePageHost(), app.session).also { app.phoenix = it }

        init {
            if (library != null) app.files["$FOLDER/themes.json"] = library
        }

        fun start() {
            assertTrue(app.start(), "The scripts failed: ${app.errors}")
            app.settle(8000.0)
        }

        fun openSettings() {
            phoenix.startApp()
            phoenix.openSettings()
            app.settle(500.0)
        }

        val colors: List<PhoenixColors> get() = app.phoenixColors.map { PhoenixColors.parse(it.first) }

        /** The color of the row title "Eklentiler" in Duskcord's section. */
        fun titleColor(): Int {
            val title = phoenix.rows.takeWhile { it != FakePhoenix.SECTION }.flatMap(phoenix::tree).first { phoenix.text(it) == "Eklentiler" }
            return when (val color = title.props[phoenix.key("color")]) {
                is WireValue.I64 -> color.value.toInt()
                is WireValue.I32 -> color.value
                else -> error("The title has no color")
            }
        }

        fun assertHealthy() {
            assertFalse(app.session.failed, "The engine stopped: ${app.troubles}")
            assertEquals(emptyList(), app.errors.map { it.take(300) }, "JS reported errors")
            assertEquals(emptyList(), app.alerts)
            assertEquals(emptySet(), app.missing, "JS called methods that the test doesn't know")
        }
    }

    @Test
    fun `a theme of Better Themes colors Phoenix's screens`() = FakeApp.onEngineThread {
        val world = World(library(GREEN))
        world.start()
        world.openSettings()

        // From the first time on, so no screen shows Discord's own colors in between when the app starts
        assertEquals(listOf("plugin"), world.colors.map { it.theme })
        assertEquals(listOf(true), world.app.phoenixColors.map { it.second }, "Phoenix starts with them the next time")
        val colors = world.colors.last()
        for ((base, surface) in SURFACES) {
            assertEquals(GREEN_BACKGROUND, colors.palette(base).paint(ColorUse.BACKGROUND, surface), base)
        }
        // What Duskcord draws itself has the same look as Phoenix's own texts
        assertEquals(colors.palette("darker").paint(ColorUse.TEXT, plainTitle()), world.titleColor())
        world.assertHealthy()
    }

    @Test
    fun `a plugin's theme shows its look on every theme of Discord`() = FakeApp.onEngineThread {
        val world = World(library(GREEN))
        world.app.base = "light"
        world.start()
        world.openSettings()
        val onLight = world.titleColor()
        assertTrue((onLight shr 8 and 0xFF) > 0xA0, "The text is light, as the plugin's theme is a dark one")

        world.app.session.base("midnight")
        world.app.settle(1000.0)
        assertEquals(onLight, world.titleColor())
        assertEquals("plugin", world.colors.last().theme)
        world.assertHealthy()
    }

    @Test
    fun `a theme without a base follows the theme of Discord that Phoenix shows`() = FakeApp.onEngineThread {
        val world = World(library(GREEN.replace("base: dark; ", "").replace("background: #10201b; text: #d7e8df; ", "")))
        world.start()
        world.openSettings()
        val onDark = world.titleColor()
        assertEquals("plugin", world.colors.last().theme)

        world.app.session.base("light")
        world.app.settle(1000.0)
        assertNotEquals(onDark, world.titleColor())
        assertEquals("plugin", world.colors.last().theme)
        world.assertHealthy()
    }

    @Test
    fun `Phoenix gets Discord's own colors back when the plugin has no theme`() = FakeApp.onEngineThread {
        val world = World(library(GREEN).replace(""""active":"one"""", """"active":null"""))
        world.start()
        world.openSettings()

        assertEquals(listOf(null), world.colors.map { it.theme })
        assertEquals(plainTitle(), world.titleColor())
        world.assertHealthy()
    }

    @Test
    fun `colors that a plugin changes while the app runs show at once, and go when it takes them back`() = FakeApp.onEngineThread {
        val world = World(null, PAINTER)
        world.start()
        world.openSettings()
        val before = world.titleColor()

        // The plugin paints after ten seconds and stops after twenty
        world.app.settle(3000.0)
        assertEquals(listOf(null, "plugin"), world.colors.map { it.theme })
        assertEquals(0xFF336699.toInt(), world.titleColor())
        assertEquals(0xFF336699.toInt(), world.colors.last().palette("darker").paint(ColorUse.TEXT, before))

        world.app.settle(10_000.0)
        assertEquals(listOf(null, "plugin", null), world.colors.map { it.theme })
        assertEquals(before, world.titleColor())
        world.assertHealthy()
    }

    /** The color of the title without any theme. */
    private fun plainTitle() = World(null).run {
        start()
        openSettings()
        titleColor()
    }

    private companion object {
        const val THEMES = "emirassn.better-themes"
        const val FOLDER = "/data/files/duskcord/plugins/storage/$THEMES"

        /** The color behind most screens of each theme of Discord. */
        val SURFACES = mapOf("darker" to 0xFF1A1A1E.toInt(), "light" to 0xFFFBFBFB.toInt(), "dark" to 0xFF323339.toInt())

        const val GREEN_BACKGROUND = 0xFF10201B.toInt()

        /** Changes the color of the strongest text in Discord's own tables, as plugins with themes of their own do. */
        val PAINTER: Pair<Map<*, *>, String> = mapOf(
            "id" to "test.painter",
            "name" to "Painter",
            "description" to "A plugin of the tests",
            "author" to "Test",
            "version" to "1.0.0",
            "dependencies" to mapOf("duskcord.api" to mapOf("version" to ">=1.1 <2"), "discord" to mapOf("version" to "*")),
        ) to """
            (function () {
            "use strict";
            var exports = {};
            exports.default = plugin({
                start: function () {
                    var finders = duskcord.modules.finders;
                    finders.getModules(finders.filters.withProps("RawColor", "SemanticColor"), function (tokens) {
                        var bases = ["light", "dark", "darker", "midnight"];
                        var names = Object.keys(tokens.SemanticColor).filter(function (name) { return /^TEXT_/.test(name); });
                        var before = names.map(function (name) { return Object.assign({}, tokens.SemanticColor[name]); });
                        function send() {
                            duskcord.modules.native.callNativeMethod("duskcord.themes.setColors", [null]);
                        }
                        setTimeout(function () {
                            tokens.RawColor.TEST_TEXT = "#336699";
                            names.forEach(function (name) {
                                bases.forEach(function (base) { tokens.SemanticColor[name][base] = { raw: "TEST_TEXT", opacity: 1 }; });
                            });
                            send();
                        }, 10000);
                        setTimeout(function () {
                            names.forEach(function (name, i) { Object.assign(tokens.SemanticColor[name], before[i]); });
                            send();
                        }, 20000);
                    }, { max: 1 });
                }
            });
            return exports;
            })()
        """.trimIndent()

        /** A theme as the user writes it on the plugin's page. */
        val GREEN = """
            @theme { name: "Green"; author: "Test"; description: "For the test"; base: dark; }
            palette { background: #10201b; text: #d7e8df; accent: #4fb286; }
        """.trimIndent()

        /** The file in which the plugin keeps its themes, with one that is on. */
        fun library(code: String): String {
            val text = code.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n")
            return """{"active":"one","themes":[{"id":"one","code":"$text","hosts":[]}]}"""
        }
    }
}
