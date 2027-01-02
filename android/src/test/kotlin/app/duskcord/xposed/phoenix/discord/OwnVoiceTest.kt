package app.duskcord.xposed.phoenix.discord

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse

class OwnVoiceTest {
    private val lines = ArrayList<String>()
    private val told = ArrayList<String?>()
    private val voice = OwnVoice({ lines += it }, { told += it })

    private fun began(session: String? = "mine", user: String = "1") = voice.began(Ready(mapOf("id" to user), emptyList(), emptyList(), session))

    private fun state(channel: String?, user: String = "1", session: String = "mine") = voice.changed(
        """{"t":"VOICE_STATE_UPDATE","s":9,"op":0,"d":{"member":{"user":{"id":"$user"},"roles":["5"]},"user_id":"$user",
            "session_id":"$session","self_mute":false,"guild_id":"10","channel_id":${channel?.let { "\"$it\"" }}}}""".toByteArray(),
    )

    @Test
    fun `tells when this device joins, changes and leaves a voice channel`() {
        began()
        state("101")
        // Muted, which changes no channel
        state("101")
        state("102")
        state(null)
        state(null)

        assertEquals(listOf("101", "102", null), told)
    }

    @Test
    fun `other people and other devices of the user are none of this one`() {
        began()
        state("101", user = "2")
        state("101", session = "computer")
        state(null, session = "computer")
        assertEquals(emptyList(), told)

        state("101")
        state("103", user = "2")
        state(null, session = "computer")
        assertEquals(listOf<String?>("101"), told)
    }

    @Test
    fun `this device is out when the user joins with another one`() {
        began()
        state("101")
        state("101", session = "computer")
        state(null, session = "mine")

        assertEquals(listOf("101", null), told)
    }

    @Test
    fun `a new session starts outside voice, and the same one stays in it`() {
        began()
        state("101")
        began()
        assertEquals(listOf<String?>("101"), told)

        began("next")
        assertEquals(listOf("101", null), told)
        state("101")
        assertEquals(2, told.size)
        state("101", session = "next")
        assertEquals(listOf("101", null, "101"), told)
    }

    @Test
    fun `nothing is told before the first message of a connection, or without its session`() {
        state("101")
        began(session = null)
        state("101")

        assertEquals(emptyList(), told)
    }

    @Test
    fun `scripts that start later hear of the channel`() {
        began()
        voice.again()
        state("101")
        voice.again()

        assertEquals(listOf<String?>("101", "101"), told)
    }

    @Test
    fun `a message of another shape changes nothing, and the log names nobody`() {
        began()
        for (text in listOf("", "[]", """{"t":"VOICE_STATE_UPDATE","d":null}""", """{"d":{"user_id":"1","session_id":"mine","channel_id":"10""")) {
            voice.changed(text.toByteArray())
        }
        assertEquals(emptyList(), told)

        state("101")
        assertEquals(1, lines.size)
        assertFalse(lines.any { "101" in it || "mine" in it })
    }
}
