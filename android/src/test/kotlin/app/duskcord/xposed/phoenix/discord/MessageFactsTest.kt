package app.duskcord.xposed.phoenix.discord

import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class MessageFactsTest {
    private val facts = MessageFacts()

    private fun list(vararg messages: String) = messages.joinToString(",", "[", "]").toByteArray()

    private fun event(kind: String, data: String) = """{"t":"$kind","s":12,"op":0,"d":$data}""".toByteArray()

    @Test
    fun `a list of messages tells who wrote each one, where, and whom it mentions`() {
        val told = MessageFactsReader.reply(
            list(
                Frames.message("900", "56", "7"),
                Frames.message("901", "56", "8", bot = true, mentions = listOf("7", "12"), everyone = true),
            ),
            facts,
        )

        assertEquals(2, told)
        val plain = facts.of(900)!!
        assertEquals(7L, plain.author)
        assertEquals(56L, plain.channel)
        assertFalse(plain.bot)
        assertFalse(plain.everyone)
        assertContentEquals(LongArray(0), plain.mentions)

        val loud = facts.of(901)!!
        assertEquals(8L, loud.author)
        assertTrue(loud.bot)
        assertTrue(loud.everyone)
        assertContentEquals(longArrayOf(7, 12), loud.mentions)
        assertEquals(2, facts.size)
    }

    @Test
    fun `what Discord told of a message stays when its row tells the author again`() {
        facts.put(900, MessageFact.by(8))
        assertEquals(8L, facts.of(900)?.author)
        assertFalse(facts.of(900)!!.full)
        val before = facts.version
        facts.put(900, MessageFact.by(8))
        assertEquals(before, facts.version, "Nothing new")

        MessageFactsReader.reply(list(Frames.message("900", "56", "7")), facts)
        assertEquals(7L, facts.of(900)?.author)
        assertTrue(facts.of(900)!!.full)

        facts.put(900, MessageFact.by(8))
        assertEquals(7L, facts.of(900)?.author)
    }

    @Test
    fun `one message is a reply too, as Discord answers a message that was sent`() {
        assertEquals(1, MessageFactsReader.reply(Frames.message("900", "56", "7").toByteArray(), facts, mine = true))

        assertEquals(7L, facts.of(900)?.author)
        assertEquals(7L, facts.me, "The user wrote the message that they sent")
    }

    @Test
    fun `a list of messages tells nothing about the user who is signed in`() {
        MessageFactsReader.reply(list(Frames.message("900", "56", "7")), facts, mine = true)

        assertEquals(0L, facts.me)
    }

    @Test
    fun `what is no list of messages tells nothing`() {
        assertEquals(-1, MessageFactsReader.reply("""{"message":"Missing Access","code":50001}""".toByteArray(), facts))
        assertEquals(-1, MessageFactsReader.reply("not json".toByteArray(), facts))
        assertEquals(-1, MessageFactsReader.reply(byteArrayOf(0x1f, 0x8b.toByte(), 8, 0), facts), "A packed reply")
        assertEquals(-1, MessageFactsReader.reply(ByteArray(0), facts))
        assertEquals(-1, MessageFactsReader.reply("""[{"id":"900","channel_id":"56","author":{"id":"7""".toByteArray(), facts), "A reply that was cut")
        assertEquals(0, MessageFactsReader.reply("[]".toByteArray(), facts))
        assertEquals(0, MessageFactsReader.reply("""[1,"two",null,{"id":"900"}]""".toByteArray(), facts))

        assertEquals(0, facts.size)
    }

    @Test
    fun `ids that are no ids are left out`() {
        assertEquals(0L, MessageFactsReader.id(null))
        assertEquals(0L, MessageFactsReader.id(""))
        assertEquals(0L, MessageFactsReader.id("12a"))
        assertEquals(0L, MessageFactsReader.id("-5"))
        assertEquals(0L, MessageFactsReader.id("12345678901234567890"), "Twenty digits are no id of Discord")
        assertEquals(1234567890123456789L, MessageFactsReader.id("1234567890123456789"))

        MessageFactsReader.reply(list("""{"id":900,"channel_id":"56","author":{"id":"7"}}"""), facts)
        MessageFactsReader.reply(list("""{"id":"900","channel_id":"56","author":"7"}"""), facts)
        assertEquals(0, facts.size)
    }

    @Test
    fun `the gateway tells of a new and of an edited message`() {
        assertTrue(MessageFactsReader.event(event("MESSAGE_CREATE", Frames.message("77", "5", "9", guild = "400")), facts))
        assertEquals(9L, facts.of(77)?.author)
        assertEquals(400L, facts.guildOf(5))

        // The edit mentions someone now
        assertTrue(MessageFactsReader.event(event("MESSAGE_UPDATE", Frames.message("77", "5", "9", mentions = listOf("3"))), facts))
        assertContentEquals(longArrayOf(3), facts.of(77)!!.mentions)
    }

    @Test
    fun `an edit without an author keeps what is known`() {
        MessageFactsReader.event(event("MESSAGE_CREATE", Frames.message("77", "5", "9", bot = true)), facts)

        // Discord sends this when the preview of a link is ready
        assertFalse(MessageFactsReader.event(event("MESSAGE_UPDATE", """{"id":"77","channel_id":"5","embeds":[{"type":"link"}]}"""), facts))

        assertTrue(facts.of(77)!!.bot)
    }

    @Test
    fun `the version counts what is new and nothing else`() {
        val news = ArrayList<Int>()
        facts.onNews = { news += facts.version }

        MessageFactsReader.reply(list(Frames.message("900", "56", "7")), facts)
        assertEquals(listOf(1), news)

        // The same message again, as Phoenix loads a chat more than once
        MessageFactsReader.reply(list(Frames.message("900", "56", "7")), facts)
        assertEquals(1, facts.version)

        MessageFactsReader.reply(list(Frames.message("900", "56", "7", mentions = listOf("4"))), facts)
        facts.signedIn(7)
        facts.signedIn(7)
        facts.signedIn(0)
        facts.place(56, 400)
        facts.place(56, 400)
        assertEquals(listOf(1, 2, 3, 4), news)
    }

    @Test
    fun `a channel keeps its server once one told it`() {
        facts.place(56, 0)
        assertEquals(0L, facts.guildOf(56))

        facts.place(56, 400)
        assertEquals(400L, facts.guildOf(56))

        facts.place(56, 0)
        assertEquals(400L, facts.guildOf(56), "A reply names no server, which says nothing against the one that is known")
        assertNull(facts.guildOf(57))
    }

    @Test
    fun `the oldest messages go when the table is full`() {
        val small = MessageFacts(limit = 3)
        for (id in 1L..3L) small.put(id, MessageFact(7, 56, false, false, LongArray(0)))
        // Asked for, so it is no longer the oldest
        small.of(1)

        small.put(4, MessageFact(7, 56, false, false, LongArray(0)))

        assertEquals(3, small.size)
        assertNull(small.of(2))
        assertEquals(7L, small.of(1)?.author)
        assertEquals(7L, small.of(4)?.author)
    }

    @Test
    fun `the gateway's first message tells the user and the server of each channel`() {
        val ready = Ready(
            user = mapOf("id" to "7", "username" to "dusk"),
            guilds = listOf(mapOf("id" to "400", "name" to "Home")),
            channels = listOf(
                mapOf("id" to "5", "type" to 0.0, "name" to "general", "guild_id" to "400"),
                mapOf("id" to "6", "type" to 1.0, "name" to null, "guild_id" to null),
                mapOf("id" to "no id", "guild_id" to "400"),
            ),
        )

        MessageFactsReader.ready(ready, facts)

        assertEquals(7L, facts.me)
        assertEquals(400L, facts.guildOf(5))
        assertEquals(0L, facts.guildOf(6))
    }

    @Test
    fun `who wrote a message and whom it mentions depend on the user who is signed in`() {
        val own = MessageFact(7, 56, false, false, longArrayOf(9))
        val other = MessageFact(8, 56, false, false, longArrayOf(7))
        val loud = MessageFact(8, 56, false, true, LongArray(0))

        // Before anything told the user
        assertFalse(facts.wrote(own))
        assertFalse(facts.mentions(other))
        assertTrue(facts.mentions(loud), "Everyone is mentioned, whoever is signed in")

        facts.signedIn(7)

        assertTrue(facts.wrote(own))
        assertFalse(facts.wrote(other))
        assertTrue(facts.mentions(other))
        assertFalse(facts.mentions(own))
    }

    @Test
    fun `nothing that a person wrote is kept`() {
        MessageFactsReader.reply(list(Frames.message("900", "56", "7", mentions = listOf("3"))), facts)

        // A fact is numbers and truth values. No member of it can hold a text.
        val fields = MessageFact::class.java.declaredFields.filter { !java.lang.reflect.Modifier.isStatic(it.modifiers) }
        assertEquals(
            setOf("long", "boolean", "long[]"),
            fields.map { it.type.simpleName }.toSet(),
        )
    }
}
