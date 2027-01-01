package app.duskcord.xposed.phoenix.discord

import app.duskcord.xposed.phoenix.wire.HostNames

/**
 * What Duskcord's scripts get of Discord in Phoenix: the message that the user sends or edits, before it leaves, and
 * what Discord's gateway tells about messages. See `docs/phoenix.md`.
 *
 * Phoenix keeps all of Discord in its core, out of reach of scripts. But the core asks its Java side for every
 * request and gets every message of the gateway from it, and Duskcord stands at that door, see [OutgoingMessages]
 * and [GatewayFeed]. The layer for Phoenix turns both into what plugins know from the other client: Discord's
 * `sendMessage` and its events.
 *
 * Duskcord never reads a header of a request, where the user's sign-in is, and never reads what the core sends to the
 * gateway. Nothing of a message goes to the log file.
 *
 * [scripts] calls a function of the layer and tells whether the scripts can get the call. [release] gives a frame to
 * Phoenix's Java side from another thread, [later] runs something after a time, and [work] away from the caller's
 * thread.
 */
internal class PhoenixMessages(
    private val info: (String) -> Unit,
    private val warn: (String) -> Unit,
    private val clock: () -> Long,
    release: (frame: ByteArray) -> Unit,
    later: (delayMs: Long, work: () -> Unit) -> Unit,
    work: (() -> Unit) -> Unit,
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

    private val outgoing = OutgoingMessages(
        toScripts = { id, edit, channel, message, fields ->
            call("outgoing", listOf(id.toDouble(), edit, channel, message, fields)).also { if (it) used() }
        },
        release = release,
        later = later,
        info = info,
        warn = warn,
    )

    private val feed = GatewayFeed(
        toScripts = { kind, text -> call("event", listOf(kind, text)).also { if (it) used() } },
        ready = { ready -> call("ready", listOf(ready.user, ready.guilds, ready.channels)) },
        work = work,
        info = info,
    )

    /** Whether a call of the core could be a message for the scripts. The hook asks before it looks at the bytes. */
    val takesCalls: Boolean
        get() = !stopped && (outgoing.wantsSent || outgoing.wantsEdits)

    /** Whether a message of the gateway could go to the scripts. */
    val takesEvents: Boolean
        get() = !stopped && (feed.on || feed.watching)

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

        val event = names.number(GATEWAY_EVENT)
        if (event == null) warn("This Discord names the gateway's event another way, so plugins don't hear of messages")
        gatewayEvent = event ?: -1
        feed.watching = event != null

        if (keys != null || event != null) {
            info("Duskcord knows ${names.size} host names of Phoenix, so plugins can see messages")
        }
    }

    /** Nothing goes to the scripts anymore. Messages that wait leave as they came. */
    fun stop() {
        stopped = true
        feed.watching = false
        feed.on = false
        outgoing.wantsSent = false
        outgoing.wantsEdits = false
        outgoing.letGo()
    }

    /**
     * The layer says what the scripts want: `sent` and `edits` while a plugin has a patch on Discord's function for
     * it, and `events` once the scripts run. Returns what Duskcord can give, for the layer's own status.
     */
    fun wants(spec: Map<*, *>?): Map<String, Any?> {
        if (!stopped) {
            outgoing.wantsSent = spec?.get("sent") == true
            outgoing.wantsEdits = spec?.get("edits") == true
            feed.on = spec?.get("events") == true
        }
        return mapOf(
            "messages" to (!stopped && outgoing.keys != null && !outgoing.off),
            "events" to (!stopped && gatewayEvent >= 0),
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

    /** A call of the core. Returns true if it now waits for the scripts, so it must not be passed on. */
    fun call(frame: ByteArray): Boolean = !stopped && outgoing.take(frame)

    /** An event of a module of Phoenix's Java side for the core, by its number, with its body. */
    fun event(number: Int, body: ByteArray) {
        if (stopped || number != gatewayEvent || gatewayEvent < 0) return
        feed.take(body)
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
        const val TRIAL_MS = 20_000L
        const val TRIAL_USES = 5
    }
}
