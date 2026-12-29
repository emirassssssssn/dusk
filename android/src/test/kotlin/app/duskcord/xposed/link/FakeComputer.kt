package app.duskcord.xposed.link

import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.SecureRandom
import java.util.Collections
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

internal const val TEST_CODE = "K7QM2XR9HT4P"

/** Fewer rounds than the real ones, so that tests stay quick. Both sides use the same. */
internal const val TEST_ITERATIONS = 1_000

/** The computer's side of the protocol, as `deno run link` speaks it, written again for the tests. */
internal class FakeComputer(private val code: String = TEST_CODE) : AutoCloseable {
    private val server = ServerSocket(0, 50, InetAddress.getLoopbackAddress())
    // Held, so that a test that drops a connection doesn't lose it to the garbage collector, which closes its socket
    private val accepted = Collections.synchronizedList(mutableListOf<Socket>())
    val address: InetSocketAddress get() = InetSocketAddress(InetAddress.getLoopbackAddress(), server.localPort)

    inner class Connection(val socket: Socket) {
        val reader = LineReader(socket.getInputStream(), 4 * 1024 * 1024)
        val output: OutputStream = socket.getOutputStream()
        lateinit var sealer: FrameSealer
        lateinit var opener: FrameOpener

        fun readLine(): String = reader.readLine()

        fun readObject(): JsonObject = Json.parseToJsonElement(readLine()).jsonObject

        fun writeLine(line: String) {
            output.write((line + "\n").toByteArray())
            output.flush()
        }

        fun send(text: String) = writeLine(sealer.seal(text))

        /** The next message from the phone, pings included. */
        fun receive(): String = opener.open(readLine())

        /** The next message from the phone that isn't a ping. */
        fun receiveMessage(): String {
            while (true) {
                val text = receive()
                if (text != """{"type":"ping"}""") return text
            }
        }
    }

    /** Waits for a phone, and takes its hello. */
    fun accept(): Pair<Connection, ByteArray> {
        val socket = server.accept().apply { soTimeout = 10_000 }
        accepted += socket
        val connection = Connection(socket)
        val hello = connection.readObject()
        check(hello["step"]?.jsonPrimitive?.content == "hello")
        return connection to LinkCrypto.decode(hello["nonce"]?.jsonPrimitive?.content, 16)!!
    }

    /** Does the computer's side of the check, and welcomes the phone. */
    fun link(name: String = "desk", proveCode: String = code): Connection {
        val (connection, phoneNonce) = accept()
        val keys = challenge(connection, phoneNonce, proveCode)

        val proof = connection.readObject()
        check(proof["step"]?.jsonPrimitive?.content == "proof")
        check(LinkCrypto.sameBytes(LinkCrypto.decode(proof["proof"]?.jsonPrimitive?.content, 32)!!, keys.phoneProof))

        connection.sealer = FrameSealer(keys.toPhone)
        connection.opener = FrameOpener(keys.toComputer)
        connection.send("""{"type":"welcome","name":"$name"}""")
        return connection
    }

    /** Sends the challenge for [proveCode], and returns the keys of the link. */
    fun challenge(connection: Connection, phoneNonce: ByteArray, proveCode: String = code): LinkKeys {
        val random = SecureRandom()
        val salt = ByteArray(16).also(random::nextBytes)
        val nonce = ByteArray(16).also(random::nextBytes)
        val keys = LinkCrypto.deriveKeys(proveCode, salt, phoneNonce, nonce, TEST_ITERATIONS)
        connection.writeLine(
            buildJsonObject {
                put("duskcordLink", 1)
                put("step", "challenge")
                put("nonce", LinkCrypto.encode(nonce))
                put("salt", LinkCrypto.encode(salt))
                put("proof", LinkCrypto.encode(keys.computerProof))
            }.toString()
        )
        return LinkCrypto.deriveKeys(code, salt, phoneNonce, nonce, TEST_ITERATIONS)
    }

    override fun close() {
        server.close()
        synchronized(accepted) { accepted.forEach { runCatching { it.close() } } }
    }
}
