// That a request can wait and leave later, away from the core's thread, comes from Sunbird's crate
// phoenix_runtime_mobile (https://github.com/sunbird-tools/sunbird), Copyright (C) 2026 Sunbird contributors,
// licensed under the EUPL-1.2. Duskcord distributes it under the GPL-3.0, as the compatibility clause of the
// EUPL-1.2 allows.

package app.duskcord.xposed.phoenix.discord

import app.duskcord.xposed.phoenix.wire.HostFrame

/**
 * Lets Duskcord's scripts see a message before Phoenix sends it, as plugins do in the other client when they patch
 * Discord's `sendMessage`: a plugin can change the text, or keep the message back.
 *
 * Phoenix's core hands every request to its Java side through `GuestHost.invoke`. The request that sends or edits a
 * message waits here while the scripts look at its text. Then it leaves with their text, away from the core's thread.
 * The answer of Discord finds the core by the number of the request, as always.
 *
 * Nothing here can keep a message from leaving by mistake for long: scripts that say nothing in [ANSWER_MS] lose the
 * message, which leaves as it came. Only a script that asks the user may take longer, and a message that it keeps
 * back fails for Phoenix like a request without a connection.
 *
 * [toScripts] hands a message to the scripts and tells whether they can get it. [release] gives a frame to Phoenix's
 * Java side from another thread. [later] runs something after a time.
 */
internal class OutgoingMessages(
    private val toScripts: (id: Int, edit: Boolean, channel: String, message: String?, fields: Map<String, Any?>) -> Boolean,
    private val release: (frame: ByteArray) -> Unit,
    private val later: (delayMs: Long, work: () -> Unit) -> Unit,
    private val info: (String) -> Unit,
    private val warn: (String) -> Unit,
) {
    private class Held(val frame: ByteArray, val args: RequestArgs, val raw: ByteArray, val body: MessageBody, val edit: Boolean) {
        /** A script asks the user about the message. */
        var waiting = false
    }

    /** The numbers of the request in this Discord. Null until they are known, and nothing waits then. */
    @Volatile
    var keys: RequestKeys? = null

    /** Whether scripts want the messages that the user sends, and those that the user edits. */
    @Volatile
    var wantsSent = false

    @Volatile
    var wantsEdits = false

    /** Off for the rest of the run, after the scripts lost messages. */
    @Volatile
    var off = false
        private set

    private val held = HashMap<Int, Held>()
    private val refused = ArrayDeque<String>()
    private var next = 1
    private var silent = 0
    private var toldTook = false
    private var toldChanged = false
    private var toldKept = false

    /** How many messages wait for the scripts. */
    val waiting: Int
        get() = synchronized(held) { held.size }

    /**
     * Looks at a call of Phoenix's core. Returns true if it is a message that now waits for the scripts, so the
     * caller must not pass the call on. Runs on the core's thread for every call, so most calls cost six bytes.
     */
    fun take(frame: ByteArray): Boolean {
        val keys = keys ?: return false
        if (off || !(wantsSent || wantsEdits)) return false
        if (!HostFrame.calls(frame, keys.module, keys.request)) return false

        val head = HostFrame.read(frame) ?: return false
        val args = RequestArgs.read(frame, head, keys) ?: return false
        val target = MessageTarget.of(args.method, args.url) ?: return false
        if (if (target.edit) !wantsEdits else !wantsSent) return false
        if (args.packed) return false
        val raw = args.body()
        val body = MessageBody.read(raw) ?: return false
        // Phoenix edits a message for more than its text, such as hiding its previews
        if (target.edit && body.content == null) return false

        // Phoenix tries a failed message again. The user already said no to this one.
        if (!target.edit && body.nonce != null && synchronized(held) { body.nonce in refused }) {
            release(args.heldBack())
            return true
        }

        val id = synchronized(held) {
            if (held.size >= MAX_HELD) return false
            (next++).also { held[it] = Held(frame, args, raw, body, target.edit) }
        }
        if (!toScripts(id, target.edit, target.channel, target.message, body.fields())) {
            synchronized(held) { held.remove(id) }
            return false
        }
        if (!toldTook) {
            toldTook = true
            info("The first message went to Duskcord's scripts before Phoenix sent it")
        }
        later(ANSWER_MS) { expired(id, asked = false) }
        return true
    }

    /** A script asks the user about the message, so the answer takes as long as the user does. */
    fun wait(id: Int) {
        synchronized(held) { held[id]?.also { it.waiting = true } } ?: return
        later(ASKING_MS) { expired(id, asked = true) }
    }

    /**
     * The scripts let the message go, with [content] as its text and [flags] as its flags. Null for one of them keeps
     * what the message has.
     */
    fun send(id: Int, content: String?, flags: Long?) {
        val message = synchronized(held) { held.remove(id) } ?: return
        val body = message.body.with(content, flags)
        if (body === message.raw) {
            release(message.frame)
            return
        }
        if (!toldChanged) {
            toldChanged = true
            info("Duskcord's scripts changed a message before Phoenix sent it")
        }
        release(message.args.withBody(body))
    }

    /** A script keeps the message back. Phoenix hears that the request failed. */
    fun keep(id: Int) {
        val message = synchronized(held) { held.remove(id) } ?: return
        refuse(message)
    }

    private fun refuse(message: Held) {
        if (!message.edit) {
            message.body.nonce?.let { nonce ->
                synchronized(held) {
                    refused.addLast(nonce)
                    while (refused.size > MAX_REFUSED) refused.removeFirst()
                }
            }
        }
        if (!toldKept) {
            toldKept = true
            info("A script kept a message back, so Phoenix didn't send it")
        }
        release(message.args.heldBack())
    }

    private fun expired(id: Int, asked: Boolean) {
        val message = synchronized(held) {
            held[id]?.takeIf { it.waiting == asked }?.also { held.remove(id) }
        } ?: return

        if (asked) {
            // The user never answered the script, and without a yes the message doesn't leave
            refuse(message)
            return
        }

        release(message.frame)
        if (++silent >= MAX_SILENT) {
            off = true
            warn("Duskcord's scripts didn't answer for $silent messages, so messages leave without them until the next start")
            letGo()
        } else if (silent == 1) {
            warn("Duskcord's scripts didn't answer for a message in $ANSWER_MS ms, so it left as it was")
        }
    }

    /** Every message that waits leaves as it came, as when the scripts stop. */
    fun letGo() {
        val all = synchronized(held) { held.values.toList().also { held.clear() } }
        all.forEach { release(it.frame) }
    }

    companion object {
        /** Scripts that only change the text answer in a few milliseconds. */
        const val ANSWER_MS = 4_000L

        /** How long a question to the user may stay open. */
        const val ASKING_MS = 120_000L

        const val MAX_SILENT = 3
        const val MAX_HELD = 32
        const val MAX_REFUSED = 32
    }
}

/** The channel, and for an edit the message, that a request writes to. Null for every other request. */
internal class MessageTarget private constructor(val channel: String, val message: String?) {
    val edit get() = message != null

    companion object {
        private val path = Regex("""^https://[^/?#]+/api/v\d+/channels/(\d{1,20})/messages(?:/(\d{1,20}))?(?:\?.*)?$""")

        fun of(method: String, url: String): MessageTarget? {
            if (url.length > MAX_URL) return null
            val match = path.matchEntire(url) ?: return null
            val message = match.groups[2]?.value
            return when (method) {
                "POST" -> if (message == null) MessageTarget(match.groupValues[1], null) else null
                "PATCH" -> if (message != null) MessageTarget(match.groupValues[1], message) else null
                else -> null
            }
        }

        private const val MAX_URL = 300
    }
}
