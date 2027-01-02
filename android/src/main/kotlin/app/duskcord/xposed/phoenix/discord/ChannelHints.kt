package app.duskcord.xposed.phoenix.discord

import app.duskcord.xposed.phoenix.wire.HostFrame

/**
 * Tells Duskcord's scripts which chat the user has open, as far as the requests of Phoenix's core show it. In the
 * other client plugins ask Discord's stores for the open channel.
 *
 * Phoenix keeps the open channel in its core, out of reach of scripts. But the core asks its Java side for the
 * requests of a chat: the messages that it loads, the typing that it reports, the message that it sends and the
 * message that it marks as read. The address of such a request names the channel.
 *
 * Duskcord takes the kind of the request and the digits of the channel out of the address, and nothing else. It never
 * reads a header, where the user's sign-in is, and never the body. Nothing of an address goes to the log file.
 *
 * What the scripts get is a hint and no more, as Phoenix can load a chat that is not on the screen. The layer for
 * Phoenix decides what a hint is worth, see `bundle/phoenix/screens/channel.ts`.
 *
 * [toScripts] hands a hint to the scripts and tells whether they can get it.
 */
internal class ChannelHints(
    private val toScripts: (kind: String, channel: String) -> Boolean,
    private val info: (String) -> Unit,
    private val warn: (String) -> Unit,
    private val clock: () -> Long,
) {
    /** The numbers of the request in this Discord. Null until they are known, and nothing is looked at then. */
    @Volatile
    var keys: RequestKeys? = null

    /** Whether the scripts want the hints. */
    @Volatile
    var on = false

    /** Off for the rest of the run, after a request that could not be read. */
    @Volatile
    var off = false
        private set

    private var lastKind: String? = null
    private var lastChannel: String? = null
    private var toldAt = 0L
    private val told = HashSet<String>()

    /**
     * Looks at a call of Phoenix's core, and never keeps it. Runs on the core's thread for every call, so most calls
     * cost six bytes.
     */
    fun take(frame: ByteArray) {
        val keys = keys ?: return
        if (!on || off) return
        try {
            if (!HostFrame.calls(frame, keys.module, keys.request)) return
            val head = HostFrame.read(frame) ?: return
            val line = RequestArgs.line(frame, head, keys) ?: return
            tell(ChatRequest.of(line.method, line.url) ?: return)
        } catch (e: Throwable) {
            off = true
            // Only the kind of the error. Its text could hold a piece of an address.
            warn("Duskcord failed to read a request of Phoenix for the open chat (${e.javaClass.simpleName}), so requests tell plugins no open chat until the next start")
        }
    }

    @Synchronized
    private fun tell(request: ChatRequest) {
        // Phoenix repeats these requests while the user types and reads. The scripts hear of a change at once, and of
        // the same again after a moment, as the user can have left the chat and opened it again.
        val now = clock()
        if (request.kind == lastKind && request.channel == lastChannel && now - toldAt < REPEAT_MS) return
        if (!toScripts(request.kind, request.channel)) return

        lastKind = request.kind
        lastChannel = request.channel
        toldAt = now
        if (told.add(request.kind)) info("A request of Phoenix told Duskcord's scripts the open chat (the first of the kind ${request.kind})")
    }

    companion object {
        /** The same hint is told at most this often. */
        const val REPEAT_MS = 1_000L
    }
}

/** A request of a chat: what it does, and the channel of the chat. */
internal class ChatRequest private constructor(val kind: String, val channel: String, private val query: String) {
    /**
     * Which messages a request of the kind [LOAD] asks for, by Discord's own names: `limit`, how many, and `before`,
     * `after` or `around`, the id of a message. Everything else in the address is left out.
     */
    fun page(): Map<String, Any> {
        val out = HashMap<String, Any>()
        for (match in asked.findAll(query)) {
            val (name, value) = match.destructured
            out[name] = if (name == "limit") value.toDoubleOrNull() ?: continue else value
        }
        return out
    }

    companion object {
        /** Phoenix loads messages of the channel, which it also does for a chat that is not on the screen. */
        const val LOAD = "load"

        /** The user types in the chat. */
        const val TYPING = "typing"

        /** The user sends a message in the chat. */
        const val SEND = "send"

        /** The user saw a message of the chat, so Phoenix marks it as read. */
        const val READ = "read"

        private val path = Regex("""^https://[^/?#]+/api/v\d+/channels/(\d{1,20})/(typing|messages(?:/\d{1,20}/ack)?)(\?.*)?$""")
        private val asked = Regex("""[?&](limit|before|after|around)=(\d{1,20})(?=&|$)""")

        /** Null for every request that is none of a chat. */
        fun of(method: String, url: String): ChatRequest? {
            if (url.length > MAX_URL) return null
            val match = path.matchEntire(url) ?: return null
            val kind = when (match.groupValues[2]) {
                "typing" -> if (method == "POST") TYPING else null
                "messages" -> when (method) {
                    "GET" -> LOAD
                    "POST" -> SEND
                    else -> null
                }

                else -> if (method == "POST") READ else null
            }
            return ChatRequest(kind ?: return null, match.groupValues[1], match.groupValues[3])
        }

        private const val MAX_URL = 300
    }
}
