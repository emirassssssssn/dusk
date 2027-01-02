// That Phoenix's Java side hands the reply of a request to the core as an `@http` event, with the number of the
// request, the status and the body as it came from Discord, comes from Sunbird's crate phoenix_runtime_mobile
// (https://github.com/sunbird-tools/sunbird), Copyright (C) 2026 Sunbird contributors, licensed under the EUPL-1.2.
// Duskcord distributes it under the GPL-3.0, as the compatibility clause of the EUPL-1.2 allows.

package app.duskcord.xposed.phoenix.discord

import app.duskcord.xposed.phoenix.wire.HostFrame
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.nio.charset.StandardCharsets
import java.util.zip.GZIPInputStream

/**
 * Reads the messages that Phoenix loads for a chat, on their way from Discord to Phoenix's core. The other client has
 * them in Discord's stores. Phoenix keeps them in its core, out of reach.
 *
 * The core asks its Java side for the messages of a channel, and the Java side hands the reply to the core as an
 * event. Duskcord remembers the number of such a request, by its address, and takes the body of the reply with that
 * number. [MessageFacts] gets the few members that a rule of a style sheet asks for. The scripts get the reply as it
 * came, once they ask for it, as they get the gateway's messages.
 *
 * Phoenix shows the chat of the last time before any script runs, and can load its messages by then. So the first
 * replies wait for the scripts, see [want].
 *
 * Duskcord never reads a header of the request or of the reply, and never changes what the core gets. It looks at no
 * reply of another request. Nothing of a message goes to the log file.
 *
 * [toScripts] hands a reply to the scripts, with the page that Phoenix asked for, and tells whether they can get it.
 */
internal class MessageReplies(
    private val facts: MessageFacts,
    private val toScripts: (kind: String, channel: String, text: String, page: Map<String, Any>) -> Boolean,
    private val info: (String) -> Unit,
    private val warn: (String) -> Unit,
) {
    private class Asked(val kind: String, val channel: String, val page: Map<String, Any>)

    /** What the scripts get of a reply. */
    private class Reply(val kind: String, val channel: String, val text: String, val page: Map<String, Any>)

    /** The numbers of the request in this Discord. Null until they are known, and nothing is looked at then. */
    @Volatile
    var keys: RequestKeys? = null

    /** The number of the event that brings a reply. -1 until it is known. */
    @Volatile
    var event = -1

    /** Whether scripts want the messages, see [want]. The rules of style sheets get what they need either way. */
    @Volatile
    var wanted = false
        private set

    /** Off for the rest of the run, after a request or a reply that could not be read. */
    @Volatile
    var off = false
        private set

    /** Whether replies can be read in this Discord. */
    val on: Boolean
        get() = !off && event >= 0 && keys?.id != null

    /** How many replies told messages. */
    @Volatile
    var read = 0
        private set

    /** The requests for messages that wait for their reply, by their numbers. Guarded by itself. */
    private val pending = object : LinkedHashMap<Int, Asked>() {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<Int, Asked>?): Boolean = size > MAX_PENDING
    }

    /** The replies that came before the scripts asked, in their order. Guarded by itself, with the two below. */
    private val early = ArrayList<Reply>()
    private var earlySize = 0

    /** Whether a reply waits for scripts that didn't ask yet. */
    private var keeps = true

    private var toldShape = false
    private var toldPacked = false

    /** The scripts want the messages from now on, and get the replies from before first. Or they want them no longer. */
    fun want(messages: Boolean) {
        if (!messages) {
            wanted = false
            return
        }
        var count = 0
        while (true) {
            val kept = synchronized(early) {
                if (early.isEmpty()) {
                    // From here on every reply goes to the scripts at once
                    keeps = false
                    wanted = true
                }
                early.toList().also { early.clear() }
            }
            if (kept.isEmpty()) break
            for (reply in kept) hand(reply)
            count += kept.size
        }
        if (count > 0) info("Phoenix loaded messages before Duskcord's scripts ran. They have them now, from $count ${if (count == 1) "reply" else "replies"}")
    }

    /** No reply waits for scripts that didn't ask yet any longer. */
    fun forget() = synchronized(early) {
        keeps = false
        early.clear()
    }

    private fun hand(reply: Reply) = toScripts(reply.kind, reply.channel, reply.text, reply.page)

    /** Keeps [reply] for scripts that didn't ask yet. Returns false once it has to go to them, or to nobody. */
    private fun keep(reply: Reply): Boolean = synchronized(early) {
        if (!keeps) return false
        if (early.size < MAX_EARLY && earlySize + reply.text.length <= MAX_EARLY_SIZE) {
            early += reply
            earlySize += reply.text.length
        }
        true
    }

    /**
     * Looks at a call of Phoenix's core, and never keeps it. Remembers a request for the messages of a chat, and the
     * request that sends a message, whose reply is that message.
     */
    fun asked(frame: ByteArray) {
        val keys = keys ?: return
        if (!on) return
        try {
            if (!HostFrame.calls(frame, keys.module, keys.request)) return
            val head = HostFrame.read(frame) ?: return
            val line = RequestArgs.line(frame, head, keys) ?: return
            val id = line.id ?: return
            val request = ChatRequest.of(line.method, line.url) ?: return
            if (request.kind != ChatRequest.LOAD && request.kind != ChatRequest.SEND) return
            val page = if (request.kind == ChatRequest.LOAD) request.page() else emptyMap()
            synchronized(pending) { pending[id] = Asked(request.kind, request.channel, page) }
        } catch (e: Throwable) {
            giveUp("a request of Phoenix", e)
        }
    }

    /**
     * A reply that Phoenix's Java side hands to the core. [numbers] are the two whole numbers that the event holds:
     * the number of the request and the status. Which is which is told by the requests that wait, as only a reply
     * with the status 200 is read. [body] is the reply as it came, and it stays as it is.
     */
    fun answered(numbers: IntArray?, body: ByteArray) {
        if (!on) return
        try {
            if (numbers == null || numbers.size != 2) {
                if (!toldShape) {
                    toldShape = true
                    warn("This Discord builds the replies of its requests another way, so Duskcord can't read the messages that Phoenix loads")
                }
                off = true
                return
            }
            val asked = synchronized(pending) {
                if (pending.isEmpty()) return
                take(numbers[0], numbers[1]) ?: take(numbers[1], numbers[0])
            } ?: return
            if (body.size > MAX_BYTES) return
            val json = json(body)
            if (json == null) {
                if (!toldPacked) {
                    toldPacked = true
                    warn("A reply with the messages of a chat came in a form that Duskcord can't read, such as packed, so it doesn't know the messages in it")
                }
                return
            }

            // An error of Discord is no list of messages
            if (MessageFactsReader.reply(json, facts, mine = asked.kind == ChatRequest.SEND) <= 0) return
            if (read++ == 0) info("The first messages that Phoenix loaded came by, so style sheets and plugins know the messages of a chat")
            val reply = Reply(asked.kind, asked.channel, String(json, StandardCharsets.UTF_8), asked.page)
            if (!keep(reply) && wanted) hand(reply)
        } catch (e: Throwable) {
            giveUp("a reply of Discord", e)
        }
    }

    /** The request with the number [id], if it waits and [status] says that Discord answered it. */
    private fun take(id: Int, status: Int): Asked? = if (status == OK) pending.remove(id) else null

    /**
     * The JSON of a reply, or null for a reply that is none. The Java side unpacks a reply, unless the core asked
     * Discord itself for a packed one.
     */
    private fun json(body: ByteArray): ByteArray? {
        val plain = if (body.size > 2 && body[0] == 0x1F.toByte() && body[1] == 0x8B.toByte()) unzip(body) ?: return null else body
        val first = plain.firstOrNull { it != ' '.code.toByte() && it != '\n'.code.toByte() && it != '\r'.code.toByte() && it != '\t'.code.toByte() }
        return plain.takeIf { first == '['.code.toByte() || first == '{'.code.toByte() }
    }

    private fun unzip(body: ByteArray): ByteArray? = try {
        GZIPInputStream(body.inputStream()).use { input ->
            val out = ByteArrayOutputStream(body.size * 4)
            val buffer = ByteArray(16 * 1024)
            while (out.size() <= MAX_BYTES) {
                val count = input.read(buffer)
                if (count < 0) break
                out.write(buffer, 0, count)
            }
            out.toByteArray().takeIf { it.size <= MAX_BYTES }
        }
    } catch (e: IOException) {
        null
    }

    private fun giveUp(what: String, e: Throwable) {
        off = true
        // Only the kind of the error. Its text could hold a piece of an address or of a message.
        warn("Duskcord failed to read $what for the messages of a chat (${e.javaClass.simpleName}), so it reads no more of them until the next start")
    }

    companion object {
        /** The event that brings the reply of a request. */
        const val EVENT = "@http"

        private const val OK = 200

        /** Requests that wait at one time. Phoenix asks for a few chats at most. */
        private const val MAX_PENDING = 64

        /** A list of fifty messages is far smaller. A bigger reply is passed by. */
        const val MAX_BYTES = 8 * 1024 * 1024

        /** How many replies wait for the scripts at the start, and how long their texts are together. */
        const val MAX_EARLY = 8
        const val MAX_EARLY_SIZE = 1024 * 1024
    }
}
