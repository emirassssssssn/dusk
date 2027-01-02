// That Phoenix's Java side hands every message of Discord's gateway to the core as the body of an `@ws` event comes
// from Sunbird's crate phoenix_runtime_mobile (https://github.com/sunbird-tools/sunbird), Copyright (C) 2026 Sunbird
// contributors, licensed under the EUPL-1.2. Duskcord distributes it under the GPL-3.0, as the compatibility clause
// of the EUPL-1.2 allows.

package app.duskcord.xposed.phoenix.discord

import java.nio.charset.StandardCharsets

/**
 * Hands Duskcord's scripts what Discord's gateway tells Phoenix about messages, so plugins hear of a new, an edited or
 * a deleted message as they do in the other client.
 *
 * Phoenix's Java side reads the gateway and gives every message to the core as text. Duskcord looks at the kind of
 * each one, which stands at its start, and passes on the few kinds in [PASSED]. Everything else goes by unread, and
 * nothing here ever changes what the core gets. A message that waits for the scripts goes to them with a number, see
 * [IncomingMessages].
 *
 * The first message of a connection, `READY`, has megabytes and holds much about the account. [ReadyReader] takes
 * only the user's name and the names of servers and channels out of it, away from the thread that brought it. It
 * comes once, often before the scripts run, so what was taken out of it waits here for them.
 *
 * [noted] gets the kinds in [NOTED] as they came, and [learned] what the first message told, both whether scripts ask
 * or not. The rules of style sheets need them, see [MessageFacts], and so does [OwnVoice]. [seen] gets who is online,
 * away from the thread that brought it, see [Presences].
 */
internal class GatewayFeed(
    private val toScripts: (kind: String, text: String, waits: Int) -> Boolean,
    private val ready: (Ready) -> Unit,
    private val work: (() -> Unit) -> Unit,
    private val info: (String) -> Unit,
    private val noted: (kind: String, body: ByteArray) -> Unit = { _, _ -> },
    private val learned: (Ready) -> Unit = {},
    private val seen: (kind: String, body: ByteArray) -> Unit = { _, _ -> },
) {
    /** Whether the first message of a connection is read, also while no scripts ask yet. */
    @Volatile
    var watching = false

    /** Whether scripts run that want the messages. They get what the first message told as soon as they ask. */
    var on: Boolean
        get() = asked
        set(value) {
            val waited = synchronized(lock) {
                asked = value
                if (value) held.also { held = null } else null
            }
            waited?.let(ready)
        }

    @Volatile
    private var asked = false
    private val lock = Any()

    /** What the first message told, while no scripts asked for it. Guarded by [lock]. */
    private var held: Ready? = null

    private var toldFirst = false
    private var toldReady = false

    /** How many messages went to the scripts. */
    @Volatile
    var passed = 0
        private set

    /**
     * Looks at a message of the gateway. [waits] is the number by which the scripts answer for it, or 0 for one that
     * doesn't wait for them. Returns whether it went to the scripts or to [ReadyReader].
     */
    fun take(body: ByteArray, waits: Int = 0, kind: String? = kindOf(body)): Boolean {
        if (!asked && !watching) return false
        if (kind == null) return false
        if (!toldFirst) {
            toldFirst = true
            info("The first message of Discord's gateway came by, so Duskcord's scripts can hear of messages")
        }

        if (kind == READY) {
            // The array belongs to Phoenix from here on
            val copy = body.copyOf()
            work {
                val read = ReadyReader.read(copy) ?: return@work
                learned(read)
                if (!toldReady) {
                    toldReady = true
                    val user = if (read.user == null) "no user" else "the user"
                    info("Discord's gateway is ready, with $user, ${read.guilds.size} servers and ${read.channels.size} channels")
                }
                val now = synchronized(lock) {
                    if (!asked) held = read
                    asked
                }
                if (now) ready(read)
            }
            return true
        }

        if (kind in Presences.KINDS) {
            val copy = body.copyOf()
            work { seen(kind, copy) }
            return false
        }

        if (body.size > MAX_BYTES) return false
        if (kind in NOTED) noted(kind, body)
        if (!asked || kind !in PASSED) return false
        if (!toScripts(kind, String(body, StandardCharsets.UTF_8), waits)) return false
        passed++
        return true
    }

    companion object {
        const val READY = "READY"

        /** The kinds that go to the scripts as they are. The layer for Phoenix knows what to make of each. */
        val PASSED = setOf(
            "MESSAGE_CREATE",
            "MESSAGE_UPDATE",
            "MESSAGE_DELETE",
            "MESSAGE_DELETE_BULK",
            "CHANNEL_CREATE",
            "CHANNEL_UPDATE",
            "CHANNEL_DELETE",
            "THREAD_CREATE",
            "THREAD_UPDATE",
            "THREAD_DELETE",
            "THREAD_LIST_SYNC",
            "GUILD_CREATE",
            "GUILD_DELETE",
        )

        /** Somebody joined or left voice, or changed something there. */
        const val VOICE = "VOICE_STATE_UPDATE"

        /** The kinds that tell who wrote a message, and whom it mentions, and [VOICE]. */
        val NOTED = setOf("MESSAGE_CREATE", "MESSAGE_UPDATE", VOICE)

        /** A message about a message is small. A bigger one is something else. */
        const val MAX_BYTES = 256 * 1024

        private const val WINDOW = 96
        private val KEY = "\"t\":\"".toByteArray(StandardCharsets.US_ASCII)

        /**
         * The kind of a message of the gateway, such as `MESSAGE_CREATE`, or null for one without a kind, such as a
         * heartbeat. Discord writes the kind first. If it ever writes it last, it is found there.
         */
        fun kindOf(body: ByteArray): String? {
            if (body.size < MIN_BYTES || body[0] != '{'.code.toByte()) return null
            return kindIn(body, 0, minOf(body.size, WINDOW)) ?: kindIn(body, maxOf(0, body.size - WINDOW), body.size)
        }

        private const val MIN_BYTES = 16
        private const val MAX_NAME = 48

        private fun kindIn(body: ByteArray, from: Int, to: Int): String? {
            var at = from
            search@ while (at + KEY.size <= to) {
                for (i in KEY.indices) {
                    if (body[at + i] != KEY[i]) {
                        at++
                        continue@search
                    }
                }
                val start = at + KEY.size
                var end = start
                while (end < to && end - start < MAX_NAME) {
                    val c = body[end].toInt().toChar()
                    if (c !in 'A'..'Z' && c != '_' && c !in '0'..'9') break
                    end++
                }
                if (end > start && end < to && body[end] == '"'.code.toByte()) {
                    return String(body, start, end - start, StandardCharsets.US_ASCII)
                }
                at = start
            }
            return null
        }
    }
}

/** What Duskcord's scripts get of the gateway's first message. Each map holds only the members named in [ReadyReader]. */
internal class Ready(
    val user: Map<String, Any?>?,
    val guilds: List<Map<String, Any?>>,
    val channels: List<Map<String, Any?>>,
    /** The id of the connection, for [OwnVoice] alone. No script gets it. */
    val session: String? = null,
    /** The devices on which the user is online, for [Presences]: the kind and the status of each. */
    val devices: List<Pair<String, String>> = emptyList(),
)

/**
 * Reads the gateway's first message without building it. Of the user it takes the id, the names and the avatar, of a
 * server the id, the name and how many members it has, and of a channel or a thread the id, the kind, the name and its
 * server.
 * It also takes the id of the connection, which stays in the app, and the kinds of devices on which the user is online.
 * It passes everything else by, such as the user's mail address, phone number, settings and friends.
 */
internal object ReadyReader {
    private val USER = setOf("id", "username", "global_name", "discriminator", "avatar", "bot")
    private const val MAX_GUILDS = 500
    private const val MAX_CHANNELS = 20_000

    fun read(bytes: ByteArray): Ready? = try {
        parse(bytes)
    } catch (e: JsonShapeException) {
        null
    } catch (e: IndexOutOfBoundsException) {
        null
    }

    private fun parse(bytes: ByteArray): Ready? {
        val scan = JsonScan(bytes)
        if (!scan.atObject) return null
        var kind: String? = null
        var ready: Ready? = null
        scan.members { name ->
            when (name) {
                "t" -> kind = scan.stringOrNull()
                "d" -> if (scan.atObject) ready = data(scan) else scan.skip()
                else -> scan.skip()
            }
        }
        return ready.takeIf { kind == GatewayFeed.READY }
    }

    private fun data(scan: JsonScan): Ready {
        var user: Map<String, Any?>? = null
        var session: String? = null
        var devices = emptyList<Pair<String, String>>()
        val guilds = ArrayList<Map<String, Any?>>()
        val channels = ArrayList<Map<String, Any?>>()
        scan.members { name ->
            when (name) {
                "session_id" -> session = scan.stringOrNull()
                "sessions" -> devices = Presences.devices(scan)
                "user" -> if (scan.atObject) user = members(scan, USER).takeIf { it["id"] is String } else scan.skip()
                "guilds" -> if (scan.atArray) {
                    scan.items { if (scan.atObject && guilds.size < MAX_GUILDS) guild(scan, guilds, channels) else scan.skip() }
                } else {
                    scan.skip()
                }

                "private_channels" -> if (scan.atArray) {
                    scan.items {
                        if (scan.atObject && channels.size < MAX_CHANNELS) channel(scan, null)?.let(channels::add) else scan.skip()
                    }
                } else {
                    scan.skip()
                }

                else -> scan.skip()
            }
        }
        return Ready(user, guilds, channels, session, devices)
    }

    private fun guild(scan: JsonScan, guilds: MutableList<Map<String, Any?>>, channels: MutableList<Map<String, Any?>>) {
        var id: String? = null
        var name: String? = null
        var members: Double? = null
        val own = ArrayList<MutableMap<String, Any?>>()
        scan.members { member ->
            when (member) {
                "id" -> id = scan.stringOrNull()
                "name" -> name = scan.stringOrNull()
                "member_count" -> members = scan.plain().toDoubleOrNull()
                // Discord puts the name here for an account of a person
                "properties" -> if (scan.atObject) {
                    scan.members { part -> if (part == "name") name = scan.stringOrNull() else scan.skip() }
                } else {
                    scan.skip()
                }

                // A thread is a channel too
                "channels", "threads" -> if (scan.atArray) {
                    scan.items {
                        if (scan.atObject && channels.size + own.size < MAX_CHANNELS) channel(scan, null)?.let(own::add) else scan.skip()
                    }
                } else {
                    scan.skip()
                }

                else -> scan.skip()
            }
        }
        val guild = id ?: return
        guilds += mapOf("id" to guild, "name" to name, "member_count" to members)
        own.forEach { it["guild_id"] = guild }
        channels += own
    }

    private fun channel(scan: JsonScan, guild: String?): MutableMap<String, Any?>? {
        var id: String? = null
        var kind: Double? = null
        var name: String? = null
        scan.members { member ->
            when (member) {
                "id" -> id = scan.stringOrNull()
                "type" -> kind = scan.plain().toDoubleOrNull()
                "name" -> name = scan.stringOrNull()
                else -> scan.skip()
            }
        }
        return mutableMapOf("id" to (id ?: return null), "type" to kind, "name" to name, "guild_id" to guild)
    }

    /** The members of an object whose names are in [wanted], with a text, a truth value or nothing as the value. */
    private fun members(scan: JsonScan, wanted: Set<String>): Map<String, Any?> {
        val out = HashMap<String, Any?>()
        scan.members { name ->
            when {
                name !in wanted -> scan.skip()
                scan.atString -> out[name] = scan.string()
                else -> out[name] = when (scan.plain()) {
                    "true" -> true
                    "false" -> false
                    else -> null
                }
            }
        }
        return out
    }
}
