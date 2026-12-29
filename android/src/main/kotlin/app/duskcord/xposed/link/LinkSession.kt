package app.duskcord.xposed.link

import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import java.security.SecureRandom
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

/**
 * Why a link ended. [code] is what the app gets.
 * - `UNREACHABLE`: nothing answered at the address.
 * - `WRONG_CODE`: the computer proved another code.
 * - `BUSY`: the computer has another phone.
 * - `VERSION`: the computer speaks another version of the protocol.
 * - `REFUSED`: the computer closed during the check.
 * - `PROTOCOL`: the computer sent something that isn't part of the protocol, or a frame that didn't open.
 * - `CLOSED`: the computer ended the link.
 * - `LOST`: the connection broke, or nothing came for too long.
 * - `RESTARTED`: the app's JS started again, which ends its link.
 */
internal enum class LinkError(val code: String) {
    UNREACHABLE("unreachable"),
    WRONG_CODE("wrong-code"),
    BUSY("busy"),
    VERSION("version"),
    REFUSED("refused"),
    PROTOCOL("protocol"),
    CLOSED("closed"),
    LOST("lost"),
    RESTARTED("restarted"),
}

internal sealed interface LinkState {
    data object Connecting : LinkState

    /** Connected, while both sides prove that they know the code. */
    data object Checking : LinkState

    data class Linked(val computer: String, val since: Long) : LinkState

    /** `error` is `null` when the phone ended the link. */
    data class Closed(val error: LinkError?, val detail: String? = null) : LinkState
}

internal class LinkTimeouts(
    val connectMs: Int = 5_000,
    /** Time for the whole check, with the work of stretching the code. */
    val handshakeMs: Long = 20_000,
    /** How often a linked session looks at the time while it waits for a line. */
    val tickMs: Int = 1_000,
    val pingMs: Long = 10_000,
    /** Time without a line from the computer, after which the link counts as lost. */
    val silenceMs: Long = 35_000,
)

/**
 * One link to a computer: connects, checks the code with the computer, then passes messages both ways until either
 * side ends it. Runs on threads of its own. Listeners hear of each change, also from those threads.
 */
internal class LinkSession(
    private val target: InetSocketAddress,
    private val code: String,
    private val listener: Listener,
    private val socketFactory: () -> Socket = ::LinkSocket,
    private val timeouts: LinkTimeouts = LinkTimeouts(),
    private val iterations: Int = LinkCrypto.KEY_ITERATIONS,
    private val clock: () -> Long = System::currentTimeMillis,
    private val random: SecureRandom = SecureRandom(),
) {
    interface Listener {
        fun onState(session: LinkSession, state: LinkState)
        fun onMessage(session: LinkSession, text: String)

        /** Asked about once a second while linked. `false` ends the link, as the app's JS started again. */
        fun shouldStay(session: LinkSession): Boolean = true
    }

    @Volatile
    var state: LinkState = LinkState.Connecting
        private set

    private val socket = socketFactory()
    private val closed = AtomicBoolean(false)
    private val outbox = LinkedBlockingQueue<String>(MAX_OUTBOX)

    @Volatile
    private var lastSent = 0L

    fun start() {
        thread(name = "duskcord-link", isDaemon = true) { run() }
    }

    /** Queues messages for the computer. Returns `false` when they can't go, while not linked or with a full queue. */
    fun send(texts: List<String>): Boolean {
        if (state !is LinkState.Linked) return false
        if (texts.any { it.toByteArray().size > MAX_MESSAGE_BYTES }) return false
        if (outbox.remainingCapacity() < texts.size) return false
        return texts.all { outbox.offer(it) }
    }

    /** Ends the link. Does nothing once it ended. */
    fun close(error: LinkError? = null, detail: String? = null) {
        if (!closed.compareAndSet(false, true)) return
        state = LinkState.Closed(error, detail?.take(MAX_DETAIL))
        runCatching { socket.close() }
        outbox.clear()
        outbox.offer(STOP)
        listener.onState(this, state)
    }

    private fun setState(next: LinkState) {
        if (closed.get()) return
        state = next
        listener.onState(this, next)
    }

    private fun run() {
        try {
            try {
                socket.connect(target, timeouts.connectMs)
            } catch (e: IOException) {
                return close(LinkError.UNREACHABLE, e.javaClass.simpleName)
            }
            socket.tcpNoDelay = true
            socket.keepAlive = true

            val input = LineReader(socket.getInputStream(), MAX_LINE_BYTES)
            val output = socket.getOutputStream()
            val (sealer, opener) = handshake(input, output) ?: return
            startWriter(output, sealer)
            readFrames(input, opener)
        } catch (e: EOFException) {
            close(if (state is LinkState.Linked) LinkError.CLOSED else LinkError.REFUSED)
        } catch (e: LineTooLongException) {
            close(LinkError.PROTOCOL, "Line too long")
        } catch (e: IOException) {
            close(LinkError.LOST, e.javaClass.simpleName)
        } catch (e: Exception) {
            close(LinkError.PROTOCOL, e.javaClass.simpleName)
        }
    }

    /** Proves the code both ways. Returns `null` after it closed the session. */
    private fun handshake(input: LineReader, output: OutputStream): Pair<FrameSealer, FrameOpener>? {
        val deadline = clock() + timeouts.handshakeMs
        fun nextLine(): String {
            val left = deadline - clock()
            if (left <= 0) throw SocketTimeoutException("Check took too long")
            socket.soTimeout = left.toInt()
            return input.readLine()
        }

        val phoneNonce = ByteArray(LinkCrypto.NONCE_BYTES).also(random::nextBytes)
        writeLine(output, step("hello") { put("nonce", LinkCrypto.encode(phoneNonce)) })
        setState(LinkState.Checking)

        val challenge = parseObject(nextLine()) ?: return null.also { close(LinkError.PROTOCOL, "Not a step") }
        val protocol = challenge["duskcordLink"]?.jsonPrimitive?.intOrNull
        when (challenge["step"]?.jsonPrimitive?.contentOrNull) {
            "busy" -> return null.also { close(LinkError.BUSY) }
            "unsupported" -> return null.also { close(LinkError.VERSION) }
        }
        if (protocol != LinkCrypto.PROTOCOL) return null.also { close(LinkError.VERSION) }

        val computerNonce = LinkCrypto.decode(challenge.string("nonce"), LinkCrypto.NONCE_BYTES)
        val salt = LinkCrypto.decode(challenge.string("salt"), LinkCrypto.SALT_BYTES)
        val proof = LinkCrypto.decode(challenge.string("proof"), LinkCrypto.PROOF_BYTES)
        if (challenge.string("step") != "challenge" || computerNonce == null || salt == null || proof == null)
            return null.also { close(LinkError.PROTOCOL, "Not a challenge") }

        val keys = LinkCrypto.deriveKeys(code, salt, phoneNonce, computerNonce, iterations)
        if (!LinkCrypto.sameBytes(proof, keys.computerProof)) return null.also { close(LinkError.WRONG_CODE) }

        writeLine(output, step("proof") { put("proof", LinkCrypto.encode(keys.phoneProof)) })

        val opener = FrameOpener(keys.toPhone)
        val welcome = parseObject(opener.open(nextLine()))
        val name = welcome?.string("name")
        if (welcome?.string("type") != "welcome" || name == null)
            return null.also { close(LinkError.PROTOCOL, "No welcome") }

        socket.soTimeout = timeouts.tickMs
        setState(LinkState.Linked(name.take(MAX_NAME), clock()))
        return FrameSealer(keys.toComputer) to opener
    }

    private fun readFrames(input: LineReader, opener: FrameOpener) {
        var lastHeard = clock()
        while (!closed.get()) {
            val line = try {
                input.readLine()
            } catch (_: SocketTimeoutException) {
                null
            }

            val now = clock()
            if (line != null) {
                lastHeard = now
                val text = try {
                    opener.open(line)
                } catch (e: Exception) {
                    return close(LinkError.PROTOCOL, "Frame didn't open")
                }
                if (parseObject(text)?.string("type") != "ping") listener.onMessage(this, text)
            }

            if (!listener.shouldStay(this)) return close(LinkError.RESTARTED)
            if (now - lastHeard > timeouts.silenceMs) return close(LinkError.LOST, "Silence")
            if (now - lastSent > timeouts.pingMs) outbox.offer(PING)
        }
    }

    private fun startWriter(output: OutputStream, sealer: FrameSealer) {
        lastSent = clock()
        thread(name = "duskcord-link-writer", isDaemon = true) {
            try {
                while (!closed.get()) {
                    val text = outbox.poll(1, TimeUnit.SECONDS) ?: continue
                    if (text === STOP) break
                    writeLine(output, sealer.seal(text))
                    lastSent = clock()
                }
            } catch (e: IOException) {
                close(LinkError.LOST, e.javaClass.simpleName)
            } catch (_: InterruptedException) {
            }
        }
    }

    private fun writeLine(output: OutputStream, line: String) {
        output.write((line + "\n").toByteArray())
        output.flush()
    }

    private fun step(name: String, fill: JsonObjectBuilder.() -> Unit) =
        buildJsonObject {
            put("duskcordLink", LinkCrypto.PROTOCOL)
            put("step", name)
            fill()
        }.toString()

    private fun parseObject(text: String): JsonObject? =
        runCatching { Json.parseToJsonElement(text).jsonObject }.getOrNull()

    private fun JsonObject.string(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

    companion object {
        /** Longest line read, in bytes. */
        const val MAX_LINE_BYTES = 2 * 1024 * 1024

        /** Longest message sent, in bytes. */
        const val MAX_MESSAGE_BYTES = 1024 * 1024

        /** Messages that may wait to go out. */
        const val MAX_OUTBOX = 256

        private const val MAX_DETAIL = 120
        private const val MAX_NAME = 64

        private const val PING = """{"type":"ping"}"""

        /** Tells the writer to stop. Compared by identity, so no message can be it. */
        private val STOP = String(charArrayOf('s'))
    }
}

internal class LineTooLongException : IOException("Line too long")

/**
 * Reads lines of UTF-8 text. Keeps a line that is half read when the socket's timeout passes, so that the next call
 * goes on with it. Throws [LineTooLongException] past [maxBytes], and [EOFException] at the end.
 */
internal class LineReader(private val input: InputStream, private val maxBytes: Int) {
    private val line = ByteArrayOutputStream()
    private val buffer = ByteArray(8192)
    private var start = 0
    private var end = 0

    fun readLine(): String {
        while (true) {
            while (start < end) {
                val byte = buffer[start++]
                if (byte == '\n'.code.toByte()) {
                    val text = line.toString(Charsets.UTF_8.name()).removeSuffix("\r")
                    line.reset()
                    return text
                }
                if (line.size() >= maxBytes) throw LineTooLongException()
                line.write(byte.toInt())
            }
            val read = input.read(buffer)
            if (read < 0) throw EOFException()
            start = 0
            end = read
        }
    }
}
