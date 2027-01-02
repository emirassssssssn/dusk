package app.duskcord.xposed.phoenix.discord

/**
 * On which kinds of device people are online, for Duskcord's scripts.
 *
 * Phoenix keeps that in its core. Discord's gateway tells it right after a connection began, and again with every
 * change. Duskcord keeps the status of each kind of device, in memory only. What people play, hear or write about
 * themselves goes by unread.
 *
 * [changed] runs when a user of whom a script asked is online another way than before, or the user of this phone on
 * one of their own devices. The gateway's messages are read on one thread, and scripts ask from another.
 */
internal class Presences(private val changed: (users: List<String>) -> Unit) {
    /** The status of each user who is online: the one on the whole, and one for each kind of device, see [pack]. */
    private val online = HashMap<Long, Int>()

    /** The devices of the user of this phone: the kind and the status of each. */
    private var own: List<Pair<String, String>> = emptyList()

    /** The users of whom a script asked. */
    private val asked = HashSet<Long>()

    val size: Int
        @Synchronized get() = online.size

    /** A connection to the gateway began. It tells again who is online. */
    fun began(ready: Ready) {
        synchronized(this) {
            online.clear()
            own = ready.devices
        }
        // Those who aren't online anymore are told by nobody
        tell(synchronized(this) { asked.toList() })
    }

    /** Reads a message of the gateway of one of the [KINDS]. */
    fun read(kind: String, body: ByteArray) {
        val news = LinkedHashMap<Long, Int>()
        var devices: List<Pair<String, String>>? = null
        try {
            val scan = JsonScan(body)
            if (!scan.atObject) return
            scan.members { name ->
                when {
                    name != "d" -> scan.skip()
                    kind == SESSIONS -> devices = devices(scan)
                    scan.atObject -> data(scan, kind, news)
                    else -> scan.skip()
                }
            }
        } catch (e: JsonShapeException) {
            return
        } catch (e: IndexOutOfBoundsException) {
            return
        }

        val told = synchronized(this) {
            val out = ArrayList<Long>()
            for ((user, status) in news) {
                val before = online[user] ?: 0
                if (before == status) continue
                if (status == 0) online.remove(user) else if (before != 0 || online.size < MAX_USERS) online[user] = status
                if (user in asked) out += user
            }
            val mine = devices
            if (mine != null && mine != own) {
                own = mine
                out += 0L
            }
            out
        }
        tell(told)
    }

    private fun tell(users: List<Long>) {
        // The user of this phone is told as 0, as scripts know who that is
        if (users.isNotEmpty()) changed(users.map(Long::toString))
    }

    private fun data(scan: JsonScan, kind: String, news: MutableMap<Long, Int>) {
        if (kind == UPDATE) {
            presence(scan, news)
            return
        }
        scan.members { name ->
            when {
                // Friends, and the people of each server
                name == "merged_presences" && scan.atObject ->
                    scan.members { lists(scan, news) }

                name == "presences" -> lists(scan, news)
                // What the list of members shows, and how it changes
                name == "ops" && scan.atArray -> scan.items {
                    if (scan.atObject) scan.members { part -> if (part == "items" || part == "item") members(scan, news) else scan.skip() } else scan.skip()
                }

                else -> scan.skip()
            }
        }
    }

    /** A list of presences, or a list of such lists. */
    private fun lists(scan: JsonScan, news: MutableMap<Long, Int>) {
        if (!scan.atArray) {
            scan.skip()
            return
        }
        scan.items {
            when {
                scan.atObject -> presence(scan, news)
                scan.atArray -> scan.items { if (scan.atObject) presence(scan, news) else scan.skip() }
                else -> scan.skip()
            }
        }
    }

    /** One line of the list of members, or several. A line can also be the name of a group. */
    private fun members(scan: JsonScan, news: MutableMap<Long, Int>) {
        fun line() {
            if (!scan.atObject) {
                scan.skip()
                return
            }
            scan.members { name ->
                if (name == "member" && scan.atObject) {
                    scan.members { part -> if (part == "presence" && scan.atObject) presence(scan, news) else scan.skip() }
                } else {
                    scan.skip()
                }
            }
        }
        if (scan.atArray) scan.items { line() } else line()
    }

    private fun presence(scan: JsonScan, news: MutableMap<Long, Int>) {
        var user = 0L
        var status = 0
        var devices = 0
        scan.members { name ->
            when {
                name == "user_id" -> user = MessageFactsReader.id(scan.stringOrNull())
                name == "user" && scan.atObject ->
                    scan.members { part -> if (part == "id") user = MessageFactsReader.id(scan.stringOrNull()) else scan.skip() }

                name == "status" -> status = code(scan.stringOrNull())
                name == "client_status" && scan.atObject -> scan.members { device ->
                    val at = DEVICES.indexOf(device)
                    val on = code(scan.stringOrNull())
                    if (at >= 0) devices = devices or (on shl (BITS * (at + 1)))
                }

                else -> scan.skip()
            }
        }
        if (user != 0L) news[user] = if (status == 0) 0 else status or devices
    }

    /** What a script reads of a user: the status on the whole, and of each kind of device. Null for one who is offline. */
    fun of(user: String): Map<String, Any?>? {
        val id = MessageFactsReader.id(user)
        if (id == 0L) return null
        val packed = synchronized(this) {
            if (asked.size < MAX_ASKED) asked += id
            online[id]
        } ?: return null
        val devices = HashMap<String, Any?>()
        for ((at, device) in DEVICES.withIndex()) name(packed shr (BITS * (at + 1)))?.let { devices[device] = it }
        return mapOf("status" to name(packed), "devices" to devices)
    }

    /** The devices of the user of this phone, without what tells one from another. */
    @Synchronized
    fun own(): List<Map<String, Any?>> = own.map { (device, status) -> mapOf("device" to device, "status" to status) }

    companion object {
        const val UPDATE = "PRESENCE_UPDATE"
        const val SESSIONS = "SESSIONS_REPLACE"

        /** The kinds of messages that tell who is online. */
        val KINDS = setOf("READY_SUPPLEMENTAL", UPDATE, SESSIONS, "GUILD_MEMBER_LIST_UPDATE", "GUILD_MEMBERS_CHUNK")

        /** Discord's names for the kinds of devices. */
        private val DEVICES = listOf("desktop", "mobile", "web", "embedded", "vr")
        private val STATUSES = listOf("online", "idle", "dnd")
        private const val BITS = 2

        private const val MAX_USERS = 100_000
        private const val MAX_ASKED = 5000
        private const val MAX_DEVICES = 20

        /** A status as a number of two bits. Everything that isn't a way to be online is 0. */
        private fun code(status: String?): Int = STATUSES.indexOf(status) + 1

        private fun name(packed: Int): String? = STATUSES.getOrNull((packed and ((1 shl BITS) - 1)) - 1)

        /** Reads a list of connections of one account: the kind of device and the status of each. */
        fun devices(scan: JsonScan): List<Pair<String, String>> {
            val out = ArrayList<Pair<String, String>>()
            if (!scan.atArray) {
                scan.skip()
                return out
            }
            scan.items {
                if (!scan.atObject) {
                    scan.skip()
                    return@items
                }
                var status: String? = null
                var device: String? = null
                scan.members { name ->
                    when {
                        name == "status" -> status = scan.stringOrNull()
                        name == "client_info" && scan.atObject ->
                            scan.members { part -> if (part == "client") device = scan.stringOrNull() else scan.skip() }

                        else -> scan.skip()
                    }
                }
                val kind = device
                val shown = status
                if (kind in DEVICES && shown in STATUSES && out.size < MAX_DEVICES) out += kind!! to shown!!
            }
            return out
        }
    }
}
