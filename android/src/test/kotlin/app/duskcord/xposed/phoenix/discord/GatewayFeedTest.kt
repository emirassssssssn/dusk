package app.duskcord.xposed.phoenix.discord

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class GatewayFeedTest {
    private val passed = ArrayList<Pair<String, String>>()
    private val waits = ArrayList<Int>()
    private val readies = ArrayList<Ready>()
    private val lines = ArrayList<String>()
    private var reachable = true

    private val feed = GatewayFeed(
        toScripts = { kind, text, number ->
            if (reachable) {
                passed += kind to text
                waits += number
            }
            reachable
        },
        ready = { readies += it },
        work = { it() },
        info = { lines += it },
    ).apply { on = true }

    private fun message(kind: String, data: String) = """{"t":"$kind","s":12,"op":0,"d":$data}"""

    private val mail = listOf("someone", "@", "example", ".com").joinToString("")

    private val ready = message(
        "READY",
        """{"v":9,"user":{"id":"1","username":"dusk","global_name":"Dusk","discriminator":"0","avatar":null,"bot":false,
            "email":"$mail","phone":"+900000","mfa_enabled":true},
            "sessions":[{"session_id":"abc"},{"session_id":"def","status":"online","client_info":{"client":"desktop"}}],"session_id":"abc","analytics_token":"tok","auth_session_id_hash":"hash",
            "user_settings_proto":"AAAA","relationships":[{"id":"9","type":1}],
            "guilds":[
              {"id":"10","properties":{"name":"Home","icon":null},"member_count":42,
               "channels":[{"id":"100","type":0,"name":"general","topic":"private topic"},{"id":"101","type":2,"name":"voice"}],
               "threads":[{"id":"900","type":11,"name":"help","parent_id":"100","member":{"user_id":"1","flags":1}}]},
              {"id":"11","name":"Old shape","channels":[{"id":"110","type":0,"name":"chat"}]},
              {"unavailable":true}
            ],
            "private_channels":[{"id":"200","type":1,"recipient_ids":["9"]},{"id":"201","type":3,"name":"group"}]}""",
    )

    @Test
    fun `a message that waits goes to the scripts with its number`() {
        assertTrue(feed.take(message("MESSAGE_DELETE", "{}").toByteArray(), waits = 4))
        assertTrue(feed.take(message("MESSAGE_DELETE", "{}").toByteArray()))

        assertEquals(listOf(4, 0), waits)
    }

    @Test
    fun `messages about messages and the first message are noted whether scripts ask or not`() {
        val noted = ArrayList<String>()
        val learned = ArrayList<Ready>()
        val quiet = GatewayFeed(
            toScripts = { _, _, _ -> error("Nobody asked") },
            ready = { error("Nobody asked") },
            work = { it() },
            info = { lines += it },
            noted = { kind, body -> noted += kind + " " + String(body) },
            learned = { learned += it },
        ).apply { watching = true }

        val created = message("MESSAGE_CREATE", """{"id":"5"}""")
        assertFalse(quiet.take(created.toByteArray()))
        assertFalse(quiet.take(message("MESSAGE_UPDATE", """{"id":"5"}""").toByteArray()))
        assertFalse(quiet.take(message("MESSAGE_DELETE", """{"id":"5"}""").toByteArray()))
        assertFalse(quiet.take(message("TYPING_START", "{}").toByteArray()))
        assertFalse(quiet.take(message("VOICE_STATE_UPDATE", "{}").toByteArray()))
        assertTrue(quiet.take(ready.toByteArray()))

        assertEquals(
            listOf(
                "MESSAGE_CREATE $created",
                "MESSAGE_UPDATE " + message("MESSAGE_UPDATE", """{"id":"5"}"""),
                "VOICE_STATE_UPDATE " + message("VOICE_STATE_UPDATE", "{}"),
            ),
            noted,
        )
        assertEquals("1", learned.single().user?.get("id"))

        // A message that is far too big for a message is passed by
        val big = message("MESSAGE_CREATE", """{"content":"${"x".repeat(GatewayFeed.MAX_BYTES)}"}""")
        quiet.take(big.toByteArray())
        assertEquals(3, noted.size)
    }

    @Test
    fun `finds the kind at the start of a message`() {
        assertEquals("MESSAGE_CREATE", GatewayFeed.kindOf(message("MESSAGE_CREATE", "{}").toByteArray()))
        assertEquals("READY", GatewayFeed.kindOf(ready.toByteArray()))
        assertEquals("GUILD_MEMBER_LIST_UPDATE", GatewayFeed.kindOf(message("GUILD_MEMBER_LIST_UPDATE", "{}").toByteArray()))
    }

    @Test
    fun `finds a kind that stands last`() {
        val long = "x".repeat(500)
        assertEquals("MESSAGE_DELETE", GatewayFeed.kindOf("""{"op":0,"d":{"content":"$long"},"s":3,"t":"MESSAGE_DELETE"}""".toByteArray()))
    }

    @Test
    fun `a message without a kind has none`() {
        assertNull(GatewayFeed.kindOf("""{"t":null,"s":null,"op":11,"d":null}""".toByteArray()))
        assertNull(GatewayFeed.kindOf("""{"op":10,"d":{"heartbeat_interval":41250}}""".toByteArray()))
        assertNull(GatewayFeed.kindOf("not json at all, but long enough".toByteArray()))
        assertNull(GatewayFeed.kindOf("{}".toByteArray()))
        assertNull(GatewayFeed.kindOf(ByteArray(0)))
    }

    @Test
    fun `a text of the user can't pass as a kind`() {
        // Inside a text, a quote always has a backslash before it
        val body = """{"op":0,"d":{"content":"\"t\":\"READY\""},"s":3}"""
        assertNull(GatewayFeed.kindOf(body.toByteArray()))
    }

    @Test
    fun `messages about messages go to the scripts as they are`() {
        val created = message("MESSAGE_CREATE", """{"id":"5","channel_id":"100","content":"hi","author":{"id":"2"}}""")

        assertTrue(feed.take(created.toByteArray()))
        assertTrue(feed.take(message("MESSAGE_DELETE", """{"id":"5","channel_id":"100"}""").toByteArray()))

        assertEquals(listOf("MESSAGE_CREATE", "MESSAGE_DELETE"), passed.map { it.first })
        assertEquals(created, passed[0].second)
        assertEquals(2, feed.passed)
    }

    @Test
    fun `other kinds go by`() {
        for (kind in listOf("PRESENCE_UPDATE", "TYPING_START", "VOICE_STATE_UPDATE", "READY_SUPPLEMENTAL", "SESSIONS_REPLACE", "USER_SETTINGS_PROTO_UPDATE")) {
            assertFalse(feed.take(message(kind, """{"x":1}""").toByteArray()), kind)
        }
        assertTrue(passed.isEmpty())
        assertTrue(readies.isEmpty())
    }

    @Test
    fun `who is online is read away from the gateway's thread, however long the message is`() {
        val seen = ArrayList<Pair<String, Int>>()
        val later = ArrayList<() -> Unit>()
        val quiet = GatewayFeed(
            toScripts = { _, _, _ -> error("Nobody asked") },
            ready = { error("Nobody asked") },
            work = { later += it },
            info = {},
            seen = { kind, body -> seen += kind to String(body).trimEnd('\u0000').length },
        ).apply { watching = true }
        val long = message("READY_SUPPLEMENTAL", """{"x":"${"x".repeat(GatewayFeed.MAX_BYTES)}"}""").toByteArray()
        val size = long.size

        assertFalse(quiet.take(long))
        assertFalse(quiet.take(message("PRESENCE_UPDATE", "{}").toByteArray()))
        // The array belongs to Phoenix again
        long.fill(0)
        assertEquals(emptyList(), seen)
        later.forEach { it() }
        assertEquals(listOf("READY_SUPPLEMENTAL" to size, "PRESENCE_UPDATE" to message("PRESENCE_UPDATE", "{}").length), seen)
    }

    @Test
    fun `nothing is taken while no scripts run, or when they can't be reached`() {
        feed.on = false
        assertFalse(feed.take(message("MESSAGE_CREATE", "{}").toByteArray()))
        assertFalse(feed.take(ready.toByteArray()))

        feed.on = true
        reachable = false
        assertFalse(feed.take(message("MESSAGE_CREATE", "{}").toByteArray()))
        assertEquals(0, feed.passed)
    }

    @Test
    fun `a message that is too big for one about a message goes by`() {
        val big = message("MESSAGE_CREATE", """{"content":"${"x".repeat(GatewayFeed.MAX_BYTES)}"}""")

        assertFalse(feed.take(big.toByteArray()))
    }

    @Test
    fun `the first message gives the user, the servers and the channels, and nothing else of the account`() {
        assertTrue(feed.take(ready.toByteArray()))

        val read = readies.single()
        assertEquals(
            mapOf("id" to "1", "username" to "dusk", "global_name" to "Dusk", "discriminator" to "0", "avatar" to null, "bot" to false),
            read.user,
        )
        assertEquals(
            listOf(
                mapOf("id" to "10", "name" to "Home", "member_count" to 42.0),
                mapOf("id" to "11", "name" to "Old shape", "member_count" to null),
            ),
            read.guilds,
        )
        assertEquals(
            listOf(
                mapOf("id" to "200", "type" to 1.0, "name" to null, "guild_id" to null),
                mapOf("id" to "201", "type" to 3.0, "name" to "group", "guild_id" to null),
                mapOf("id" to "100", "type" to 0.0, "name" to "general", "guild_id" to "10"),
                mapOf("id" to "101", "type" to 2.0, "name" to "voice", "guild_id" to "10"),
                mapOf("id" to "110", "type" to 0.0, "name" to "chat", "guild_id" to "11"),
                mapOf("id" to "900", "type" to 11.0, "name" to "help", "guild_id" to "10"),
            ).sortedBy { it["id"] as String },
            read.channels.sortedBy { it["id"] as String },
        )

        val all = (listOf(read.user) + read.guilds + read.channels).toString()
        for (private in listOf(mail, "+900000", "abc", "tok", "hash", "AAAA", "private topic", "mfa", "user_id")) {
            assertFalse(private in all, private)
        }
        assertEquals("abc", read.session, "Only for OwnVoice")
        assertEquals(listOf("desktop" to "online"), read.devices)
    }

    @Test
    fun `the array of the first message can change after it was taken`() {
        var later: (() -> Unit)? = null
        val slow = GatewayFeed({ _, _, _ -> true }, { readies += it }, { later = it }, {}).apply { on = true }
        val bytes = ready.toByteArray()

        slow.take(bytes)
        bytes.fill(0)
        assertNotNull(later)()

        assertEquals("1", readies.single().user?.get("id"))
    }

    @Test
    fun `the first message waits for scripts that run later, and they get it once`() {
        feed.on = false
        feed.watching = true

        assertTrue(feed.take(ready.toByteArray()))
        assertFalse(feed.take(message("MESSAGE_CREATE", "{}").toByteArray()))
        assertTrue(readies.isEmpty())
        assertTrue(passed.isEmpty())

        feed.on = true
        assertEquals("1", readies.single().user?.get("id"))

        feed.on = false
        feed.on = true
        assertEquals(1, readies.size)
    }

    @Test
    fun `a first message of another shape gives what it has`() {
        assertNull(ReadyReader.read(message("READY", "null").toByteArray()))
        assertNull(ReadyReader.read(message("RESUMED", "{}").toByteArray()))
        assertNull(ReadyReader.read("""{"t":"READY","d":{"user":{"id":"1"}""".toByteArray()))

        val bare = assertNotNull(ReadyReader.read(message("READY", """{"user":{"username":"no id"},"guilds":{},"private_channels":null}""").toByteArray()))
        assertNull(bare.user)
        assertTrue(bare.guilds.isEmpty())
        assertTrue(bare.channels.isEmpty())
    }

    @Test
    fun `the log lines hold counts and no names`() {
        feed.take(message("MESSAGE_CREATE", """{"content":"secret words"}""").toByteArray())
        feed.take(ready.toByteArray())

        val all = lines.joinToString("\n")
        assertTrue("2 servers and 6 channels" in all, all)
        for (private in listOf("secret words", "dusk", "Home", "general", mail)) assertFalse(private in all, private)
    }
}
