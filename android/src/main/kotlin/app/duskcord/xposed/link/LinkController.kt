package app.duskcord.xposed.link

import java.lang.ref.WeakReference
import java.net.InetSocketAddress
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.serialization.Serializable

/** What the app reads of the link. */
@Serializable
internal data class LinkSnapshot(
    /** `idle`, `connecting`, `checking`, `linked` or `closed`. */
    val state: String,
    /** The computer's address, such as `192.168.1.20:4041`. */
    val address: String? = null,
    /** Name that the computer gave itself. */
    val computer: String? = null,
    /** When the link started, in milliseconds since 1970. */
    val since: Long? = null,
    /** Why it ended, one of the codes of [LinkError]. */
    val error: String? = null,
    val detail: String? = null,
    /** Messages from the computer since the last read, oldest first. */
    val messages: List<String> = emptyList(),
    /** Whether the link can start again with the last address and code, kept while the app runs. */
    val canRelink: Boolean = false,
    /** Set in one read only: the one after the link ended because the app's JS started again. */
    val restarted: Boolean = false,
)

/** Result of [LinkController.connect]: `null` when the link starts, else what is wrong. */
internal object ConnectError {
    const val INVALID_ADDRESS = "invalid-address"
    const val NOT_LOCAL = "not-local"
    const val INVALID_CODE = "invalid-code"
}

/**
 * The link of this run of the app, for the bridge methods. At most one at a time.
 *
 * A link belongs to the React instance that started it. When the app's JS starts again, the link ends, so that a
 * computer never stays linked without the app showing it. The last address and code stay in memory, never on disk,
 * so that the app can offer to link again.
 */
internal class LinkController(
    private val currentInstance: () -> Any?,
    /** Tells JS that there is something new to read. */
    private val notify: (instance: Any) -> Unit,
    private val startSession: (InetSocketAddress, String, LinkSession.Listener) -> LinkSession = { target, code, listener ->
        LinkSession(target, code, listener).also { it.start() }
    },
) : LinkSession.Listener {
    private var session: LinkSession? = null
    private var owner: WeakReference<Any>? = null
    private var last: Pair<InetSocketAddress, String>? = null
    private val inbox = ArrayDeque<String>()
    private var inboxBytes = 0L
    private var restartUnseen = false
    private val signaled = AtomicBoolean(false)

    @Synchronized
    fun connect(address: String, code: String): String? {
        val target = when (val read = readLinkTarget(address)) {
            is LinkTarget.Valid -> read.address
            LinkTarget.Invalid -> return ConnectError.INVALID_ADDRESS
            LinkTarget.NotLocal -> return ConnectError.NOT_LOCAL
        }
        val normalized = LinkCrypto.normalizeCode(code) ?: return ConnectError.INVALID_CODE
        start(target, normalized)
        return null
    }

    /** Links again with the last address and code. Returns `false` without them. */
    @Synchronized
    fun relink(): Boolean {
        val (target, code) = last ?: return false
        start(target, code)
        return true
    }

    private fun start(target: InetSocketAddress, code: String) {
        session?.close()
        inbox.clear()
        inboxBytes = 0
        restartUnseen = false
        owner = currentInstance()?.let(::WeakReference)
        last = target to code
        session = startSession(target, code, this)
    }

    @Synchronized
    fun take(): LinkSnapshot {
        endIfRestarted()
        signaled.set(false)

        val messages = inbox.toList()
        inbox.clear()
        inboxBytes = 0
        val restarted = restartUnseen
        restartUnseen = false

        val current = session ?: return LinkSnapshot("idle", canRelink = last != null)
        val address = last?.first?.let(::formatAddress)
        return when (val state = current.state) {
            LinkState.Connecting -> LinkSnapshot("connecting", address)
            LinkState.Checking -> LinkSnapshot("checking", address)
            is LinkState.Linked -> LinkSnapshot("linked", address, state.computer, state.since, messages = messages)
            is LinkState.Closed -> LinkSnapshot(
                "closed",
                address,
                error = state.error?.code,
                detail = state.detail,
                // Nothing that came before the end runs, also when the session ended a moment before it told us
                messages = emptyList(),
                canRelink = last != null,
                restarted = restarted,
            )
        }
    }

    @Synchronized
    fun send(texts: List<String>): Boolean {
        endIfRestarted()
        return session?.send(texts) ?: false
    }

    fun close() {
        synchronized(this) { session }?.close()
    }

    private fun isOwnerCurrent(): Boolean {
        val instance = owner?.get() ?: return false
        return instance === currentInstance()
    }

    private fun endIfRestarted() {
        val current = session ?: return
        if (current.state !is LinkState.Closed && !isOwnerCurrent()) current.close(LinkError.RESTARTED)
    }

    override fun onState(session: LinkSession, state: LinkState) {
        val isCurrent = synchronized(this) {
            val isCurrent = session === this.session
            // Nothing that came before the end runs, as no answer could go back
            if (isCurrent && state is LinkState.Closed) {
                inbox.clear()
                inboxBytes = 0
                if (state.error == LinkError.RESTARTED) restartUnseen = true
            }
            isCurrent
        }
        if (isCurrent) signal()
    }

    override fun onMessage(session: LinkSession, text: String) {
        synchronized(this) {
            if (session !== this.session) return
            inboxBytes += text.length
            if (inbox.size >= MAX_INBOX || inboxBytes > MAX_INBOX_BYTES) {
                session.close(LinkError.PROTOCOL, "Too many messages at once")
                return
            }
            inbox.addLast(text)
        }
        signal()
    }

    override fun shouldStay(session: LinkSession): Boolean = synchronized(this) { isOwnerCurrent() }

    /** Tells JS once until it reads, however many changes come. */
    private fun signal() {
        if (!signaled.compareAndSet(false, true)) return
        val instance = currentInstance()
        if (instance == null) signaled.set(false) else runCatching { notify(instance) }
    }

    private companion object {
        const val MAX_INBOX = 1_000
        const val MAX_INBOX_BYTES = 8L * 1024 * 1024

        fun formatAddress(target: InetSocketAddress): String {
            val host = target.address.hostAddress ?: target.hostString
            return if (':' in host) "[$host]:${target.port}" else "$host:${target.port}"
        }
    }
}
