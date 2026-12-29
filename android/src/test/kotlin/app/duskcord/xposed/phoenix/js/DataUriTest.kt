package app.duskcord.xposed.phoenix.js

import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class DataUriTest {
    /** The first bytes of a PNG file. */
    private val png = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)
    private val pngText = "iVBORw0KGgo="

    @Test
    fun `reads a picture that an address carries as base64`() {
        val picture = assertNotNull(DataUri.parse("data:image/png;base64,$pngText"))

        assertEquals("image/png", picture.mime)
        assertContentEquals(png, picture.bytes)
        assertEquals(".png", picture.extension)
    }

    @Test
    fun `is tolerant with base64 that a script wrote by hand`() {
        // Without the `=` at the end, with line breaks, and with capital letters in the head
        assertContentEquals(png, DataUri.parse("data:image/png;base64,iVBORw0KGgo")?.bytes)
        assertContentEquals(png, DataUri.parse("data:image/png;base64,iVBO\nRw0K\r\nGgo=")?.bytes)
        assertContentEquals(png, DataUri.parse("DATA:IMAGE/PNG;BASE64,$pngText")?.bytes)
        assertEquals("image/png", DataUri.parse("DATA:IMAGE/PNG;BASE64,$pngText")?.mime)
        assertContentEquals(png, DataUri.parse("data:image/png;charset=binary;base64,$pngText")?.bytes)
    }

    @Test
    fun `reads content that is written like a link`() {
        val picture = assertNotNull(DataUri.parse("data:image/svg+xml,%3Csvg%20a=%22b%22/%3E"))

        assertEquals("<svg a=\"b\"/>", picture.bytes.toString(Charsets.UTF_8))
        assertEquals(".svg", picture.extension)

        // Letters outside of ASCII, as themselves and as their bytes
        assertEquals("Ağ 😀", DataUri.parse("data:text/plain,Ağ 😀")?.bytes?.toString(Charsets.UTF_8))
        assertEquals("ğ", DataUri.parse("data:text/plain,%C4%9F")?.bytes?.toString(Charsets.UTF_8))
        assertEquals("", DataUri.parse("data:text/plain,")?.bytes?.toString(Charsets.UTF_8))
    }

    @Test
    fun `an address without a type holds plain text`() {
        val text = assertNotNull(DataUri.parse("data:,hello"))
        assertEquals("text/plain", text.mime)
        assertEquals("", text.extension)
        assertEquals("hello", text.bytes.toString(Charsets.UTF_8))
    }

    @Test
    fun `knows the endings of the pictures that Phoenix shows`() {
        fun ending(type: String) = DataUri.parse("data:$type;base64,$pngText")?.extension

        assertEquals(".jpg", ending("image/jpeg"))
        assertEquals(".jpg", ending("image/jpg"))
        assertEquals(".webp", ending("image/webp"))
        assertEquals(".gif", ending("image/gif"))
        assertEquals(".bmp", ending("image/bmp"))
        assertEquals("", ending("application/octet-stream"))
    }

    @Test
    fun `refuses what is no such address`() {
        assertNull(DataUri.parse("https://example.com/a.png"))
        assertNull(DataUri.parse("file:///a.png"))
        assertNull(DataUri.parse(""))
        assertNull(DataUri.parse("data:image/png;base64"), "no content")
        assertNull(DataUri.parse("data:image/png;base64,A"), "base64 that is cut off")
        assertNull(DataUri.parse("data:text/plain,100%"), "an escape that is cut off")
        assertNull(DataUri.parse("data:text/plain,%zz"), "an escape that is none")
    }
}
