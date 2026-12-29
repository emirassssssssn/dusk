package app.duskcord.xposed.link

import java.net.InetSocketAddress
import kotlin.test.*

class LinkAddressTest {
    private fun valid(text: String): InetSocketAddress {
        val target = readLinkTarget(text)
        assertIs<LinkTarget.Valid>(target, text)
        return target.address
    }

    @Test
    fun `takes private addresses, with the default port or another`() {
        assertEquals(InetSocketAddress("192.168.1.20", 4041), valid("192.168.1.20"))
        assertEquals(InetSocketAddress("192.168.1.20", 5000), valid(" 192.168.1.20:5000 "))
        assertEquals(4041, valid("10.0.0.2").port)
        assertEquals(4041, valid("172.16.0.1").port)
        assertEquals(4041, valid("172.31.255.254").port)
        assertEquals(4041, valid("169.254.10.10").port)
        assertEquals(4041, valid("127.0.0.1").port)
    }

    @Test
    fun `takes local IPv6 addresses, in brackets with a port`() {
        assertEquals(4041, valid("fd12:3456::1").port)
        assertEquals(4100, valid("[fd12:3456::1]:4100").port)
        assertEquals(4041, valid("[::1]").port)
    }

    @Test
    fun `refuses addresses on the internet`() {
        for (text in listOf("8.8.8.8", "172.32.0.1", "100.64.0.1", "1.1.1.1:4041", "2001:db8::1", "[2606:4700::1111]:4041"))
            assertEquals(LinkTarget.NotLocal, readLinkTarget(text), text)
    }

    @Test
    fun `refuses what isn't an address in numbers`() {
        for (text in listOf(
            "", "pc.local", "localhost", "mypc:4041", "192.168.1", "192.168.1.256", "192.168.1.20:0",
            "192.168.1.20:65536", "192.168.1.20:port", "[fd00::1", "[fd00::1]4041", "0.0.0.0", "fd00::g",
        ))
            assertFalse(readLinkTarget(text) is LinkTarget.Valid, text)
        assertEquals(LinkTarget.Invalid, readLinkTarget("pc.local"))
        assertEquals(LinkTarget.Invalid, readLinkTarget("192.168.1.20:65536"))
    }
}
