package app.duskcord.xposed.phoenix.discord

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class JsonScanTest {
    private fun scan(text: String) = JsonScan(text.toByteArray())

    @Test
    fun `reads a text with its escapes`() {
        assertEquals("a\"b\\c\n\t/é😀", scan(""" "a\"b\\c\n\t\/é\ud83d\ude00" """).string())
        assertEquals("plain ğüş", scan("\"plain ğüş\"").string())
    }

    @Test
    fun `passes values of every kind`() {
        val scan = scan("""[1, -2.5e3, true, null, "x]\"", {"a": [1, {"b": "}"}]}, []]""")
        var items = 0
        scan.items {
            scan.skip()
            items++
        }
        assertEquals(7, items)
        assertEquals(-1, scan.peek())
    }

    @Test
    fun `gives the members of an object in order`() {
        val scan = scan("""{ "a" : 1 , "b" : "two", "c": {"d": [3]} }""")
        val seen = ArrayList<String>()
        scan.members { name ->
            seen += when (name) {
                "a" -> "a=" + scan.plain()
                "b" -> "b=" + scan.string()
                else -> name + "=" + scan.textFrom(scan.skip())
            }
        }
        assertEquals(listOf("a=1", "b=two", """c={"d": [3]}"""), seen)
    }

    @Test
    fun `an empty object and an empty list have nothing`() {
        var calls = 0
        scan("{}").members { calls++ }
        scan("[ ]").items { calls++ }
        assertEquals(0, calls)
    }

    @Test
    fun `tells what kind the next value is`() {
        assertTrue(scan("  \"x\"").atString)
        assertTrue(scan("\n{}").atObject)
        assertTrue(scan("[]").atArray)
        assertFalse(scan("1").atString)
    }

    @Test
    fun `gives a text or nothing`() {
        assertEquals("x", scan("\"x\"").stringOrNull())
        assertEquals(null, scan("null").stringOrNull())
        assertEquals(null, scan("12").stringOrNull())
    }

    @Test
    fun `broken JSON fails and never runs past the bytes`() {
        for (broken in listOf("\"no end", "{\"a\" 1}", "{\"a\":1 \"b\":2}", "[1,", "{\"a\":{", "\"\\", "\"\\u12\"", "", "{\"a\":}")) {
            assertFailsWith<JsonShapeException>(broken) {
                val scan = scan(broken)
                when {
                    scan.atObject -> scan.members { scan.skip() }
                    scan.atArray -> scan.items { scan.skip() }
                    scan.atString -> scan.string()
                    else -> scan.skip()
                }
            }
        }
    }

    @Test
    fun `writes a text that reads back the same`() {
        for (text in listOf("", "plain", "quote \" and \\ slash", "line\nbreak\ttab\r", "\u0001\u001f", "ğüşİ 😀", "\u2028x\u2029")) {
            val quoted = JsonScan.quote(text)
            assertEquals(text, scan(quoted).string(), quoted)
        }
        assertEquals("\"a\\\"b\"", JsonScan.quote("a\"b"))
    }
}
