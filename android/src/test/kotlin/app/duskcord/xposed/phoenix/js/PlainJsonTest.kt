package app.duskcord.xposed.phoenix.js

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PlainJsonTest {
    @Test
    fun `reads the values that React Native gives a bridge method`() {
        val value = PlainJson.parse(""" { "name": "Ana", "count": 3, "ratio": -2.5e1, "on": true, "off": false, "none": null,
            "list": [1, "two", [], {}], "inner": { "deep": [ { "x": 1 } ] } } """)

        assertEquals(
            mapOf(
                "name" to "Ana", "count" to 3.0, "ratio" to -25.0, "on" to true, "off" to false, "none" to null,
                "list" to listOf(1.0, "two", emptyList<Any?>(), emptyMap<String, Any?>()),
                "inner" to mapOf("deep" to listOf(mapOf("x" to 1.0))),
            ),
            value,
        )
        // Every number is a Double, as from React Native
        assertTrue((value as Map<*, *>)["count"] is Double)
    }

    @Test
    fun `reads single values`() {
        assertEquals("text", PlainJson.parse("\"text\""))
        assertEquals(0.0, PlainJson.parse("0"))
        assertEquals(-0.5, PlainJson.parse(" -0.5 "))
        assertEquals(true, PlainJson.parse("true"))
        assertNull(PlainJson.parse("null"))
        assertEquals(emptyList<Any?>(), PlainJson.parse("[]"))
        assertEquals(emptyMap<String, Any?>(), PlainJson.parse("{ }"))
    }

    @Test
    fun `reads the escapes of a text`() {
        assertEquals("a\"b\\c/d\ne\rf\tg\bh\u000ci", PlainJson.parse(""""a\"b\\c\/d\ne\rf\tg\bh\fi""""))
        assertEquals("Ağ \u2028", PlainJson.parse(""""A\u011f \u2028""""))
        // A smiley is two units, written as two escapes or as itself
        assertEquals("\uD83D\uDE00", PlainJson.parse(""""\ud83d\ude00""""))
        assertEquals("\uD83D\uDE00", PlainJson.parse("\"\uD83D\uDE00\""))
    }

    @Test
    fun `keeps the order of an object's names`() {
        val value = PlainJson.parse("""{"z":1,"a":2,"m":3}""") as Map<*, *>
        assertEquals(listOf("z", "a", "m"), value.keys.toList())
    }

    @Test
    fun `refuses what is no JSON`() {
        val wrong = listOf(
            "", "  ", "{", "[", "[1,", "[1 2]", "{\"a\"}", "{\"a\":}", "{a:1}", "{\"a\":1,}", "[1,]", "\"open", "\"bad \\x\"",
            "\"short \\u12\"", "\"no hex \\uZZZZ\"", "tru", "nul", "1 2", "[] []", "-", "1-2", "+1", "'single'", "undefined",
        )
        for (text in wrong) assertFailsWith<JsonException>("for $text") { PlainJson.parse(text) }
    }

    @Test
    fun `refuses a text that nests too deep, in place of using up the stack`() {
        assertEquals(1, (PlainJson.parse("[".repeat(100) + "]".repeat(100)) as List<*>).size)
        assertFailsWith<JsonException> { PlainJson.parse("[".repeat(100_000) + "]".repeat(100_000)) }
        assertFailsWith<JsonException> { PlainJson.parse("{\"a\":".repeat(100_000) + "1" + "}".repeat(100_000)) }
    }

    @Test
    fun `writes values as JS writes them`() {
        assertEquals("null", PlainJson.write(null))
        assertEquals("null", PlainJson.write(Unit))
        assertEquals("true", PlainJson.write(true))
        assertEquals("3", PlainJson.write(3))
        assertEquals("3", PlainJson.write(3.0))
        assertEquals("-7", PlainJson.write(-7L))
        assertEquals("2.5", PlainJson.write(2.5))
        assertEquals("0.5", PlainJson.write(0.5f))
        assertEquals("4294967295", PlainJson.write(4294967295.0))
        // JSON has neither
        assertEquals("null", PlainJson.write(Double.NaN))
        assertEquals("null", PlainJson.write(Double.POSITIVE_INFINITY))
        assertEquals("\"NAME\"", PlainJson.write(JsonTestKind.NAME))
        assertEquals("\"x\"", PlainJson.write('x'))
    }

    @Test
    fun `writes lists, arrays and maps`() {
        assertEquals("""[1,"two",null,[true]]""", PlainJson.write(listOf(1, "two", null, listOf(true))))
        assertEquals("""[1,2]""", PlainJson.write(intArrayOf(1, 2)))
        assertEquals("""["a",null]""", PlainJson.write(arrayOf("a", null)))
        assertEquals("""[1.5,2]""", PlainJson.write(doubleArrayOf(1.5, 2.0)))
        assertEquals("""{"a":1,"b":{"c":[]}}""", PlainJson.write(linkedMapOf("a" to 1, "b" to mapOf("c" to emptyList<Any?>()))))
        // A name that is no text is written as one
        assertEquals("""{"1":"one"}""", PlainJson.write(mapOf(1 to "one")))
    }

    @Test
    fun `escapes what a text of JSON can't hold as it is`() {
        assertEquals(""""a\"b\\c\nd\re\tf"""", PlainJson.write("a\"b\\c\nd\re\tf"))
        assertEquals(""""\u0000\u001f"""", PlainJson.write("\u0000\u001f"))
        // JS takes these two for the end of a line inside a script
        assertEquals(""""\u2028\u2029"""", PlainJson.write("\u2028\u2029"))
        assertEquals("\"Ağ \uD83D\uDE00\"", PlainJson.write("Ağ \uD83D\uDE00"))
    }

    @Test
    fun `refuses to write a value that nests too deep`() {
        var value: Any = emptyList<Any?>()
        repeat(300) { value = listOf(value) }
        assertFailsWith<JsonException> { PlainJson.write(value) }
    }

    @Test
    fun `what it writes reads back the same`() {
        val value = mapOf(
            "text" to "line\nbreak \"quoted\" \\ \u0001 \u2028 Ağ \uD83D\uDE00 \uD83D",
            "numbers" to listOf(0.0, -1.0, 1.5, 1e21, 1e-7, 123456789012.0),
            "nested" to mapOf("list" to listOf(null, true, false, mapOf("deep" to emptyList<Any?>()))),
        )
        assertEquals(value, PlainJson.parse(PlainJson.write(value)))
    }

    private enum class JsonTestKind { NAME }
}
