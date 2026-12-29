package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.DuskcordConstants
import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import kotlin.io.encoding.Base64
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The requests of scripts, against a server on this computer. */
class JsFetchTest {
    private val server = HttpServer.create(InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0)
    private val base = "http://127.0.0.1:${server.address.port}"
    private val fetch = JsFetch()

    /** What the server got at `/echo`, as it answers it. */
    private fun HttpExchange.echo(): String {
        val headers = requestHeaders.entries.associate { (name, values) -> name.lowercase() to values.joinToString(", ") }
        val body = requestBody.readBytes()
        return PlainJson.write(mapOf("method" to requestMethod, "path" to requestURI.toString(), "headers" to headers, "body" to Base64.Default.encode(body)))
    }

    private fun HttpExchange.answer(status: Int, type: String?, body: ByteArray, vararg headers: Pair<String, String>) {
        if (type != null) responseHeaders.add("Content-Type", type)
        for ((name, value) in headers) responseHeaders.add(name, value)
        if (body.isEmpty()) {
            sendResponseHeaders(status, -1)
        } else {
            sendResponseHeaders(status, body.size.toLong())
            responseBody.use { it.write(body) }
        }
        close()
    }

    init {
        fun route(path: String, handle: HttpExchange.() -> Unit) = server.createContext(path) { exchange ->
            try {
                exchange.handle()
            } catch (e: Exception) {
                // The client went away, as some tests want it
                exchange.close()
            }
        }
        route("/text") { answer(200, "text/plain; charset=utf-8", "Merhaba dünya".toByteArray(), "X-Custom" to "one") }
        route("/json") { answer(200, "application/json", """{"a":1}""".toByteArray()) }
        route("/binary") { answer(200, "application/octet-stream", byteArrayOf(0, -1, 16)) }
        route("/latin") { answer(200, "text/plain; charset=iso-8859-1", byteArrayOf(0xE9.toByte())) }
        route("/badtext") { answer(200, "text/plain; charset=utf-8", byteArrayOf(-1, -2)) }
        route("/untyped") { answer(200, null, "plain".toByteArray()) }
        route("/missing") { answer(404, "text/plain", "nope".toByteArray()) }
        route("/empty") { answer(204, null, ByteArray(0)) }
        route("/echo") { answer(200, "application/json", echo().toByteArray()) }
        route("/cookie") { answer(200, "text/plain", "set".toByteArray(), "Set-Cookie" to "session=secret; Path=/") }
        route("/redirect") { answer(302, null, ByteArray(0), "Location" to "/text") }
        route("/redirect-echo") { answer(requestURI.query.toInt(), null, ByteArray(0), "Location" to "/echo") }
        // The same server under another name, which makes it another one for a script
        route("/redirect-other") { answer(302, null, ByteArray(0), "Location" to "http://localhost:${server.address.port}/echo") }
        route("/redirect-query") { answer(302, null, ByteArray(0), "Location" to "/echo?b=2") }
        route("/redirect-file") { answer(302, null, ByteArray(0), "Location" to "file:///etc/hosts") }
        route("/redirect-nowhere") { answer(302, "text/plain", "stay".toByteArray()) }
        route("/loop") { answer(302, null, ByteArray(0), "Location" to "/loop") }
        route("/slow") {
            Thread.sleep(SLOW_MS)
            answer(200, "text/plain", "late".toByteArray())
        }
        route("/large-declared") {
            sendResponseHeaders(200, JsFetch.MAX_BODY_BYTES + 1L)
            // The start of the answer and then nothing, so a client that waits for the rest waits for long.
            // Without `flush` this server keeps the headers to itself.
            responseBody.write(ByteArray(1024))
            responseBody.flush()
            Thread.sleep(SLOW_MS)
            close()
        }
        route("/short") {
            sendResponseHeaders(200, 2048)
            responseBody.write(ByteArray(1024))
            responseBody.flush()
            Thread.sleep(SLOW_MS)
            close()
        }
        route("/large") {
            // Without a length, so the client has to count
            sendResponseHeaders(200, 0)
            val piece = ByteArray(1024 * 1024)
            responseBody.use { out -> repeat(JsFetch.MAX_BODY_BYTES / piece.size + 2) { out.write(piece) } }
        }
        server.executor = java.util.concurrent.Executors.newCachedThreadPool { work -> Thread(work).apply { isDaemon = true } }
        server.start()
    }

    @AfterTest
    fun stop() {
        server.stop(0)
    }

    private fun get(path: String, vararg more: Pair<String, Any?>): Map<String, Any?> =
        runBlocking { fetch.fetch(mapOf("url" to "$base$path") + more) }

    private fun echoed(answer: Map<String, Any?>): Map<*, *> = PlainJson.parse(answer["text"] as String) as Map<*, *>

    private fun Map<*, *>.headers() = this["headers"] as Map<*, *>

    @Test
    fun `gets a text with its status and headers`() {
        val answer = get("/text")

        assertEquals(200, answer["status"])
        assertEquals("OK", answer["statusText"])
        assertEquals("$base/text", answer["url"])
        assertEquals("Merhaba dünya", answer["text"])
        assertNull(answer["base64"])
        // The names in small letters, as `fetch` gives them
        val headers = answer["headers"] as Map<*, *>
        assertEquals("one", headers["x-custom"])
        assertEquals("text/plain; charset=utf-8", headers["content-type"])
        assertNull(answer["error"])
    }

    @Test
    fun `text goes as text, and everything else as bytes`() {
        assertEquals("""{"a":1}""", get("/json")["text"])
        assertEquals("é", get("/latin")["text"], "in the character set that the server names")

        val binary = get("/binary")
        assertNull(binary["text"])
        assertEquals("AP8Q", binary["base64"])

        // Bytes that are no text in the named character set stay bytes, so nothing of them is lost
        val broken = get("/badtext")
        assertNull(broken["text"])
        assertEquals("//4=", broken["base64"])

        assertEquals("cGxhaW4=", get("/untyped")["base64"], "an answer without a type is bytes")
    }

    @Test
    fun `an answer that is no success is an answer too`() {
        val missing = get("/missing")
        assertEquals(404, missing["status"])
        assertEquals("Not Found", missing["statusText"])
        assertEquals("nope", missing["text"])

        val empty = get("/empty")
        assertEquals(204, empty["status"])
        assertEquals("", empty["base64"])
    }

    @Test
    fun `sends the method, the headers and the body of the script`() {
        val answer = get(
            "/echo",
            "method" to "post",
            "headers" to mapOf("Content-Type" to "application/json", "X-Plugin" to "abc", "Accept" to "text/x-test"),
            "text" to """{"q":"ğ"}""",
        )

        val got = echoed(answer)
        assertEquals("POST", got["method"])
        assertEquals("""{"q":"ğ"}""", Base64.Default.decode(got["body"] as String).toString(Charsets.UTF_8))
        assertEquals("application/json", got.headers()["content-type"])
        assertEquals("abc", got.headers()["x-plugin"])
        assertEquals("text/x-test", got.headers()["accept"])
        assertEquals("10", got.headers()["content-length"])
    }

    @Test
    fun `sends a body of bytes`() {
        val bytes = byteArrayOf(0, 1, 2, -1)
        val answer = get("/echo", "method" to "PUT", "base64" to Base64.Default.encode(bytes), "headers" to mapOf("content-type" to "application/octet-stream"))

        val got = echoed(answer)
        assertEquals("PUT", got["method"])
        assertEquals(Base64.Default.encode(bytes), got["body"])
        assertEquals("application/octet-stream", got.headers()["content-type"])
    }

    @Test
    fun `a request carries nothing that the script didn't give it`() {
        // A server that sets a cookie first
        assertEquals("set", get("/cookie")["text"])

        val headers = echoed(get("/echo")).headers()

        assertNull(headers["cookie"], "no cookie is kept")
        assertNull(headers["authorization"])
        assertEquals(DuskcordConstants.USER_AGENT, headers["user-agent"])
        val known = setOf("host", "user-agent", "accept", "accept-charset", "accept-encoding", "connection", "content-length")
        assertEquals(emptySet(), headers.keys - known, "the client added headers of its own")
    }

    @Test
    fun `the script chooses who asks, but not where the request goes`() {
        val answer = get(
            "/echo",
            "headers" to mapOf("User-Agent" to "A plugin", "Host" to "elsewhere.example", "Content-Length" to "999", "Connection" to "upgrade", 7 to "x", "X-Number" to 7),
        )

        val headers = echoed(answer).headers()
        assertEquals("A plugin", headers["user-agent"])
        assertEquals("127.0.0.1:${server.address.port}", headers["host"])
        assertFalse(headers["content-length"] == "999")
        assertNull(headers["x-number"], "a header that is no text is left out")
    }

    @Test
    fun `follows a redirect and tells where it ended`() {
        val answer = get("/redirect")

        assertEquals(200, answer["status"])
        assertEquals("Merhaba dünya", answer["text"])
        assertEquals("$base/text", answer["url"])
    }

    @Test
    fun `a redirect that keeps the method takes the body along`() {
        for (status in listOf(307, 308)) {
            val got = echoed(get("/redirect-echo?$status", "method" to "POST", "text" to "data", "headers" to mapOf("Content-Type" to "text/x-test")))
            assertEquals("POST", got["method"], "for $status")
            assertEquals("data", Base64.Default.decode(got["body"] as String).toString(Charsets.UTF_8))
            assertEquals("text/x-test", got.headers()["content-type"])
        }
        // Other methods than POST keep their body after every redirect but "see other"
        val put = echoed(get("/redirect-echo?302", "method" to "PUT", "text" to "data"))
        assertEquals("PUT", put["method"])
        assertEquals("ZGF0YQ==", put["body"])
    }

    @Test
    fun `other redirects ask again without the body, as fetch does`() {
        for (status in listOf(301, 302, 303)) {
            val got = echoed(get("/redirect-echo?$status", "method" to "POST", "text" to "data", "headers" to mapOf("Content-Type" to "text/x-test", "X-Plugin" to "abc")))
            assertEquals("GET", got["method"], "for $status")
            assertEquals("", got["body"])
            assertNull(got.headers()["content-type"], "what describes the body goes with it")
            assertEquals("abc", got.headers()["x-plugin"])
        }
        assertEquals("GET", echoed(get("/redirect-echo?303", "method" to "DELETE"))["method"])
    }

    @Test
    fun `a redirect to another server goes without what the script wrote for the first one`() {
        val headers = mapOf("Authorization" to "Bearer of-the-plugin", "Cookie" to "a=b", "X-Plugin" to "abc")

        val same = echoed(get("/redirect-echo?302", "headers" to headers)).headers()
        assertEquals("Bearer of-the-plugin", same["authorization"])
        assertEquals("a=b", same["cookie"])

        val answer = get("/redirect-other", "headers" to headers)
        val other = echoed(answer).headers()
        assertEquals("http://localhost:${server.address.port}/echo", answer["url"])
        assertNull(other["authorization"])
        assertNull(other["cookie"])
        assertEquals("abc", other["x-plugin"])
    }

    @Test
    fun `a redirect brings its own address`() {
        assertEquals("/echo?b=2", echoed(get("/redirect-query?a=1"))["path"])
        assertEquals("/echo", echoed(get("/redirect-echo?302"))["path"])

        // Without a new address, the answer is what the server sent
        val stay = get("/redirect-nowhere")
        assertEquals(302, stay["status"])
        assertEquals("stay", stay["text"])
    }

    @Test
    fun `doesn't follow a redirect to an address that is no web address, or without end`() {
        assertEquals(JsFetch.KIND_REFUSED, get("/redirect-file")["kind"])

        val loop = get("/loop")
        assertEquals(JsFetch.KIND_NETWORK, loop["kind"])
        assertTrue("redirected" in loop["error"] as String)
    }

    @Test
    fun `sends without encryption only where the app may`() {
        val strict = JsFetch(cleartextAllowed = { host -> host == "localhost" })

        val refused = runBlocking { strict.fetch(mapOf("url" to "$base/text")) }
        assertEquals(JsFetch.KIND_REFUSED, refused["kind"])
        assertTrue("127.0.0.1" in refused["error"] as String)

        val allowed = runBlocking { strict.fetch(mapOf("url" to "http://localhost:${server.address.port}/text")) }
        assertEquals(200, allowed["status"])

        // Also where a redirect leads
        val moved = runBlocking { strict.fetch(mapOf("url" to "http://localhost:${server.address.port}/redirect-other")) }
        assertEquals(200, moved["status"])
        val back = JsFetch(cleartextAllowed = { host -> host == "127.0.0.1" })
        assertEquals(JsFetch.KIND_REFUSED, runBlocking { back.fetch(mapOf("url" to "$base/redirect-other")) }["kind"])
    }

    @Test
    fun `takes the proxy that the app's own connections take`() {
        val names = listOf("https.proxyHost", "https.proxyPort", "http.proxyHost", "http.proxyPort", "socksProxyHost")
        val before = names.associateWith(System::getProperty)
        try {
            names.forEach(System::clearProperty)
            assertNull(JsFetch.appProxy("https://example.com/a"))

            // As Duskcord's network engine sets them: only for encrypted connections
            System.setProperty("https.proxyHost", "127.0.0.1")
            System.setProperty("https.proxyPort", "4321")
            assertEquals("http://127.0.0.1:4321", JsFetch.appProxy("https://example.com/a?b=c"))
            assertNull(JsFetch.appProxy("http://example.com/a"))
            assertNull(JsFetch.appProxy("no address at all"))

            // A kind of proxy that the client can't use is left alone
            names.forEach(System::clearProperty)
            System.setProperty("socksProxyHost", "127.0.0.1")
            assertNull(JsFetch.appProxy("https://example.com/a"))
        } finally {
            for ((name, value) in before) if (value == null) System.clearProperty(name) else System.setProperty(name, value)
        }
    }

    @Test
    fun `refuses addresses that are no web addresses`() {
        for (address in listOf("file:///etc/hosts", "content://media/1", "javascript:alert(1)", "ftp://example.com/a", "data:text/plain,a", "", "example.com", " http://example.com")) {
            val answer = runBlocking { fetch.fetch(mapOf("url" to address)) }
            assertEquals(JsFetch.KIND_REFUSED, answer["kind"], "for $address")
            assertTrue(answer["error"] is String)
            assertNull(answer["status"])
        }
        assertEquals(JsFetch.KIND_REFUSED, runBlocking { fetch.fetch(mapOf("method" to "GET")) }["kind"])
        assertEquals(JsFetch.KIND_REFUSED, runBlocking { fetch.fetch(mapOf("url" to 5)) }["kind"])
    }

    @Test
    fun `refuses a body that can't be read`() {
        val answer = get("/echo", "method" to "POST", "base64" to "not base64!")
        assertEquals(JsFetch.KIND_REFUSED, answer["kind"])
    }

    @Test
    fun `a server that isn't there is a network error`() {
        val port = ServerSocket(0).use { it.localPort }

        val answer = runBlocking { fetch.fetch(mapOf("url" to "http://127.0.0.1:$port/")) }

        assertEquals(JsFetch.KIND_NETWORK, answer["kind"])
        assertTrue(answer["error"] is String)
    }

    @Test
    fun `an answer that is too large is refused, with and without its length`() {
        val started = System.nanoTime()
        val declared = get("/large-declared")
        val took = (System.nanoTime() - started) / 1_000_000

        assertEquals(JsFetch.KIND_REFUSED, declared["kind"])
        assertTrue("24 MB" in declared["error"] as String)
        assertTrue(took < SLOW_MS - 1000, "refused by the length alone, without waiting for the answer: $took ms")

        assertEquals(JsFetch.KIND_REFUSED, get("/large")["kind"])
    }

    @Test
    fun `an answer that stops coming is a timeout`() {
        // A server that names a length and then sends less
        val quick = JsFetch(socketTimeoutMs = 500)

        val answer = runBlocking { quick.fetch(mapOf("url" to "$base/short")) }

        assertEquals(JsFetch.KIND_TIMEOUT, answer["kind"], "${answer["error"]}")
        assertEquals("The server stopped answering", answer["error"])
    }

    @Test
    fun `a request that takes too long is a timeout, and not stopped by the script`() {
        val quick = JsFetch(requestTimeoutMs = 500)
        val started = System.nanoTime()

        val waiting = runBlocking { quick.fetch(mapOf("url" to "$base/slow?key=hidden")) }
        // Also while the answer comes in
        val reading = runBlocking { quick.fetch(mapOf("url" to "$base/short?key=hidden")) }

        assertEquals(JsFetch.KIND_TIMEOUT, waiting["kind"], "${waiting["error"]}")
        assertEquals("The request took too long", waiting["error"])
        assertEquals(JsFetch.KIND_TIMEOUT, reading["kind"], "${reading["error"]}")
        assertEquals("The request took too long", reading["error"])
        assertTrue((System.nanoTime() - started) / 1_000_000 < SLOW_MS - 1000)
    }

    @Test
    fun `an error tells its kind without repeating what the script sent`() {
        // A header that can't be sent
        val answer = get("/echo?key=hidden", "headers" to mapOf("X-Plugin" to "first\nsecond-hidden"))

        assertEquals(JsFetch.KIND_NETWORK, answer["kind"])
        assertFalse("hidden" in answer["error"] as String, "the error repeats the request: ${answer["error"]}")
    }

    @Test
    fun `the script stops a request`() = runBlocking {
        val started = System.nanoTime()
        val waiting = async { fetch.fetch(mapOf("id" to 7.0, "url" to "$base/slow")) }
        delay(300)

        fetch.cancel(7)
        val answer = withTimeout(SLOW_MS - 1000) { waiting.await() }

        assertEquals(JsFetch.KIND_ABORT, answer["kind"])
        assertTrue((System.nanoTime() - started) / 1_000_000 < SLOW_MS - 1000)
        // An id that isn't running, and one that ended, do nothing
        fetch.cancel(7)
        fetch.cancel(99)
    }

    @Test
    fun `a request that ended can't be stopped anymore, and its id is free again`() {
        assertEquals(200, get("/text", "id" to 3.0)["status"])
        fetch.cancel(3)
        assertEquals(200, get("/text", "id" to 3.0)["status"])
    }

    private companion object {
        const val SLOW_MS = 6000L
    }
}
