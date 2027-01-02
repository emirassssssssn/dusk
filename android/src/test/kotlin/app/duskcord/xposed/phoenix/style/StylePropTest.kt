package app.duskcord.xposed.phoenix.style

import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class StylePropTest {
    /** The names of Phoenix's props in Discord 361.7, as its own code lists them. */
    private val phoenix: Set<String> =
        (StylePropTest::class.java.getResourceAsStream("/phoenix/props-361.7.txt") ?: error("The test has no prop table"))
            .bufferedReader().readLines().map { it.trim() }.filter { it.isNotEmpty() }.toSet()

    @Test
    fun `every prop that a style can set is a prop of Phoenix`() {
        assertEquals(emptyList(), StyleProp.ALL.keys.filterNot { it in phoenix })
        assertTrue("accessibilityId" in phoenix, "Rules find a view by this prop")
    }

    @Test
    fun `a style sets nothing that a view shows, leads to or listens to`() {
        val never = listOf("text", "uri", "source", "placeholder", "accessibilityId", "accessibilityLabel", "value", "url", "href")
        assertEquals(emptyList(), never.filter { it in StyleProp.ALL })
        // What a view listens to starts with `on`
        assertEquals(emptyList(), StyleProp.ALL.keys.filter { it.startsWith("on") && it.getOrNull(2)?.isUpperCase() == true })
        // The three lists don't overlap, so a prop means one thing
        assertEquals(StyleProp.BOX.size + StyleProp.TEXT.size + StyleProp.IMAGE.size, StyleProp.ALL.size)
    }

    @Test
    fun `a color is the 32 bits of an ARGB value`() {
        assertTrue(StyleProp.COLOR.takes(WireValue.I32(0x112233)))
        assertTrue(StyleProp.COLOR.takes(WireValue.color(0xFF112233)))
        assertFalse(StyleProp.COLOR.takes(WireValue.I32(-1)))
        assertFalse(StyleProp.COLOR.takes(WireValue.I64(0x1_0000_0000)))
        assertFalse(StyleProp.COLOR.takes(WireValue.F64(1.0)))
        assertFalse(StyleProp.COLOR.takes(WireValue.Str("red")))
    }

    @Test
    fun `a number is one that the style language has`() {
        assertTrue(StyleProp.NUMBER.takes(WireValue.F64(0.5)))
        assertTrue(StyleProp.NUMBER.takes(WireValue.I32(-8)))
        assertFalse(StyleProp.NUMBER.takes(WireValue.F64(Double.NaN)))
        assertFalse(StyleProp.NUMBER.takes(WireValue.F64(Double.POSITIVE_INFINITY)))
        assertFalse(StyleProp.NUMBER.takes(WireValue.F64(1e9)))
        assertFalse(StyleProp.NUMBER.takes(WireValue.I32(Int.MAX_VALUE)))
        assertFalse(StyleProp.NUMBER.takes(WireValue.Bool(true)))
        assertTrue(StyleProp.WHOLE.takes(WireValue.I32(700)))
        assertFalse(StyleProp.WHOLE.takes(WireValue.I32(0)))
        assertFalse(StyleProp.WHOLE.takes(WireValue.F64(700.0)))
    }

    @Test
    fun `a size is a number, the whole parent or a share of it`() {
        assertTrue(StyleProp.SIZE.takes(WireValue.F64(40.0)))
        assertTrue(StyleProp.SIZE.takes(WireValue.Str("fill")))
        assertTrue(StyleProp.SIZE.takes(WireValue.Str("48.5%")))
        assertFalse(StyleProp.SIZE.takes(WireValue.Str("wide")))
        assertFalse(StyleProp.SIZE.takes(WireValue.Str("50% ")))
        assertFalse(StyleProp.SIZE.takes(WireValue.Str("")))
    }

    @Test
    fun `insets are four sides, each a number or left alone`() {
        assertTrue(StyleProp.INSETS.takes(WireValue.Rect(1f, 2f, 3f, 4f)))
        assertTrue(StyleProp.INSETS.takes(WireValue.Arr(listOf(WireValue.F64(1.0), WireValue.Null, WireValue.Null, WireValue.I32(2)))))
        assertFalse(StyleProp.INSETS.takes(WireValue.Arr(listOf(WireValue.F64(1.0), WireValue.Null))))
        assertFalse(StyleProp.INSETS.takes(WireValue.Arr(List(4) { WireValue.Str("1") })))
        assertFalse(StyleProp.INSETS.takes(WireValue.F64(4.0)))
    }

    @Test
    fun `the widths of borders are four sides, each a width or left alone`() {
        fun widths(vararg values: WireValue) = StyleProp.WIDTHS.takes(WireValue.Arr(values.toList()))
        assertTrue(widths(WireValue.I32(0), WireValue.F64(0.5), WireValue.I32(1), WireValue.F64(3.0)))
        assertFalse(widths(WireValue.I32(1), WireValue.I32(1), WireValue.I32(1)))
        assertTrue(widths(WireValue.Null, WireValue.Null, WireValue.Null, WireValue.I32(2)))
        assertFalse(widths(WireValue.I32(-1), WireValue.I32(1), WireValue.I32(1), WireValue.I32(1)))
        assertFalse(widths(WireValue.F64(Double.NaN), WireValue.I32(1), WireValue.I32(1), WireValue.I32(1)))
        assertFalse(StyleProp.WIDTHS.takes(WireValue.Rect(1f, 2f, 3f, 4f)))
        assertFalse(StyleProp.WIDTHS.takes(WireValue.I32(1)))
    }

    @Test
    fun `the other kinds take only their own values`() {
        assertTrue(StyleProp.FLAG.takes(WireValue.Bool(false)))
        assertFalse(StyleProp.FLAG.takes(WireValue.I32(1)))
        assertTrue(StyleProp.ALIGN.takes(WireValue.Str("center")))
        assertFalse(StyleProp.ALIGN.takes(WireValue.Str("middle")))
        assertTrue(StyleProp.FONT.takes(WireValue.Str("monospace")))
        assertFalse(StyleProp.FONT.takes(WireValue.Str("/system/fonts/x.ttf")))
    }
}
