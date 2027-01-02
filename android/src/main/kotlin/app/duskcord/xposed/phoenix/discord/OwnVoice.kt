package app.duskcord.xposed.phoenix.discord

/**
 * Tells Duskcord's scripts which voice channel this device is in.
 *
 * Phoenix keeps that in its core. Discord's gateway tells of everyone who joins or leaves voice, with the session of
 * their device, and the first message of a connection names the session of this one. The two are compared here. The
 * session stays in memory: neither the scripts nor the log get it. What the gateway tells of other people is dropped.
 */
internal class OwnVoice(private val info: (String) -> Unit, private val tell: (channel: String?) -> Unit) {
    private var user: String? = null
    private var session: String? = null
    private var channel: String? = null
    private var toldFirst = false

    /** A connection to the gateway began. With another session than before, Discord ended the voice of the old one. */
    fun began(ready: Ready) {
        val left = synchronized(this) {
            user = ready.user?.get("id") as? String
            if (session == ready.session) return
            session = ready.session
            (channel != null).also { channel = null }
        }
        if (left) tell(null)
    }

    /** Reads a message of the gateway about the voice of somebody: `{"t": "VOICE_STATE_UPDATE", "d": {...}}`. */
    fun changed(body: ByteArray) {
        var who: String? = null
        var device: String? = null
        var joined: String? = null
        try {
            val scan = JsonScan(body)
            if (!scan.atObject) return
            scan.members { name ->
                if (name == "d" && scan.atObject) {
                    scan.members { part ->
                        when (part) {
                            "user_id" -> who = scan.stringOrNull()
                            "session_id" -> device = scan.stringOrNull()
                            "channel_id" -> joined = scan.stringOrNull()
                            else -> scan.skip()
                        }
                    }
                } else {
                    scan.skip()
                }
            }
        } catch (e: JsonShapeException) {
            return
        } catch (e: IndexOutOfBoundsException) {
            return
        }

        val now = synchronized(this) {
            if (who == null || who != user || session == null) return
            // The user can be in voice with one device. When another one joins, this one is out.
            val isThisDevice = device == session
            if (!isThisDevice && joined == null) return
            val now = joined.takeIf { isThisDevice }
            if (now == channel) return
            channel = now
            now
        }
        if (!toldFirst) {
            toldFirst = true
            info("This device joined a voice channel, and plugins can hear of it")
        }
        tell(now)
    }

    /** Scripts that just started hear of the channel that this device is in already. */
    fun again() {
        synchronized(this) { channel }?.let(tell)
    }
}
