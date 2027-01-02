package app.duskcord.xposed.phoenix.discord

import java.nio.charset.StandardCharsets

/** A message of Discord's gateway on its way to Phoenix's core, which the bridge's hook can stop. */
internal interface Delivery {
    /** Gives the core the message, with this [body]: the one that came, or what a plugin made of it. */
    fun pass(body: ByteArray)

    /** The core never gets the message. What Phoenix does after its core took one happens all the same. */
    fun drop()

    /** Gives the core a message that never came from the gateway. */
    fun add(body: ByteArray)
}

/**
 * Lets plugins keep back or change what Discord's gateway tells, before Phoenix's core gets it.
 *
 * In the other client every message of the gateway becomes an action, and a plugin can keep an action back or change
 * it. That is how a deleted message stays in the chat. Phoenix's Java side hands the messages of the gateway to its
 * core, and Duskcord stands at that door. A message of a kind that a plugin has its hand on waits here while the
 * scripts look at it. Then the core gets it as it came, gets it with what a plugin changed, or never hears of it.
 *
 * Whatever comes after a message that waits also waits, so the core gets everything in the order of the gateway.
 * Scripts that say nothing in [ANSWER_MS] lose the message, which goes on as it came. After some of these in a row
 * nothing waits for them anymore, until an answer shows that they only were busy.
 *
 * Phoenix counts the bytes that its core didn't take yet, and closes the connection when they are too many. So a
 * message that the core never gets still has to count as taken, see [Delivery.drop].
 *
 * [hand] runs something away from the threads of the scripts and of the gateway, one after the other. It has to run
 * it even after the scripts failed, as messages of Discord wait for it. [later] runs something after a time.
 */
internal class IncomingMessages(
    private val hand: (() -> Unit) -> Unit,
    private val later: (delayMs: Long, work: () -> Unit) -> Unit,
    private val info: (String) -> Unit,
    private val warn: (String) -> Unit,
) {
    /** [round] is how many messages in a row the scripts had lost when this one came. */
    private class Waiting(val id: Int, val kind: String?, val delivery: Delivery, val body: ByteArray, val round: Int) {
        /** Goes on when its turn comes. One that only waits for its turn is ready from the start. */
        var ready = id == 0
        var dropped = false
        var changed: ByteArray? = null

        /** Never came from the gateway. */
        var added = false
    }

    /** The kinds that a plugin has its hand on. Only these wait for the scripts. */
    @Volatile
    var kinds: Set<String> = emptySet()
        set(value) {
            field = value intersect KINDS
        }

    /**
     * The scripts lost messages and didn't answer since, so nothing waits for them. Only changed under the lock of
     * [queue], and only set while the scripts still owe an answer, as nothing else ends it.
     */
    @Volatile
    var off = false
        private set

    private val queue = ArrayDeque<Waiting>()

    /** Whether the worker hands messages to the core right now. Guarded by [queue], as everything below. */
    private var handing = false
    private var next = 1
    private var silent = 0
    private var last: Delivery? = null
    private var sequence: Long? = null

    private val told = HashSet<String>()

    /** How many messages wait. */
    val waiting: Int
        get() = synchronized(queue) { queue.size }

    /** Whether messages are still on their way to the core, so whatever comes now has to go through [take]. */
    val busy: Boolean
        get() = synchronized(queue) { handing || queue.isNotEmpty() }

    /**
     * Looks at a message of the gateway before the core gets it. Returns [PASSES] for one that goes on at once, 0 for
     * one that waits for its turn, or the number by which the scripts answer for it. The caller must not pass on one
     * that waits.
     */
    fun take(kind: String?, body: ByteArray, delivery: Delivery): Int {
        var isTooMany = false
        val id = synchronized(queue) {
            val asks = !off && kind != null && kind in kinds && body.size <= GatewayFeed.MAX_BYTES
            if (kind != null) {
                last = delivery
                GatewayText.sequenceOf(body)?.let { sequence = it }
            }
            if (!asks && queue.isEmpty() && !handing) return PASSES

            val id = if (asks) next++ else 0
            queue += Waiting(id, kind, delivery, body, silent)
            // Once every message has its answer, only the worker is behind, and it catches up by itself
            if (!off && queue.size > MAX_WAITING && queue.any { !it.ready }) {
                off = true
                isTooMany = true
            }
            id
        }
        if (id > 0) later(ANSWER_MS) { expired(id) }
        if (isTooMany) goOn("many", "More than $MAX_WAITING messages of Discord's gateway waited for Duskcord's scripts")
        return id
    }

    /** Just turned [off]: nothing waits for the scripts until they answer again. */
    private fun goOn(key: String, reason: String) {
        tellOnce(key, "$reason, so they go on without them until the scripts answer again", warn)
        letGo()
    }

    /** The message goes on as it came, as when the scripts can't get it. */
    fun pass(id: Int) = settle(id) {}

    /**
     * The scripts say what happens with the message [id]: `drop` keeps it from the core, `change` gives the core
     * `data` in the place of what the message told, and everything else lets it go as it came.
     */
    fun answer(id: Int, answer: Map<*, *>?) {
        // Also an answer that comes too late shows that they are there
        val wasOff = synchronized(queue) {
            silent = 0
            off.also { off = false }
        }
        if (wasOff) tellOnce("back", "Duskcord's scripts answer again, so messages of Discord's gateway wait for them as before")
        settle(id) { waiting ->
            when (answer?.get("action")) {
                "drop" -> {
                    waiting.dropped = true
                    tellOnce("drop ${waiting.kind}", "A plugin kept a message of Discord's gateway back (${waiting.kind}), so Phoenix doesn't hear of it")
                }

                "change" -> {
                    waiting.changed = (answer["data"] as? String)?.let { GatewayText.with(waiting.body, it) }
                    if (waiting.changed == null) {
                        tellOnce("unreadable", "A plugin changed a message of Discord's gateway into something that Duskcord can't write, so it went on as it came")
                    } else {
                        tellOnce("change ${waiting.kind}", "A plugin changed a message of Discord's gateway (${waiting.kind}) before Phoenix got it")
                    }
                }
            }
        }
    }

    /**
     * A plugin tells Phoenix something the way the gateway would, such as a message that only the user sees. [data]
     * is what the message of the gateway holds, as JSON. Returns whether the core gets it.
     */
    fun add(kind: String, data: String): Boolean {
        if (kind !in KINDS || data.length > GatewayFeed.MAX_BYTES) return false
        synchronized(queue) {
            // Before the first message of the gateway there is nobody to tell it to
            val delivery = last ?: return false
            val body = GatewayText.of(kind, sequence, data) ?: return false
            queue += Waiting(0, kind, delivery, body, silent).also { it.added = true }
        }
        tellOnce("add $kind", "A plugin told Phoenix something of its own in the way of Discord's gateway ($kind)")
        hand(::handOn)
        return true
    }

    private inline fun settle(id: Int, decide: (Waiting) -> Unit) {
        synchronized(queue) {
            val waiting = queue.firstOrNull { it.id == id && !it.ready } ?: return
            decide(waiting)
            waiting.ready = true
        }
        hand(::handOn)
    }

    private fun expired(id: Int) {
        val lost = synchronized(queue) {
            val waiting = queue.firstOrNull { it.id == id && !it.ready } ?: return
            // Messages that waited at the same time are lost together, which counts once
            if (waiting.round == silent) ++silent
            // The answer for this message is still to come, and it ends this again
            if (silent >= MAX_SILENT) off = true
            silent
        }
        pass(id)
        if (lost >= MAX_SILENT) {
            goOn("silent", "Duskcord's scripts didn't answer for messages of Discord's gateway $lost times in a row")
        } else {
            tellOnce("lost", "Duskcord's scripts didn't answer for a message of Discord's gateway in $ANSWER_MS ms, so it went on as it came", warn)
        }
    }

    /** Every message that waits goes on as it came, as when the scripts stop. */
    fun letGo() {
        synchronized(queue) {
            if (queue.isEmpty()) return
            queue.forEach { it.ready = true }
        }
        hand(::handOn)
    }

    /**
     * Hands the core every message whose turn it is. Runs through [hand], so never twice at a time. The core's queue
     * is never touched while this holds the lock, as the gateway's own thread waits for it.
     */
    private fun handOn() {
        while (true) {
            val first = synchronized(queue) {
                val first = queue.firstOrNull()
                handing = first?.ready == true
                if (first == null || !handing) return
                queue.removeFirst()
            }
            try {
                when {
                    first.added -> first.delivery.add(first.body)
                    first.dropped -> first.delivery.drop()
                    else -> first.delivery.pass(first.changed ?: first.body)
                }
            } catch (e: Throwable) {
                // Only the kind of the error. Its text could hold a piece of a message.
                tellOnce("failed", "A message of Discord's gateway that waited for Duskcord's scripts didn't reach Phoenix (${(e.cause ?: e).javaClass.simpleName})")
            }
        }
    }

    private fun tellOnce(key: String, line: String, tell: (String) -> Unit = info) {
        if (synchronized(told) { told.add(key) }) tell(line)
    }

    companion object {
        /** What [take] returns for a message that goes on at once. */
        const val PASSES = -1

        /** The kinds that can wait, or that a plugin can tell. Each one is about messages of a chat. */
        val KINDS = setOf("MESSAGE_CREATE", "MESSAGE_UPDATE", "MESSAGE_DELETE", "MESSAGE_DELETE_BULK")

        /** Scripts answer in a few milliseconds, unless they are busy. */
        const val ANSWER_MS = 700L

        /** After this many times in a row without an answer, nothing waits until one comes. */
        const val MAX_SILENT = 3
        const val MAX_WAITING = 500
    }
}

/** Writes messages in the way of Discord's gateway: one that came with other data, or a new one. */
internal object GatewayText {
    /** [body] with [data] in the place of what it told, or null if [data] is no JSON object or [body] has no place for it. */
    fun with(body: ByteArray, data: String): ByteArray? {
        val bytes = data.toByteArray(StandardCharsets.UTF_8)
        if (!isObject(bytes)) return null
        return read {
            val scan = JsonScan(body)
            if (!scan.atObject) return null
            scan.members { name ->
                val from = scan.skip()
                if (name == "d") return body.copyOfRange(0, from) + bytes + body.copyOfRange(scan.pos, body.size)
            }
            null
        }
    }

    /** A message of the gateway of this [kind], with the number of the last one that came, so Phoenix counts on from there. */
    fun of(kind: String, sequence: Long?, data: String): ByteArray? {
        if (!isObject(data.toByteArray(StandardCharsets.UTF_8))) return null
        return """{"t":${JsonScan.quote(kind)},"s":${sequence ?: "null"},"op":0,"d":$data}""".toByteArray(StandardCharsets.UTF_8)
    }

    /** The number that the gateway gave the message, or null for one without a number. */
    fun sequenceOf(body: ByteArray): Long? = read {
        val scan = JsonScan(body)
        if (!scan.atObject) return null
        // Discord writes the number near the start, so this rarely passes the whole message
        scan.members { name -> if (name == "s") return scan.plain().toLongOrNull() else scan.skip() }
        null
    }

    private fun isObject(bytes: ByteArray): Boolean = read {
        val scan = JsonScan(bytes)
        if (!scan.atObject) return false
        scan.skip()
        scan.peek() == -1
    } == true

    private inline fun <T> read(block: () -> T?): T? = try {
        block()
    } catch (e: JsonShapeException) {
        null
    } catch (e: IndexOutOfBoundsException) {
        null
    }
}
