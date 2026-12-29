package app.duskcord.xposed.updates

import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class UpdateFileTest {
    /** Gives [bytes] in pieces of [piece] bytes, like a slow connection does. */
    private fun reader(bytes: ByteArray, piece: Int = 7): (ByteArray, Int, Int) -> Int {
        var position = 0
        return { buffer, offset, length ->
            if (position == bytes.size) -1
            else {
                val count = minOf(piece, length, bytes.size - position)
                bytes.copyInto(buffer, offset, position, position + count)
                position += count
                count
            }
        }
    }

    @Test
    fun `takes the update file of the newest release`() {
        assertTrue(isUpdateFileUrl("https://github.com/duskcord/duskcord/releases/latest/download/update.json"))
        assertTrue(isUpdateFileUrl("https://github.com/some-one/a.fork_2/releases/latest/download/update.json"))
    }

    @Test
    fun `refuses other hosts and other ways to reach a host`() {
        assertFalse(isUpdateFileUrl("http://github.com/duskcord/duskcord/releases/latest/download/update.json"))
        assertFalse(isUpdateFileUrl("https://example.com/duskcord/duskcord/releases/latest/download/update.json"))
        assertFalse(isUpdateFileUrl("https://github.com.example.com/a/b/releases/latest/download/update.json"))
        assertFalse(isUpdateFileUrl("https://github.com:8443/a/b/releases/latest/download/update.json"))
        assertFalse(isUpdateFileUrl("https://user@github.com/a/b/releases/latest/download/update.json"))
        assertFalse(isUpdateFileUrl("https://github.com@example.com/a/b/releases/latest/download/update.json"))
        assertFalse(isUpdateFileUrl("https://GITHUB.COM/a/b/releases/latest/download/update.json"))
    }

    @Test
    fun `refuses other files`() {
        assertFalse(isUpdateFileUrl("https://github.com/a/b/releases/latest/download/duskcord.js"))
        assertFalse(isUpdateFileUrl("https://github.com/a/b/releases/download/1.0.0/update.json"))
        assertFalse(isUpdateFileUrl("https://github.com/a/b/releases/latest/download/update.json?x=1"))
        assertFalse(isUpdateFileUrl("https://github.com/a/b/releases/latest/download/update.json#x"))
        assertFalse(isUpdateFileUrl("https://github.com/a/b/c/releases/latest/download/update.json"))
        assertFalse(isUpdateFileUrl("https://github.com/a/../releases/latest/download/update.json"))
        assertFalse(isUpdateFileUrl("https://github.com/a/%2e%2e/releases/latest/download/update.json"))
        assertFalse(isUpdateFileUrl("https://github.com//b/releases/latest/download/update.json"))
        assertFalse(isUpdateFileUrl("https://github.com/-a/b/releases/latest/download/update.json"))
    }

    @Test
    fun `refuses what is no address`() {
        assertFalse(isUpdateFileUrl(""))
        assertFalse(isUpdateFileUrl("update.json"))
        assertFalse(isUpdateFileUrl("https://github.com/a/b/releases/latest/download/update.json\nHost: example.com"))
        assertFalse(isUpdateFileUrl("file:///data/data/app.duskcord/files/duskcord/preferences.json"))
    }

    @Test
    fun `reads a file that comes in pieces`() {
        val bytes = ByteArray(100) { it.toByte() }
        assertContentEquals(bytes, readCapped(max = 100, read = reader(bytes)))
        assertContentEquals(ByteArray(0), readCapped(max = 100, read = reader(ByteArray(0))))
    }

    @Test
    fun `gives up on a file over the limit`() {
        assertNull(readCapped(max = 99, read = reader(ByteArray(100))))
        assertNull(readCapped(max = 10, read = reader(ByteArray(5000), piece = 4096)))
    }

    @Test
    fun `never asks for more than one byte over the limit`() {
        var asked = 0
        readCapped(max = 10) { _, _, length ->
            asked += length
            length
        }
        assertEquals(11, asked)
    }

    @Test
    fun `tells the app what a fetch gave`() {
        assertEquals(mapOf("state" to "found", "text" to "{}"), UpdateFileResult.Found("{}").toNativeMap())
        assertEquals(mapOf("state" to "missing"), UpdateFileResult.Missing.toNativeMap())
        assertEquals(
            mapOf("state" to "failed", "reason" to "http", "status" to 503),
            UpdateFileResult.Failed(UpdateFileResult.HTTP, 503).toNativeMap(),
        )
        assertEquals(
            mapOf("state" to "failed", "reason" to "timeout", "status" to null),
            UpdateFileResult.Failed(UpdateFileResult.TIMEOUT).toNativeMap(),
        )
    }
}
