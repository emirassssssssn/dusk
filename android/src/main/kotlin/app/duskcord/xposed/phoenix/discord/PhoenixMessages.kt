package app.duskcord.xposed.phoenix.discord

import app.duskcord.xposed.phoenix.wire.HostNames

/**
 * What Duskcord's scripts get of Discord in Phoenix: the message that the user sends or edits, before it leaves,
 * what Discord's gateway tells about messages, the messages that Phoenix loads for a chat, and a hint of the chat
 * that is open. See `docs/phoenix.md`.
 *
 * Phoenix keeps all of Discord in its core, out of reach of scripts. But the core asks its Java side for every
 * request and gets every reply and every message of the gateway from it, and Duskcord stands at that door, see
 * [OutgoingMessages], [GatewayFeed], [IncomingMessages], [MessageReplies], [ChannelHints], [OwnVoice] and
 * [Presences]. The layer for Phoenix turns them into what plugins know from the other client: Discord's `sendMessage`,
 * its events and its stores.
 *
 * The message rules of style sheets need to know who wrote a message. [facts] keeps that for them, whether scripts
 * ask for messages or not.
 *
 * Duskcord never reads a header of a request, where the user's sign-in is, and never reads what the core sends to the
 * gateway. Nothing of a message goes to the log file.
 *
 * [scripts] calls a function of the layer and tells whether the scripts can get the call. [release] gives a frame to
 * Phoenix's Java side from another thread, for the core that [call] got it from. [later] runs something after a time,
 * and [work] away from the caller's thread. [hand] is like [work], and runs also after this part of Duskcord stopped,
 * as messages of Discord can wait for it.
 */
internal class PhoenixMessages(
    private val info: (String) -> Unit,
    private val warn: (String) -> Unit,
    private val clock: () -> Long,
    release: (frame: ByteArray, from: Any?) -> Unit,
    private val later: (delayMs: Long, work: () -> Unit) -> Unit,
    work: (() -> Unit) -> Unit,
    hand: (() -> Unit) -> Unit = work,
) {
    @Volatile
    private var scripts: ((method: String, args: List<Any?>) -> Boolean)? = null

    @Volatile
    private var guard: MessagesGuard? = null

    /** The number of the event that brings a message of the gateway. -1 until it is known. */
    @Volatile
    private var gatewayEvent = -1

    /** Stopped for this run. */
    @Volatile
    var stopped = false
        private set

    private var trialStart = -1L
    private var uses = 0
    private var proven = false

    /** Who wrote the messages that came by, for the message rules of style sheets. */
    val facts = MessageFacts()

    private val outgoing = OutgoingMessages(
        toScripts = { id, edit, channel, message, fields ->
            call("outgoing", listOf(id.toDouble(), edit, channel, message, fields)).also { if (it) used() }
        },
        release = release,
        later = later,
        info = info,
        warn = warn,
    )

    private val feed: GatewayFeed = GatewayFeed(
        toScripts = { kind, text, waits ->
            call("event", if (waits > 0) listOf(kind, text, waits.toDouble()) else listOf(kind, text)).also { if (it) used() }
        },
        ready = { ready -> call("ready", listOf(ready.user, ready.guilds, ready.channels)) },
        work = work,
        info = info,
        noted = { kind, body -> if (kind == GatewayFeed.VOICE) voice.changed(body) else MessageFactsReader.event(body, facts) },
        learned = { ready ->
            MessageFactsReader.ready(ready, facts)
            voice.began(ready)
            presences.began(ready)
        },
        seen = { kind, body -> presences.read(kind, body) },
    )

    /** Who is online and on which kinds of device, for scripts that ask. */
    val presences: Presences = Presences { users -> if (feed.on) call("presences", listOf(users)) }

    private val voice: OwnVoice = OwnVoice(info) { channel -> if (feed.on) call("voice", listOf(channel)) }

    private val incoming = IncomingMessages(hand, later, info, warn)

    private val replies = MessageReplies(
        facts = facts,
        toScripts = { kind, channel, text, page -> call("loaded", listOf(kind, channel, text, page)).also { if (it) used() } },
        info = info,
        warn = warn,
    )

    private val hints = ChannelHints(
        toScripts = { kind, channel -> call("channel", listOf(kind, channel)) },
        info = info,
        warn = warn,
        clock = clock,
    )

    /**
     * Whether a call of the core could be something for the scripts, or a message that was kept back and has to stay
     * so. The hook asks before it looks at the bytes. Without the numbers of the request in this Discord no call can
     * be.
     */
    val takesCalls: Boolean
        get() = outgoing.keys != null && (outgoing.refuses ||
            !stopped && (outgoing.wantsSent || outgoing.wantsEdits || (hints.on && !hints.off) || replies.on))

    /** Whether an event of Phoenix's Java side could be something for the scripts or for the rules of style sheets. */
    val takesEvents: Boolean
        get() = if (stopped) incoming.busy else feed.on || feed.watching || replies.on

    /**
     * Lets messages go to the scripts from now on. [names] is Phoenix's table of host names. Says in the log file
     * what this Discord lacks.
     */
    fun start(names: HostNames, guard: MessagesGuard, scripts: (method: String, args: List<Any?>) -> Boolean) {
        this.guard = guard
        proven = guard.proven
        this.scripts = scripts

        val keys = RequestKeys.of(names)
        if (keys == null) warn("This Discord names its requests another way, so plugins don't see the messages that you send")
        outgoing.keys = keys
        hints.keys = keys

        val event = names.number(GATEWAY_EVENT)
        if (event == null) warn("This Discord names the gateway's event another way, so plugins don't hear of messages")
        gatewayEvent = event ?: -1
        feed.watching = event != null

        replies.keys = keys
        replies.event = names.number(MessageReplies.EVENT) ?: -1
        if (keys != null && !replies.on) {
            warn("This Discord names the replies of its requests another way, so Duskcord can't read the messages that Phoenix loads")
        }
        // Scripts that didn't ask by then never run
        later(EARLY_MS) { replies.forget() }

        if (keys != null || event != null) {
            info("Duskcord knows ${names.size} host names of Phoenix, so plugins can see messages")
        }
    }

    /** Nothing goes to the scripts anymore, and no message waits for them, see [OutgoingMessages.letGo]. */
    fun stop() {
        stopped = true
        feed.watching = false
        feed.on = false
        outgoing.wantsSent = false
        outgoing.wantsEdits = false
        hints.on = false
        replies.want(false)
        replies.forget()
        outgoing.letGo()
        incoming.kinds = emptySet()
        incoming.letGo()
    }

    /**
     * The layer says what the scripts want: `sent` and `edits` while a plugin has a patch on Discord's function for
     * it, and `events`, `loaded`, the messages that Phoenix loads, and `channel`, the hints of the open chat, once
     * the scripts run. `holds` names the kinds of the gateway's messages that a plugin has its hand on, which wait
     * for the scripts. Returns what Duskcord can give, for the layer's own status.
     */
    fun wants(spec: Map<*, *>?): Map<String, Any?> {
        if (!stopped) {
            outgoing.wantsSent = spec?.get("sent") == true
            outgoing.wantsEdits = spec?.get("edits") == true
            val starts = !feed.on
            feed.on = spec?.get("events") == true
            if (starts && feed.on) voice.again()
            replies.want(spec?.get("loaded") == true)
            hints.on = spec?.get("channel") == true
            incoming.kinds = if (feed.on) (spec?.get("holds") as? List<*>)?.filterIsInstance<String>().orEmpty().toSet() else emptySet()
        }
        return mapOf(
            "messages" to (!stopped && outgoing.keys != null && !outgoing.off),
            "events" to (!stopped && gatewayEvent >= 0),
            "loaded" to (!stopped && replies.on),
            "channel" to (!stopped && hints.keys != null && !hints.off),
        )
    }

    /** The layer's answer for the message [id]: `send` with a text and flags, `keep`, or `wait` while it asks the user. */
    fun answer(id: Int, answer: Map<*, *>?) {
        when (answer?.get("action")) {
            "send" -> outgoing.send(id, answer["content"] as? String, (answer["flags"] as? Number)?.toLong())
            "keep" -> outgoing.keep(id)
            "wait" -> outgoing.wait(id)
            // An answer that Duskcord doesn't know lets the message go as it came
            else -> outgoing.send(id, null, null)
        }
    }

    /** The layer's answer for the message of the gateway with the number [id], see [IncomingMessages.answer]. */
    fun settle(id: Int, answer: Map<*, *>?) = incoming.answer(id, answer)

    /** A plugin tells Phoenix something in the way of the gateway, see [IncomingMessages.add]. */
    fun add(kind: String, data: String): Boolean = !stopped && incoming.add(kind, data)

    /**
     * A call of the core [from]. Returns true if it now waits for the scripts or stays back, so it must not be passed
     * on.
     */
    fun call(frame: ByteArray, from: Any? = null): Boolean {
        if (!stopped) {
            // The chat of a message is told before the message
            hints.take(frame)
            replies.asked(frame)
        }
        return outgoing.take(frame, from)
    }

    /**
     * An event of a module of Phoenix's Java side for the core, by its number, with its body. [delivery] is the way
     * to the core for a message of the gateway, in a Discord where one can wait. [numbers] reads the whole numbers
     * that the event holds, which for a reply are the number of its request and the status. Returns true if the
     * message now waits, so it must not be passed on.
     */
    fun event(number: Int, body: ByteArray, delivery: (() -> Delivery)? = null, numbers: () -> IntArray? = { null }): Boolean {
        if (number < 0) return false
        if (stopped) {
            // Only the messages that waited at the stop still go to the core, and this one comes after them
            return number == gatewayEvent && delivery != null && incoming.take(null, body, delivery()) != IncomingMessages.PASSES
        }
        when (number) {
            gatewayEvent -> return gateway(body, delivery)
            replies.event -> replies.answered(numbers(), body)
        }
        return false
    }

    private fun gateway(body: ByteArray, delivery: (() -> Delivery)?): Boolean {
        val kind = GatewayFeed.kindOf(body)
        val turn = if (delivery == null) IncomingMessages.PASSES else incoming.take(kind, body, delivery())
        if (turn == IncomingMessages.PASSES) {
            feed.take(body, kind = kind)
            return false
        }

        // From here on the message is in a queue, and only the queue hands it to the core
        try {
            if (!feed.take(body, turn, kind) && turn > 0) incoming.pass(turn)
        } catch (e: Throwable) {
            warn("Duskcord failed to read a message of Discord's gateway (${e.javaClass.simpleName}), so plugins don't see messages until the next start")
            stop()
        }
        return true
    }

    private fun call(method: String, args: List<Any?>): Boolean {
        val scripts = scripts ?: return false
        return try {
            scripts(method, args)
        } catch (e: Throwable) {
            false
        }
    }

    /** Counts a message that went to the scripts for the trial of the [MessagesGuard]. */
    @Synchronized
    private fun used() {
        if (proven) return
        val guard = guard ?: return
        val now = clock()
        if (trialStart < 0) {
            trialStart = now
            guard.enter()
        }
        uses++
        if (uses >= TRIAL_USES && now - trialStart >= TRIAL_MS) {
            proven = true
            guard.prove()
            info("Messages went to Duskcord's scripts without a crash")
        }
    }

    companion object {
        /** The module of the layer for Phoenix that takes these calls, see `bundle/phoenix/discord/gateway.ts`. */
        const val MODULE = "DuskcordPhoenixDiscord"

        const val GATEWAY_EVENT = "@ws"

        /** How long replies with messages wait for scripts that don't run yet. They run about a second after Phoenix. */
        const val EARLY_MS = 60_000L

        const val TRIAL_MS = 20_000L
        const val TRIAL_USES = 5
    }
}
