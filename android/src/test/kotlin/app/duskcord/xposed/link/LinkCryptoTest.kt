package app.duskcord.xposed.link

import javax.crypto.AEADBadTagException
import kotlin.test.*

/** The same values as `bundle/scripts/link/protocol.test.ts`, so that the phone and the computer stay in step. */
class LinkCryptoTest {
    private fun range(from: Int) = ByteArray(16) { (from + it).toByte() }

    private fun ByteArray.hex() = joinToString("") { "%02x".format(it) }

    private val keys by lazy { LinkCrypto.deriveKeys("K7QM2XR9HT4P", range(0), range(16), range(32)) }

    private val welcome = "gzfOksH+SFBiNQtS7wlJV42mYBYh7DrOXzF7UJkH+e8gYeAHhdp9Ja+GiBn94dn7"
    private val ping = "2jFq2kwHkDYwcwMGZOS5CptWdXE21RRxPDzjcerqpQ=="
    private val phonePing = "TslpiTaq6r4DcLZCFAcbaOSledYW5m8voKqjP7QzzQ=="

    @Test
    fun `keys match the computer's`() {
        assertEquals("7420275c698b015d1a6515f4d8e1fa7e418a04df168ac282247916d1ebd48889", keys.computerProof.hex())
        assertEquals("e10f39cfb840aecaba7d4301e71fe95bc7b8c1dc534d3d4e614e5da9a1093ae8", keys.phoneProof.hex())
        assertEquals("22f87dc8e83613c46cc9b2ae96fb92e38bbbac73436fd1e83a427b02842e61c0", keys.toPhone.hex())
        assertEquals("2dd66673608aaf641ea699896caf3c0f522390fd798ffd89f0ce7751c6846a41", keys.toComputer.hex())
    }

    @Test
    fun `frames of the computer open in order`() {
        val opener = FrameOpener(keys.toPhone)
        assertEquals("""{"type":"welcome","name":"desk"}""", opener.open(welcome))
        assertEquals("""{"type":"ping"}""", opener.open(ping))
    }

    @Test
    fun `frames of the phone match the computer's`() {
        assertEquals(phonePing, FrameSealer(keys.toComputer).seal("""{"type":"ping"}"""))
    }

    @Test
    fun `frames never open out of order, twice, changed or with the other key`() {
        assertFailsWith<AEADBadTagException> { FrameOpener(keys.toPhone).open(ping) }

        val twice = FrameOpener(keys.toPhone)
        twice.open(welcome)
        assertFailsWith<AEADBadTagException> { twice.open(welcome) }

        val bytes = LinkCrypto.decode(welcome, 48)!!
        bytes[3] = (bytes[3].toInt() xor 1).toByte()
        assertFailsWith<AEADBadTagException> { FrameOpener(keys.toPhone).open(LinkCrypto.encode(bytes)) }

        assertFailsWith<AEADBadTagException> { FrameOpener(keys.toComputer).open(welcome) }
    }

    @Test
    fun `a frame that fails keeps the count`() {
        val opener = FrameOpener(keys.toPhone)
        assertFails { opener.open(ping) }
        assertEquals("""{"type":"welcome","name":"desk"}""", opener.open(welcome))
    }

    @Test
    fun `pbkdf2 matches the published values`() {
        // RFC 7914, section 11
        val result = LinkCrypto.pbkdf2("passwd".toByteArray(), "salt".toByteArray(), 1)
        assertEquals("55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc", result.hex())
    }

    @Test
    fun `codes can be typed in small letters, with dashes, spaces and letters that look alike`() {
        assertEquals("K7QM2XR9HT4P", LinkCrypto.normalizeCode("k7qm-2xr9-ht4p"))
        assertEquals("K7QM2XR9HT4P", LinkCrypto.normalizeCode(" K7QM 2XR9 HT4P "))
        assertEquals("001100000000", LinkCrypto.normalizeCode("O0IL-0000-0000"))
    }

    @Test
    fun `nothing else is a code`() {
        assertNull(LinkCrypto.normalizeCode("K7QM-2XR9"))
        assertNull(LinkCrypto.normalizeCode("K7QM-2XR9-HT4PX"))
        assertNull(LinkCrypto.normalizeCode("K7QM-2XR9-HT4U"))
        assertNull(LinkCrypto.normalizeCode(""))
    }

    @Test
    fun `decode takes base 64 of the right length only`() {
        val text = LinkCrypto.encode(range(0))
        assertContentEquals(range(0), LinkCrypto.decode(text, 16))
        assertNull(LinkCrypto.decode(text, 32))
        assertNull(LinkCrypto.decode("not base 64!", 16))
        assertNull(LinkCrypto.decode(null, 16))
    }
}
