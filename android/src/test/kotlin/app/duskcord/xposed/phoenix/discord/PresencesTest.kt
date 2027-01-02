package app.duskcord.xposed.phoenix.discord

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull

class PresencesTest {
    private val changes = ArrayList<List<String>>()
    private val presences = Presences { changes += it }

    private fun read(kind: String, data: String) = presences.read(kind, """{"t":"$kind","s":4,"op":0,"d":$data}""".toByteArray())

    private fun online(status: String, vararg devices: Pair<String, String>) = mapOf("status" to status, "devices" to devices.toMap())

    @Test
    fun `reads who is online from the message after the first one`() {
        read(
            "READY_SUPPLEMENTAL",
            """{"merged_presences":{
                "friends":[{"user_id":"2","status":"online","client_status":{"desktop":"idle","mobile":"online"},
                            "activities":[{"name":"a private game","state":"with a friend"}]}],
                "guilds":[[{"user_id":"3","status":"dnd","client_status":{"web":"dnd"}}],[],[{"user_id":"4","status":"offline","client_status":{}}]]},
               "merged_members":[[{"user_id":"5"}]],"guilds":[{"id":"10","voice_states":[]}]}""",
        )

        assertEquals(online("online", "desktop" to "idle", "mobile" to "online"), presences.of("2"))
        assertEquals(online("dnd", "web" to "dnd"), presences.of("3"))
        assertNull(presences.of("4"))
        assertNull(presences.of("5"))
        assertNull(presences.of("no id"))
        assertEquals(2, presences.size)
    }

    @Test
    fun `follows the changes, and tells the ones that a script asked about`() {
        read("PRESENCE_UPDATE", """{"user":{"id":"2"},"guild_id":"10","status":"online","client_status":{"mobile":"online"},"activities":[]}""")
        assertEquals(emptyList(), changes)
        assertEquals(online("online", "mobile" to "online"), presences.of("2"))
        assertNull(presences.of("3"))

        // The same again, and one that nobody asked about
        read("PRESENCE_UPDATE", """{"user":{"id":"2"},"status":"online","client_status":{"mobile":"online"}}""")
        read("PRESENCE_UPDATE", """{"user":{"id":"9"},"status":"online","client_status":{"mobile":"online"}}""")
        assertEquals(emptyList(), changes)

        read("PRESENCE_UPDATE", """{"user":{"id":"2"},"status":"idle","client_status":{"desktop":"idle"}}""")
        read("PRESENCE_UPDATE", """{"user":{"id":"3"},"status":"online","client_status":{"vr":"online","embedded":"dnd","fridge":"online"}}""")
        read("PRESENCE_UPDATE", """{"user":{"id":"2"},"status":"offline","client_status":{}}""")
        assertEquals(listOf(listOf("2"), listOf("3"), listOf("2")), changes)
        assertNull(presences.of("2"))
        assertEquals(online("online", "vr" to "online", "embedded" to "dnd"), presences.of("3"))
    }

    @Test
    fun `reads the list of members, and people that Phoenix asks for`() {
        read(
            "GUILD_MEMBER_LIST_UPDATE",
            """{"guild_id":"10","id":"everyone","online_count":2,"ops":[
                {"op":"SYNC","range":[0,99],"items":[{"group":{"id":"online","count":1}},
                  {"member":{"user":{"id":"2"},"roles":[],"presence":{"user":{"id":"2"},"status":"online","client_status":{"web":"online"}}}},
                  {"member":{"user":{"id":"3"},"presence":null}}]},
                {"op":"INSERT","index":3,"item":{"member":{"user":{"id":"4"},"presence":{"user":{"id":"4"},"status":"dnd","client_status":{"desktop":"dnd"}}}}},
                {"op":"DELETE","index":1}]}""",
        )
        read("GUILD_MEMBERS_CHUNK", """{"guild_id":"10","members":[{"user":{"id":"5"}}],"presences":[{"user":{"id":"5"},"status":"idle","client_status":{"mobile":"idle"}}]}""")

        assertEquals(online("online", "web" to "online"), presences.of("2"))
        assertNull(presences.of("3"))
        assertEquals(online("dnd", "desktop" to "dnd"), presences.of("4"))
        assertEquals(online("idle", "mobile" to "idle"), presences.of("5"))
    }

    @Test
    fun `knows the devices of the user without what tells one from another`() {
        val session = """[{"status":"online","session_id":"secret-1","client_info":{"version":0,"os":"windows","client":"desktop"},"activities":[]},
            {"status":"idle","session_id":"secret-2","client_info":{"client":"mobile"}},{"status":"online","session_id":"all","client_info":{"client":"unknown"}},
            {"status":"invisible","session_id":"secret-3","client_info":{"client":"web"}}]"""
        read("SESSIONS_REPLACE", session)

        assertEquals(listOf(mapOf("device" to "desktop", "status" to "online"), mapOf("device" to "mobile", "status" to "idle")), presences.own())
        assertFalse("secret" in presences.own().toString())
        assertEquals(listOf(listOf("0")), changes)
        read("SESSIONS_REPLACE", session)
        assertEquals(1, changes.size)
    }

    @Test
    fun `a new connection starts with nobody online`() {
        read("PRESENCE_UPDATE", """{"user":{"id":"2"},"status":"online","client_status":{"mobile":"online"}}""")
        presences.of("2")

        presences.began(Ready(mapOf("id" to "1"), emptyList(), emptyList(), devices = listOf("mobile" to "online")))
        assertEquals(listOf(listOf("2")), changes)
        assertNull(presences.of("2"))
        assertEquals(listOf(mapOf("device" to "mobile", "status" to "online")), presences.own())
    }

    @Test
    fun `a message of another shape changes nothing`() {
        for (data in listOf("null", "[]", "3", """{"merged_presences":[]}""", """{"merged_presences":{"friends":{}}}""", """{"ops":{}}""", """{"ops":[1,{"items":3}]}""", """{"user":{"id":"2"""")) {
            for (kind in Presences.KINDS) read(kind, data)
        }
        presences.read("PRESENCE_UPDATE", ByteArray(0))
        assertEquals(0, presences.size)
        assertEquals(emptyList(), presences.own())
    }
}
