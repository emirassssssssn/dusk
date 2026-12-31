package app.duskcord.xposed.phoenix.theme

import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFails
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

/** Colors of two made-up bases, with a theme that changes some of them. */
internal object TestColors {
    const val DARK_BACK = 0xFF121214.toInt()
    const val DARK_TEXT = 0xFFEFEFF1.toInt()
    const val DARK_CARD = 0xFF1A1A1E.toInt()
    const val DARK_LINE = 0x1F97979F
    const val WHITE = 0xFFFFFFFF.toInt()
    const val DARK_KEPT = 0xFF5865F2.toInt()

    const val LIGHT_BACK = 0xFFFBFBFB.toInt()
    const val LIGHT_TEXT = 0xFF313338.toInt()
    const val LIGHT_CARD = 0xFFF2F3F5.toInt()

    const val NEW_DARK_BACK = 0xFF001122.toInt()
    const val NEW_DARK_TEXT = 0xFFDDEEFF.toInt()
    const val NEW_DARK_ICON = 0xFFAABBCC.toInt()
    const val NEW_DARK_CARD = 0xFF0A0B0C.toInt()
    const val NEW_DARK_LINE = 0x1F808090
    const val NEW_DARK_WHITE = 0xFFFFFEFD.toInt()

    const val NEW_LIGHT_BACK = 0xFFFFEEDD.toInt()
    const val NEW_LIGHT_TEXT = 0xFF112233.toInt()
    const val NEW_LIGHT_WHITE = 0xFFF0F0F0.toInt()

    fun dark(themed: Boolean = true) = BaseColors(
        name = "darker",
        stock = listOf(DARK_BACK, DARK_TEXT, DARK_CARD, DARK_LINE, WHITE, DARK_KEPT),
        byUse = if (!themed) emptyMap() else mapOf(
            ColorUse.BACKGROUND to mapOf(DARK_BACK to NEW_DARK_BACK),
            ColorUse.TEXT to mapOf(DARK_TEXT to NEW_DARK_TEXT, WHITE to NEW_DARK_WHITE),
            ColorUse.ICON to mapOf(DARK_TEXT to NEW_DARK_ICON),
        ),
        any = if (themed) mapOf(DARK_CARD to NEW_DARK_CARD, DARK_TEXT to NEW_DARK_TEXT, DARK_LINE to NEW_DARK_LINE) else emptyMap(),
        rgb = if (themed) mapOf(0x97979F to 0x808090, 0xEFEFF1 to 0xDDEEFF) else emptyMap(),
    )

    fun light(themed: Boolean = true) = BaseColors(
        name = "light",
        stock = listOf(LIGHT_BACK, LIGHT_TEXT, LIGHT_CARD, WHITE),
        byUse = if (!themed) emptyMap() else mapOf(
            ColorUse.BACKGROUND to mapOf(LIGHT_BACK to NEW_LIGHT_BACK, WHITE to NEW_LIGHT_WHITE),
            ColorUse.TEXT to mapOf(LIGHT_TEXT to NEW_LIGHT_TEXT),
        ),
        any = emptyMap(),
        rgb = emptyMap(),
    )

    fun themed() = PhoenixColors("ocean", listOf(light(), dark()))

    fun plain() = PhoenixColors(null, listOf(light(themed = false), dark(themed = false)))
}

class PhoenixColorsTest {
    private val directory = createTempDirectory("colors").toFile()
    private val file = File(directory, "files/duskcord/phoenix-colors.txt")

    @AfterTest
    fun cleanUp() {
        directory.deleteRecursively()
    }

    @Test
    fun `a color changes by its use first, then by any use`() {
        val palette = TestColors.themed().palette("darker")
        assertEquals(TestColors.NEW_DARK_BACK, palette.paint(ColorUse.BACKGROUND, TestColors.DARK_BACK))
        assertEquals(TestColors.NEW_DARK_TEXT, palette.paint(ColorUse.TEXT, TestColors.DARK_TEXT))
        assertEquals(TestColors.NEW_DARK_ICON, palette.paint(ColorUse.ICON, TestColors.DARK_TEXT))
        // Borders have no color of their own for it
        assertEquals(TestColors.NEW_DARK_TEXT, palette.paint(ColorUse.BORDER, TestColors.DARK_TEXT))
        assertEquals(TestColors.NEW_DARK_CARD, palette.paint(ColorUse.OTHER, TestColors.DARK_CARD))
    }

    @Test
    fun `a color that the theme leaves alone stays`() {
        val palette = TestColors.themed().palette("darker")
        assertEquals(TestColors.DARK_KEPT, palette.paint(ColorUse.BACKGROUND, TestColors.DARK_KEPT))
        // The background of the dark base only changes as a background
        assertEquals(TestColors.DARK_BACK, palette.paint(ColorUse.TEXT, TestColors.DARK_BACK))
        // Not a color of Discord
        assertEquals(0xFF010203.toInt(), palette.paint(ColorUse.TEXT, 0xFF010203.toInt()))
    }

    @Test
    fun `a see-through color keeps how much shows through it`() {
        val palette = TestColors.themed().palette("darker")
        // One of Discord's own see-through colors
        assertEquals(TestColors.NEW_DARK_LINE, palette.paint(ColorUse.BORDER, TestColors.DARK_LINE))
        // The same color with another see-through part, as Discord makes it for a pressed row
        assertEquals(0x80808090.toInt(), palette.paint(ColorUse.BACKGROUND, 0x8097979F.toInt()))
        // Half of the text color, which Discord only has in full
        assertEquals(0x80DDEEFF.toInt(), palette.paint(ColorUse.TEXT, 0x80EFEFF1.toInt()))
        // Half of a color that the theme leaves alone
        assertEquals(0x805865F2.toInt(), palette.paint(ColorUse.TEXT, 0x805865F2.toInt()))
    }

    @Test
    fun `a color that doesn't show stays, whatever it is`() {
        val colors = PhoenixColors("t", listOf(BaseColors("darker", listOf(0), emptyMap(), mapOf(0 to TestColors.WHITE), mapOf(0 to 0xFFFFFF))))
        val palette = colors.palette("darker")
        assertEquals(0, palette.paint(ColorUse.BACKGROUND, 0))
        assertEquals(0x00FFFFFF, palette.paint(ColorUse.BACKGROUND, 0x00FFFFFF))
    }

    @Test
    fun `a color that two bases share changes as in the base that shows`() {
        val colors = TestColors.themed()
        assertEquals(TestColors.NEW_DARK_WHITE, colors.palette("darker").paint(ColorUse.TEXT, TestColors.WHITE))
        assertEquals(TestColors.NEW_LIGHT_WHITE, colors.palette("light").paint(ColorUse.BACKGROUND, TestColors.WHITE))
        // White is no text color of the light base, so it stays there
        assertEquals(TestColors.WHITE, colors.palette("light").paint(ColorUse.TEXT, TestColors.WHITE))
    }

    @Test
    fun `a color of another base changes as in its own base`() {
        // A dark place on a light screen
        val palette = TestColors.themed().palette("light")
        assertEquals(TestColors.NEW_DARK_BACK, palette.paint(ColorUse.BACKGROUND, TestColors.DARK_BACK))
        assertEquals(TestColors.NEW_LIGHT_BACK, palette.paint(ColorUse.BACKGROUND, TestColors.LIGHT_BACK))
        // Without a known base, every base still knows its own colors
        assertEquals(TestColors.NEW_LIGHT_TEXT, TestColors.themed().palette(null).paint(ColorUse.TEXT, TestColors.LIGHT_TEXT))
    }

    @Test
    fun `gives the same palette each time`() {
        val colors = TestColors.themed()
        assertSame(colors.palette("darker"), colors.palette("darker"))
        assertSame(colors.palette(null), colors.palette("no such base"))
    }

    @Test
    fun `marks are the colors that only one base has`() {
        val colors = TestColors.themed()
        val light = colors.bases.indexOfFirst { it.name == "light" }
        val dark = colors.bases.indexOfFirst { it.name == "darker" }
        assertTrue(colors.isMark(dark, TestColors.DARK_BACK))
        assertFalse(colors.isMark(light, TestColors.DARK_BACK))
        assertTrue(colors.isMark(light, TestColors.LIGHT_CARD))
        assertFalse(colors.isMark(dark, TestColors.WHITE))
        assertFalse(colors.isMark(light, TestColors.WHITE))
        assertEquals(3, colors.markCount(light))
        assertEquals(5, colors.markCount(dark))
    }

    @Test
    fun `reads what the bundle sends`() {
        val colors = PhoenixColors.parse(
            """
            {"format":1,"theme":"ocean","bases":{
              "darker":{"stock":["ff121214","ffefeff1","1f97979f"],"text":{"ffefeff1":"ffddeeff"},"background":{"ff121214":"ff001122"},
                "any":{"ffefeff1":"ffddeeff","1f97979f":"1f808090"},"rgb":{"97979f":"808090"}},
              "light":{"stock":["fffbfbfb"]},
              "unknown":{"stock":["ff000000"]}
            }}
            """.trimIndent(),
        )
        assertEquals("ocean", colors.theme)
        assertEquals(listOf("light", "darker"), colors.bases.map { it.name })
        assertTrue(colors.paints)
        val palette = colors.palette("darker")
        assertEquals(TestColors.NEW_DARK_TEXT, palette.paint(ColorUse.TEXT, TestColors.DARK_TEXT))
        assertEquals(TestColors.NEW_DARK_BACK, palette.paint(ColorUse.BACKGROUND, TestColors.DARK_BACK))
        assertEquals(0x1F808090, palette.paint(ColorUse.BORDER, TestColors.DARK_LINE))
        assertFalse(colors.base("light")!!.paints)
    }

    @Test
    fun `refuses what isn't a selection of colors`() {
        assertFails { PhoenixColors.parse("""{"format":2,"bases":{}}""") }
        assertFails { PhoenixColors.parse("""{"format":1,"bases":{"light":{"stock":["fff"]}}}""") }
        assertFails { PhoenixColors.parse("""{"format":1,"bases":{"light":{"text":{"ff000000":"red"}}}}""") }
        assertFails { PhoenixColors.parse("not json") }
        val many = (0 until 5000).joinToString(",") { "\"ff%06x\"".format(it) }
        assertFails { PhoenixColors.parse("""{"format":1,"bases":{"light":{"stock":[$many]}}}""") }
    }

    @Test
    fun `the name of a theme can't break the file`() {
        val colors = PhoenixColors.parse("""{"format":1,"theme":"my theme\nbase light","bases":{"light":{"stock":["ff000000"]}}}""")
        assertEquals("mythemebaselight", colors.theme)
    }

    @Test
    fun `keeps the colors for the next start`() {
        val files = PhoenixColorsFile(file)
        files.write(TestColors.themed())
        val read = files.read()

        assertEquals("ocean", read.theme)
        assertEquals(listOf("light", "darker"), read.bases.map { it.name })
        for (name in listOf("light", "darker")) {
            val before = TestColors.themed().base(name)!!
            val after = read.base(name)!!
            assertEquals(before.stock(), after.stock())
            for (use in ColorUse.entries) assertEquals(before.colors(use), after.colors(use))
            assertEquals(before.anyColors(), after.anyColors())
            assertEquals(before.rgbColors(), after.rgbColors())
        }
        assertFalse(File("$file.tmp").exists())
    }

    @Test
    fun `keeps Discord's own colors without a theme`() {
        val files = PhoenixColorsFile(file)
        files.write(TestColors.plain())
        val read = files.read()
        assertNull(read.theme)
        assertFalse(read.paints)
        assertFalse(read.isEmpty)
        assertTrue(read.isMark(read.bases.indexOfFirst { it.name == "darker" }, TestColors.DARK_BACK))
    }

    @Test
    fun `no colors take the file away`() {
        val files = PhoenixColorsFile(file)
        files.write(TestColors.themed())
        assertTrue(file.exists())
        files.write(PhoenixColors.NONE)
        assertFalse(file.exists())
        assertTrue(files.read().isEmpty)
    }

    @Test
    fun `a broken file holds no colors`() {
        file.parentFile.mkdirs()
        file.writeText("something else")
        assertTrue(PhoenixColorsFile(file).read().isEmpty)

        file.writeText("duskcord-phoenix-colors 1\nbase nowhere\nstock ff000000")
        assertTrue(PhoenixColorsFile(file).read().isEmpty)

        file.writeText("duskcord-phoenix-colors 1\nbase light\nstock ff000000\ntext ff000000")
        assertTrue(PhoenixColorsFile(file).read().isEmpty)
    }
}
