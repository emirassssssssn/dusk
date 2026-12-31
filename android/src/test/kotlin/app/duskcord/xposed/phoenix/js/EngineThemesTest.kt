package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.phoenix.settings.FakePageHost
import app.duskcord.xposed.phoenix.theme.ColorUse
import app.duskcord.xposed.phoenix.theme.PhoenixColors
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * Duskcord's themes in the real bundle, run by the engine: the colors it sends for Phoenix's own screens, and the
 * colors of what it draws itself.
 */
class EngineThemesTest {
    private class World {
        val app = FakeApp()
        val phoenix = FakePhoenix(FakePageHost(), app.session).also { app.phoenix = it }

        fun start() {
            assertTrue(app.start(), "The scripts failed: ${app.errors}")
            app.settle(6000.0)
        }

        fun openSettings() {
            phoenix.startApp()
            phoenix.openSettings()
            app.settle(500.0)
        }

        /** Chooses a theme as the Themes page does, by the file that keeps the choice. */
        fun keepTheme(id: String) {
            app.files["/data/files/duskcord/themes.json"] = """{"active":"$id"}"""
        }

        val section: List<Int> get() = phoenix.rows.takeWhile { it != FakePhoenix.SECTION }

        /** The color of the row title "Eklentiler" in Duskcord's section. */
        fun titleColor(): Int {
            val title = section.flatMap(phoenix::tree).first { phoenix.text(it) == "Eklentiler" }
            return when (val color = title.props[phoenix.key("color")]) {
                is WireValue.I64 -> color.value.toInt()
                is WireValue.I32 -> color.value
                else -> error("The title has no color")
            }
        }

        fun lastColors(): PhoenixColors = PhoenixColors.parse(app.phoenixColors.last().first)

        fun assertHealthy() {
            assertFalse(app.session.failed, "The engine stopped: ${app.troubles}")
            // A change of the theme once ran in a circle until the engine had no room left, and only the console told
            assertEquals(emptyList(), app.errors.map { it.take(300) }, "JS reported errors")
            assertEquals(emptyList(), app.alerts)
            assertEquals(emptySet(), app.missing, "JS called methods that the test doesn't know")
        }
    }

    @Test
    fun `sends Discord's own colors for Phoenix's screens without a theme`() = FakeApp.onEngineThread {
        val world = World()
        world.start()

        val (_, kept) = world.app.phoenixColors.last()
        val colors = world.lastColors()
        assertTrue(kept)
        assertEquals(null, colors.theme)
        assertFalse(colors.paints)
        assertEquals(PhoenixColors.BASE_NAMES, colors.bases.map { it.name })
        // The color behind most screens of Discord's Dark theme, which only that theme has
        val dark = colors.bases.indexOfFirst { it.name == "darker" }
        assertTrue(colors.isMark(dark, 0xFF1A1A1E.toInt()))
        for (index in colors.bases.indices) assertTrue(colors.markCount(index) > 20, "${colors.bases[index].name} has few colors of its own")
        world.assertHealthy()
    }

    @Test
    fun `sends what a theme makes of Discord's colors`() = FakeApp.onEngineThread {
        val world = World()
        world.keepTheme("deep-sea")
        world.start()

        val colors = world.lastColors()
        assertEquals("deep-sea", colors.theme)
        assertTrue(colors.paints)
        // The color behind most screens becomes the background of the theme, whichever theme of Discord shows
        val background = 0xFF0C1B26.toInt()
        assertEquals(background, colors.palette("darker").paint(ColorUse.BACKGROUND, 0xFF1A1A1E.toInt()))
        assertEquals(background, colors.palette("light").paint(ColorUse.BACKGROUND, 0xFFFBFBFB.toInt()))
        assertEquals(background, colors.palette("dark").paint(ColorUse.BACKGROUND, 0xFF323339.toInt()))
        // Plain text of the Dark theme gets another color, and stays easy to tell from the background
        val text = colors.palette("darker").paint(ColorUse.TEXT, 0xFFEFEFF1.toInt())
        assertNotEquals(0xFFEFEFF1.toInt(), text)
        assertTrue((text shr 16 and 0xFF) > 0xC0, "The text is light on the dark background")
        world.assertHealthy()
    }

    @Test
    fun `draws its own views in the colors of the theme`() = FakeApp.onEngineThread {
        val plain = World().apply {
            start()
            openSettings()
        }
        val themed = World().apply {
            keepTheme("deep-sea")
            start()
            openSettings()
        }

        assertNotEquals(plain.titleColor(), themed.titleColor())
        // The same color that Phoenix's own texts get from the painter
        val stock = plain.titleColor()
        assertEquals(themed.lastColors().palette("darker").paint(ColorUse.TEXT, stock), themed.titleColor())
        plain.assertHealthy()
        themed.assertHealthy()
    }

    @Test
    fun `starts with the theme of Discord of last time and follows a new one`() = FakeApp.onEngineThread {
        val world = World()
        world.app.base = "midnight"
        world.start()
        world.openSettings()
        val onyx = world.titleColor()

        world.app.session.base("light")
        world.app.settle(500.0)
        assertEquals(listOf("light"), world.app.bases)
        val light = world.titleColor()
        assertNotEquals(onyx, light, "the section was drawn again in the colors of the light theme")
        assertTrue((light shr 16 and 0xFF) < 0x80, "Texts are dark in the light theme")

        world.app.session.base("darker")
        world.app.settle(500.0)
        val dark = world.titleColor()
        assertNotEquals(light, dark)
        assertNotNull(world.lastColors().base("darker"))
        world.assertHealthy()
    }

    @Test
    fun `a theme follows the theme of Discord that Phoenix shows`() = FakeApp.onEngineThread {
        val world = World()
        world.keepTheme("deep-sea")
        world.start()
        world.openSettings()
        val onDark = world.titleColor()

        // The user chooses Discord's light theme in Phoenix. The theme still shows, made for that one.
        world.app.session.base("light")
        world.app.settle(500.0)
        val onLight = world.titleColor()
        val colors = world.lastColors()
        val stockLight = World().apply {
            app.base = "light"
            start()
            openSettings()
        }.titleColor()
        assertEquals(colors.palette("light").paint(ColorUse.TEXT, stockLight), onLight)
        assertTrue((onLight shr 16 and 0xFF) > 0xC0 && (onDark shr 16 and 0xFF) > 0xC0, "The theme keeps its light text")
        world.assertHealthy()
    }
}
