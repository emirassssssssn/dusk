package app.duskcord.xposed.phoenix.discord

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertSame

class MessageBodyTest {
    private fun read(text: String) = MessageBody.read(text.toByteArray())

    private val full =
        """{"mobile_network_type":"wifi","content":"hi \"you\"","nonce":"1234567890123456789","tts":false,""" +
            """"message_reference":{"channel_id":"5","message_id":"77"},"sticker_ids":["1","2"],"flags":4,"big":12345678901234567890}"""

    @Test
    fun `reads what the scripts get of a message`() {
        val body = assertNotNull(read(full))

        assertEquals("hi \"you\"", body.content)
        assertEquals(4L, body.flags)
        assertEquals("1234567890123456789", body.nonce)
        assertEquals("77", body.replyTo)
        assertEquals(2, body.stickers)
        assertEquals(0, body.attachments)
        assertEquals(
            mapOf(
                "content" to "hi \"you\"",
                "flags" to 4.0,
                "tts" to false,
                "nonce" to "1234567890123456789",
                "replyTo" to "77",
                "stickers" to 2.0,
                "attachments" to 0.0,
            ),
            body.fields(),
        )
    }

    @Test
    fun `a new text changes only the text`() {
        val body = assertNotNull(read(full))

        val out = String(body.with("rolled 🎲 5\n\"ok\"", null))

        assertEquals(full.replace("\"hi \\\"you\\\"\"", "\"rolled 🎲 5\\n\\\"ok\\\"\""), out)
        // Reads back as the new text, with the long number untouched
        assertEquals("rolled 🎲 5\n\"ok\"", read(out)!!.content)
        assert(out.endsWith("\"big\":12345678901234567890}"))
    }

    @Test
    fun `new flags change only the flags`() {
        val body = assertNotNull(read(full))

        assertEquals(full.replace("\"flags\":4,", "\"flags\":4100,"), String(body.with(null, 4100)))
    }

    @Test
    fun `a text and flags change together`() {
        val body = assertNotNull(read("""{"flags":0,"content":"@silent hi","nonce":"1"}"""))

        assertEquals("""{"flags":4096,"content":"hi","nonce":"1"}""", String(body.with("hi", MessageBody.SILENT)))
    }

    @Test
    fun `nothing new gives the same bytes back`() {
        val bytes = full.toByteArray()
        val body = assertNotNull(MessageBody.read(bytes))

        assertSame(bytes, body.with(null, null))
        assertSame(bytes, body.with("hi \"you\"", 4))
    }

    @Test
    fun `flags come into a body that has none`() {
        val body = assertNotNull(read("""{"content":"x"}"""))
        assertEquals(0L, body.flags)

        assertEquals("""{"flags":4096,"content":"x"}""", String(body.with(null, 4096)))
    }

    @Test
    fun `a body without a text can get one`() {
        val none = assertNotNull(read("""{"content":null,"sticker_ids":["1"]}"""))
        assertNull(none.content)
        assertEquals("""{"content":"x","sticker_ids":["1"]}""", String(none.with("x", null)))

        val missing = assertNotNull(read(""" { "tts" : true } """))
        assertEquals(""" {"content":"x", "tts" : true } """, String(missing.with("x", null)))

        val empty = assertNotNull(read("{}"))
        assertEquals("""{"content":"x"}""", String(empty.with("x", null)))

        // Both at once, in a body with nothing and in one with something
        assertEquals("""{"content":"x","flags":2}""", String(assertNotNull(read("{}")).with("x", 2)))
        assertEquals("""{"content":"x","flags":2,"tts":true}""", String(assertNotNull(read("""{"tts":true}""")).with("x", 2)))
    }

    @Test
    fun `a number as nonce and null flags are read`() {
        val body = assertNotNull(read("""{"content":"x","nonce":12,"flags":null}"""))

        assertEquals("12", body.nonce)
        assertEquals(0L, body.flags)
        assertEquals("""{"content":"x","nonce":12,"flags":8}""", String(body.with(null, 8)))
    }

    @Test
    fun `what is no object of JSON is left alone`() {
        assertNull(read(""))
        assertNull(read("[1]"))
        assertNull(read("--boundary\r\nContent-Disposition: form-data"))
        assertNull(read("""{"content":"x"} trailing"""))
        assertNull(read("""{"content":"x" """))
        assertNull(MessageBody.read(ByteArray(MessageBody.MAX_BYTES + 1) { ' '.code.toByte() }))
    }
}
