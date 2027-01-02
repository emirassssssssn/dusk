package app.duskcord.xposed.phoenix.discord

/**
 * What Duskcord keeps of a message for the rules of style sheets: who wrote it, where, and whom it mentions. Never
 * its text. Without [full], only the author is known.
 */
internal class MessageFact(
    val author: Long,
    val channel: Long,
    /** Whether a bot or a webhook wrote it. */
    val bot: Boolean,
    /** Whether it mentions everyone in the channel. */
    val everyone: Boolean,
    /** The users that it mentions. */
    val mentions: LongArray,
    val full: Boolean = true,
) {
    fun same(other: MessageFact): Boolean =
        author == other.author && channel == other.channel && bot == other.bot && everyone == other.everyone &&
            mentions.contentEquals(other.mentions) && full == other.full

    companion object {
        private val NONE = LongArray(0)

        /** All that the rows of a chat tell of a message. */
        fun by(author: Long) = MessageFact(author, 0, bot = false, everyone = false, mentions = NONE, full = false)
    }
}

/**
 * The messages that Duskcord heard of in this run, by their ids, for the message rules of style sheets: a rule such
 * as `message:self` has to know who wrote the message that a row of Phoenix's chat shows.
 *
 * Phoenix keeps its messages in its core. What it loads and what the gateway tells comes through its Java side,
 * where [MessageReplies] and [GatewayFeed] read the few members that a rule can ask for. So the table holds ids and
 * truth values, and nothing that a person wrote. It lives in memory only, and the oldest messages go when it is full.
 *
 * Phoenix also draws messages from its cache, which come past nobody. Their rows still tell the author of most of
 * them, see `MessageRows`.
 *
 * The threads of Phoenix's requests and of its gateway write here, and the thread of its core reads.
 */
internal class MessageFacts(private val limit: Int = MAX_MESSAGES) {
    private val messages = object : LinkedHashMap<Long, MessageFact>(256, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<Long, MessageFact>?): Boolean = size > limit
    }

    /** The server of a channel, with 0 for a chat that is in no server. */
    private val guilds = HashMap<Long, Long>()

    /** Counts up with everything that is new here, so a reader knows when to look again. */
    @Volatile
    var version = 0
        private set

    /** The user who is signed in, or 0 while nothing told. */
    @Volatile
    var me = 0L
        private set

    /** Called after something new is known, from the thread that brought it. */
    @Volatile
    var onNews: (() -> Unit)? = null

    val size: Int
        @Synchronized get() = messages.size

    @Synchronized
    fun of(message: Long): MessageFact? = messages[message]

    /** The server of [channel], 0 for a chat that is in none, or null while nothing told. */
    @Synchronized
    fun guildOf(channel: Long): Long? = guilds[channel]

    /** Keeps what is known of [message]. What Discord told of it stays when its row tells the author again. */
    fun put(message: Long, fact: MessageFact) {
        synchronized(this) {
            val old = messages[message]
            if (old != null && (old.same(fact) || (old.full && !fact.full))) return
            messages[message] = fact
            version++
        }
        onNews?.invoke()
    }

    /** [channel] is in the server [guild], or with 0 in none. What a server said once stays. */
    fun place(channel: Long, guild: Long) {
        synchronized(this) {
            val old = guilds[channel]
            if (old == guild || (guild == 0L && old != null)) return
            if (old == null && guilds.size >= MAX_CHANNELS) return
            guilds[channel] = guild
            version++
        }
        onNews?.invoke()
    }

    fun signedIn(user: Long) {
        synchronized(this) {
            if (user == 0L || user == me) return
            me = user
            version++
        }
        onNews?.invoke()
    }

    /** Whether the user who is signed in wrote the message. */
    fun wrote(fact: MessageFact): Boolean = me != 0L && fact.author == me

    /** Whether the message mentions the user who is signed in, by name or with everyone. Not by a role. */
    fun mentions(fact: MessageFact): Boolean = fact.everyone || (me != 0L && fact.mentions.contains(me))

    companion object {
        /** More messages than a long look through a few chats brings. */
        const val MAX_MESSAGES = 6000
        private const val MAX_CHANNELS = 60_000
    }
}

/**
 * Reads the members of a message that a rule of a style sheet can ask for, out of Discord's JSON, without building
 * it. The text of a message, its files and everything else is passed by unread.
 */
internal object MessageFactsReader {
    private val NONE = LongArray(0)
    private const val MAX_MENTIONS = 128

    /**
     * Reads a reply of Discord with a list of messages, or with one message. Returns how many messages it told, or
     * -1 for bytes that are no such reply, such as an error. With [mine] the user who is signed in wrote the message,
     * as the reply to a message that they sent.
     */
    fun reply(bytes: ByteArray, facts: MessageFacts, mine: Boolean = false): Int = try {
        val scan = JsonScan(bytes)
        when {
            scan.atArray -> {
                var count = 0
                scan.items { if (scan.atObject) count += message(scan, facts, false) else scan.skip() }
                count
            }

            scan.atObject -> message(scan, facts, mine).let { if (it == 0) -1 else it }
            else -> -1
        }
    } catch (e: JsonShapeException) {
        -1
    } catch (e: IndexOutOfBoundsException) {
        -1
    }

    /** Reads a message of the gateway about a message: `{"t": "MESSAGE_CREATE", "d": {...}}`. Returns whether it told one. */
    fun event(bytes: ByteArray, facts: MessageFacts): Boolean = try {
        val scan = JsonScan(bytes)
        var told = false
        if (scan.atObject) {
            scan.members { name -> if (name == "d" && scan.atObject) told = message(scan, facts, false) > 0 else scan.skip() }
        }
        told
    } catch (e: JsonShapeException) {
        false
    } catch (e: IndexOutOfBoundsException) {
        false
    }

    /** Takes what the gateway's first message tells: the user who is signed in, and the server of every channel. */
    fun ready(ready: Ready, facts: MessageFacts) {
        id(ready.user?.get("id") as? String).let(facts::signedIn)
        for (channel in ready.channels) {
            val id = id(channel["id"] as? String)
            if (id != 0L) facts.place(id, id(channel["guild_id"] as? String))
        }
    }

    /** Reads one message. Returns 1 if it had everything that a rule needs, else 0. */
    private fun message(scan: JsonScan, facts: MessageFacts, mine: Boolean): Int {
        var id = 0L
        var channel = 0L
        var guild = 0L
        var author = 0L
        var bot = false
        var everyone = false
        var mentions = NONE
        scan.members { name ->
            when (name) {
                "id" -> id = id(scan.stringOrNull())
                "channel_id" -> channel = id(scan.stringOrNull())
                "guild_id" -> guild = id(scan.stringOrNull())
                "mention_everyone" -> everyone = scan.plain() == "true"
                "author" -> if (scan.atObject) {
                    scan.members { part ->
                        when (part) {
                            "id" -> author = id(scan.stringOrNull())
                            "bot" -> bot = scan.plain() == "true"
                            else -> scan.skip()
                        }
                    }
                } else {
                    scan.skip()
                }

                "mentions" -> if (scan.atArray) mentions = mentions(scan) else scan.skip()
                else -> scan.skip()
            }
        }
        if (channel != 0L && guild != 0L) facts.place(channel, guild)
        // An edit that only brings a preview of a link names no author. What is known of the message stays.
        if (id == 0L || channel == 0L || author == 0L) return 0
        if (mine) facts.signedIn(author)
        facts.put(id, MessageFact(author, channel, bot, everyone, mentions))
        return 1
    }

    private fun mentions(scan: JsonScan): LongArray {
        var out = NONE
        var count = 0
        scan.items {
            var user = 0L
            if (scan.atObject) {
                scan.members { part -> if (part == "id") user = id(scan.stringOrNull()) else scan.skip() }
            } else {
                scan.skip()
            }
            if (user != 0L && count < MAX_MENTIONS) {
                if (count == out.size) out = out.copyOf(maxOf(4, count * 2))
                out[count++] = user
            }
        }
        return if (count == out.size) out else out.copyOf(count)
    }

    /** An id of Discord as a number, or 0 for a text that is none. */
    fun id(text: String?): Long {
        if (text == null || text.length !in 1..19) return 0
        var id = 0L
        for (c in text) {
            if (c !in '0'..'9') return 0
            id = id * 10 + (c - '0')
        }
        return id
    }
}
