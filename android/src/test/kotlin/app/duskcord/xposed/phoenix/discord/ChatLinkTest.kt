package app.duskcord.xposed.phoenix.discord

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

internal class ChatLinkTest {
    @Test
    fun `a link names the server, the channel and the message`() {
        assertEquals("https://discord.com/channels/10/100/1000", ChatLink.of("10", "100", "1000"))
        assertEquals("https://discord.com/channels/10/100", ChatLink.of("10", "100", null))
        assertEquals("https://discord.com/channels/10", ChatLink.of("10", null, null))
    }

    @Test
    fun `a chat outside every server has no id of one`() {
        assertEquals("https://discord.com/channels/@me/100/1000", ChatLink.of(null, "100", "1000"))
        assertEquals("https://discord.com/channels/@me/100", ChatLink.of(null, "100", null))
        assertEquals("https://discord.com/channels/@me", ChatLink.of(null, null, null))
    }

    @Test
    fun `what is no id makes no link`() {
        for (other in listOf("", "@me", "10/20", "10?x=1", "../x", "1 ", "-1", "١٢٣", "1".repeat(21), 10, 10.0, true, listOf("10"))) {
            assertNull(ChatLink.of(other, "100", "1000"), "$other")
            assertNull(ChatLink.of("10", other, "1000"), "$other")
            assertNull(ChatLink.of("10", "100", other), "$other")
        }
        assertNull(ChatLink.of("10", null, "1000"), "A message is in a channel")
    }
}
