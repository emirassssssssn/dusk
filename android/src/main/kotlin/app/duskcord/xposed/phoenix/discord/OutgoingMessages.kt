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
 * message, which leaves as it came. After some of these in a row nothing waits for them anymore, until an answer shows
 * that they only were busy. Only a script that asks the user may take longer, and a message that it keeps back fails
 * for Phoenix like a request without a connection.
 *
 * [toScripts] hands a message to the scripts and tells whether they can get it. [release] gives a frame to Phoenix's
 * Java side from another thread, for the core that [take] got it from. [later] runs something after a time.
 */
internal class OutgoingMessages(
    private val toScripts: (id: Int, edit: Boolean, channel: String, message: String?, fields: Map<String, Any?>) -> Boolean,
    private val release: (frame: ByteArray, from: Any?) -> Unit,
    private val later: (delayMs: Long, work: () -> Unit) -> Unit,
    private val info: (String) -> Unit,
    private val warn: (String) -> Unit,
) {
    private class Held(
        val frame: ByteArray,
        val from: Any?,
        val args: RequestArgs,
        val raw: ByteArray,
        val body: MessageBody,
        val edit: Boolean,
        /** How many messages in a row the scripts had lost when this one came. */
        val round: Int,
    ) {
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

    /**
     * The scripts lost messages and didn't answer since, so nothing waits for them. Only changed under the lock of
     * [held], and only set while the scripts still owe an answer, as nothing else ends it.
     */
    @Volatile
    var off = false
        private set

    /** Whether messages were kept back. Each of them stays back, whatever the scripts do in the meantime. */
    @Volatile
    var refuses = false
        private set

    /** In the order in which they came, so they also leave in it. */
    private val held = LinkedHashMap<Int, Held>()
    private val refused = ArrayDeque<String>()
    private var next = 1

    /** How many messages in a row the scripts lost. Guarded by [held]. */
    private var silent = 0
    private var toldLost = false
    private var toldOff = false
    private var toldBack = false
    private var toldTook = false
    private var toldChanged = false
    private var toldKept = false

    /** How many messages wait for the scripts. */
    val waiting: Int
        get() = synchronized(held) { held.size }

    /**
     * Looks at a call of Phoenix's core. Returns true if it is a message that now waits for the scripts, or one that
     * stays back, so the caller must not pass the call on. [from] is the core, for the time when the message leaves.
     * Runs on the core's thread for every call, so most calls cost six bytes.
     */
    fun take(frame: ByteArray, from: Any? = null): Boolean {
        val keys = keys ?: return false
        val asks = !off && (wantsSent || wantsEdits)
        if (!asks && !refuses) return false
        if (!HostFrame.calls(frame, keys.module, keys.request)) return false

        val head = HostFrame.read(frame) ?: return false
        val args = RequestArgs.read(frame, head, keys) ?: return false
        val target = MessageTarget.of(args.method, args.url) ?: return false
        val isWanted = asks && wants(target)
        if (!isWanted && (target.edit || !refuses)) return false
        if (args.packed) return false
        val raw = args.body()
        val body = MessageBody.read(raw) ?: return false
        // Phoenix edits a message for more than its text, such as hiding its previews
        if (target.edit && body.content == null) return false

        // Phoenix tries a failed message again. Nobody said yes to this one.
        if (!target.edit && body.nonce != null && synchronized(held) { body.nonce in refused }) {
            release(args.heldBack(), from)
            return true
        }
        if (!isWanted) return false

        val id = synchronized(held) {
            // Asked again: when the scripts stopped in the meantime, nothing would let this message go
            if (off || !wants(target) || held.size >= MAX_HELD) return false
            (next++).also { held[it] = Held(frame, from, args, raw, body, target.edit, silent) }
        }
        if (!toScripts(id, target.edit, target.channel, target.message, body.fields())) {
            // When it isn't there anymore, it left in the meantime, as all messages do when the scripts stop
            return synchronized(held) { held.remove(id) } == null
        }
        if (!toldTook) {
            toldTook = true
            info("The first message went to Duskcord's scripts before Phoenix sent it")
        }
        later(ANSWER_MS) { expired(id, asked = false) }
        return true
    }

    private fun wants(target: MessageTarget) = if (target.edit) wantsEdits else wantsSent

    /** The scripts said something about a message. Also an answer that comes too late shows that they are there. */
    private fun answered() {
        val wasOff = synchronized(held) {
            silent = 0
            off.also { off = false }
        }
        if (!wasOff || toldBack) return
        toldBack = true
        info("Duskcord's scripts answer again, so messages wait for them as before")
    }

    /** A script asks the user about the message, so the answer takes as long as the user does. */
    fun wait(id: Int) {
        answered()
        synchronized(held) { held[id]?.also { it.waiting = true } } ?: return
        later(ASKING_MS) { expired(id, asked = true) }
    }

    /**
     * The scripts let the message go, with [content] as its text and [flags] as its flags. Null for one of them keeps
     * what the message has.
     */
    fun send(id: Int, content: String?, flags: Long?) {
        answered()
        val message = synchronized(held) { held.remove(id) } ?: return
        val body = message.body.with(content, flags)
        if (body === message.raw) {
            release(message.frame, message.from)
            return
        }
        if (!toldChanged) {
            toldChanged = true
            info("Duskcord's scripts changed a message before Phoenix sent it")
        }
        release(message.args.withBody(body), message.from)
    }

    /** A script keeps the message back. Phoenix hears that the request failed. */
    fun keep(id: Int) {
        answered()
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
                refuses = true
            }
        }
        if (!toldKept) {
            toldKept = true
            info("A script kept a message back, so Phoenix didn't send it")
        }
        release(message.args.heldBack(), message.from)
    }

    private fun expired(id: Int, asked: Boolean) {
        var lost = 0
        val message = synchronized(held) {
            val message = held[id]?.takeIf { it.waiting == asked } ?: return
            held.remove(id)
            if (!asked) {
                // Messages that waited at the same time are lost together, which counts once
                if (message.round == silent) ++silent
                lost = silent
                // The answer for this message is still to come, and it ends this again
                if (lost >= MAX_SILENT) off = true
            }
            message
        }

        if (asked) {
            // The user never answered the script, and without a yes the message doesn't leave
            refuse(message)
            return
        }

        release(message.frame, message.from)
        if (lost >= MAX_SILENT) {
            if (!toldOff) {
                toldOff = true
                warn("Duskcord's scripts didn't answer for messages $lost times in a row, so messages leave without them until the scripts answer again")
            }
            letGo()
        } else if (!toldLost) {
            toldLost = true
            warn("Duskcord's scripts didn't answer for a message in $ANSWER_MS ms, so it left as it was")
        }
    }

    /**
     * No message waits any longer, as when the scripts stop. Each one leaves as it came, except for the ones that a
     * script just asks the user about: nobody said yes to these.
     */
    fun letGo() {
        val all = synchronized(held) { held.values.toList().also { held.clear() } }
        for (message in all) if (message.waiting) refuse(message) else release(message.frame, message.from)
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
