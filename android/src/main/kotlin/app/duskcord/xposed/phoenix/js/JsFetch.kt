package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.DuskcordConstants
import io.ktor.client.HttpClient
import io.ktor.client.engine.ProxyBuilder
import io.ktor.client.engine.cio.CIO
import io.ktor.client.engine.http
import io.ktor.client.network.sockets.ConnectTimeoutException
import io.ktor.client.network.sockets.SocketTimeoutException
import io.ktor.client.plugins.HttpRequestTimeoutException
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.timeout
import io.ktor.client.request.prepareRequest
import io.ktor.client.request.setBody
import io.ktor.client.request.url
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsChannel
import io.ktor.client.statement.request
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.URLBuilder
import io.ktor.http.Url
import io.ktor.http.charset
import io.ktor.http.content.ByteArrayContent
import io.ktor.http.contentLength
import io.ktor.http.contentType
import io.ktor.http.takeFrom
import io.ktor.utils.io.readAvailable
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.ensureActive
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.ProxySelector
import java.net.URI
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.security.GeneralSecurityException
import java.util.concurrent.ConcurrentHashMap
import kotlin.io.encoding.Base64

/**
 * The requests that scripts make with `fetch` in Discord's Phoenix client, which has no JS engine and so no `fetch`.
 * See `bundle/phoenix/env/web.ts`, which asks for them.
 *
 * A request carries what the script gave it, and nothing else: no cookie, no header of Discord, nothing of the
 * user's account. It goes out through a client of its own, which checks certificates as usual. Only `http` and
 * `https` addresses are requested, and `http` only where [cleartextAllowed] says that the app may send without
 * encryption, as Android decides it for the requests of the other client.
 *
 * In the other client, the requests of scripts take the proxy of the app, which is how they pass Duskcord's network
 * engine. [proxyFor] names that proxy for an address, as `http://host:port`, or null for a direct connection. The
 * proxy only passes the encrypted connection on, so the certificate of the server is checked here as without it.
 */
internal class JsFetch(
    private val newClient: (proxy: String?) -> HttpClient = ::newClient,
    private val cleartextAllowed: (host: String) -> Boolean = { true },
    private val proxyFor: (address: String) -> String? = { null },
    private val requestTimeoutMs: Long = REQUEST_TIMEOUT_MS,
    private val socketTimeoutMs: Long = SOCKET_TIMEOUT_MS,
) {
    private val running = ConcurrentHashMap<Int, Deferred<Map<String, Any?>>>()

    /** The client for direct connections, and the one for the proxy that was named last. */
    private var direct: HttpClient? = null
    private var proxied: Pair<String, HttpClient>? = null

    /** The client that asks [address]. A client keeps its proxy, so each proxy has its own. */
    @Synchronized
    private fun clientFor(address: String): HttpClient {
        val proxy = runCatching { proxyFor(address) }.getOrNull()
            ?: return direct ?: newClient(null).also { direct = it }
        proxied?.let { (known, client) ->
            if (known == proxy) return client
            // The app's proxy moved, as after the network engine started again. Nothing answers at the old place.
            client.close()
        }
        return newClient(proxy).also { proxied = proxy to it }
    }

    /**
     * Sends [request]: `{id, url, method, headers, text | base64}`. Returns `{status, statusText, url, headers,
     * text | base64}`, or `{error, kind}` if there is no answer.
     */
    suspend fun fetch(request: Map<*, *>): Map<String, Any?> = coroutineScope {
        val id = (request["id"] as? Number)?.toInt()
        val work = async { send(request) }
        if (id != null) running[id] = work
        try {
            work.await()
        } catch (e: CancellationException) {
            // Stopped by the script, unless everything around stops
            ensureActive()
            failure("The request was stopped", KIND_ABORT)
        } finally {
            if (id != null) running.remove(id, work)
        }
    }

    /** Stops the request that a script started with this id. */
    fun cancel(id: Int) {
        running.remove(id)?.cancel()
    }

    /** What one request to a server led to: the answer for the script, or the next address to ask. */
    private sealed interface Step {
        class Done(val answer: Map<String, Any?>) : Step

        class Redirect(val status: Int, val to: String) : Step
    }

    private suspend fun send(request: Map<*, *>): Map<String, Any?> {
        var address = request["url"] as? String ?: return failure("The request has no address", KIND_REFUSED)
        var method = (request["method"] as? String ?: "GET").uppercase()
        var body = try {
            (request["text"] as? String)?.toByteArray(Charsets.UTF_8) ?: (request["base64"] as? String)?.let(Base64.Default::decode)
        } catch (e: IllegalArgumentException) {
            return failure("The body of the request can't be read", KIND_REFUSED)
        }
        var headers: List<Pair<String, String>> = (request["headers"] as? Map<*, *>).orEmpty().mapNotNull { (name, value) ->
            // The client writes its own headers itself, from the address and the body
            if (name is String && value is String && !name.isOneOf(OWN_HEADERS)) name to value else null
        }

        // Redirects are followed here and not by the client, to follow them as `fetch` does
        repeat(MAX_REDIRECTS + 1) {
            refusal(address)?.let { return it }
            val step = try {
                ask(address, method, headers, body)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                return failure(describe(e, address), if (timeoutIn(e) != null) KIND_TIMEOUT else KIND_NETWORK)
            }
            when (step) {
                is Step.Done -> return step.answer
                is Step.Redirect -> {
                    // A request with a body asks again without it, but for the two redirects that keep it
                    if (step.status == SEE_OTHER && method != "HEAD" || step.status in MOVED && method == "POST") {
                        method = "GET"
                        body = null
                        headers = headers.filterNot { (name) -> name.isOneOf(BODY_HEADERS) }
                    }
                    // What the script wrote for one server isn't for another one
                    if (!sameOrigin(address, step.to)) headers = headers.filterNot { (name) -> name.isOneOf(PRIVATE_HEADERS) }
                    address = step.to
                }
            }
        }
        return failure("The server redirected more than $MAX_REDIRECTS times", KIND_NETWORK)
    }

    /** The timeout behind [e], if it is one. An answer that stops while it is read fails with an error around it. */
    private fun timeoutIn(e: Throwable): Throwable? = generateSequence(e) { it.cause }.take(MAX_CAUSES).firstOrNull {
        it is HttpRequestTimeoutException || it is ConnectTimeoutException || it is SocketTimeoutException
    }

    /**
     * What went wrong, for the script that asked. The text names the server at most. It never holds the rest of
     * the address or anything that was sent, because scripts write such texts into logs.
     */
    private fun describe(e: Throwable, address: String): String {
        // The client writes the whole address into the messages of these
        when (timeoutIn(e)) {
            null -> {}
            is HttpRequestTimeoutException -> return "The request took too long"
            is ConnectTimeoutException -> return "The server took too long to connect"
            else -> return "The server stopped answering"
        }
        val name = e.javaClass.simpleName
        // An error of the request itself quotes what the script wrote, so only its kind is told
        if (e !is IOException && e !is GeneralSecurityException) return name
        val message = e.message.orEmpty()
        return if (message.isEmpty() || address in message) name else "$name: ${message.take(MAX_ERROR)}"
    }

    /** Why [address] isn't requested, if so. */
    private fun refusal(address: String): Map<String, Any?>? {
        if (!isWebAddress(address)) return failure("Only http and https addresses can be requested", KIND_REFUSED)
        if (!address.startsWith("https", ignoreCase = true)) {
            val host = runCatching { Url(address).host }.getOrNull() ?: return failure("The address can't be read", KIND_REFUSED)
            if (!cleartextAllowed(host)) return failure("The app may not send to $host without encryption", KIND_REFUSED)
        }
        return null
    }

    private suspend fun ask(address: String, method: String, headers: List<Pair<String, String>>, body: ByteArray?): Step =
        clientFor(address).prepareRequest {
            url(address)
            this.method = HttpMethod.parse(method)
            var type: ContentType? = null
            for ((name, value) in headers) {
                if (name.equals(HttpHeaders.ContentType, ignoreCase = true)) {
                    type = runCatching { ContentType.parse(value) }.getOrNull()
                } else {
                    this.headers.append(name, value)
                }
            }
            // Many servers refuse a request that doesn't say who asks
            if (!this.headers.contains(HttpHeaders.UserAgent)) this.headers.append(HttpHeaders.UserAgent, DuskcordConstants.USER_AGENT)
            if (body != null) setBody(ByteArrayContent(body, type))
            timeout {
                requestTimeoutMillis = requestTimeoutMs
                connectTimeoutMillis = CONNECT_TIMEOUT_MS
                socketTimeoutMillis = socketTimeoutMs
            }
        }.execute { response ->
            val to = if (response.status.value in REDIRECTS) response.headers[HttpHeaders.Location] else null
            if (to == null) return@execute Step.Done(answer(response))

            val next = URLBuilder(response.request.url).apply {
                // The new address brings its own, or none
                parameters.clear()
                takeFrom(to)
            }.buildString()
            stop(response)
            Step.Redirect(response.status.value, next)
        }

    /** Ends the transfer of an answer that isn't read to its end. Without this, the client waits for the rest of it. */
    private fun stop(response: HttpResponse) = response.cancel()

    private suspend fun answer(response: HttpResponse): Map<String, Any?> {
        val tooLarge = failure("The answer is larger than ${MAX_BODY_BYTES / (1024 * 1024)} MB", KIND_REFUSED)
        if ((response.contentLength() ?: 0) > MAX_BODY_BYTES) {
            stop(response)
            return tooLarge
        }

        val channel = response.bodyAsChannel()
        val bytes = ByteArrayOutputStream()
        val buffer = ByteArray(BUFFER_BYTES)
        while (true) {
            val count = channel.readAvailable(buffer, 0, buffer.size)
            if (count < 0) break
            bytes.write(buffer, 0, count)
            if (bytes.size() > MAX_BODY_BYTES) {
                stop(response)
                return tooLarge
            }
        }

        val headers = LinkedHashMap<String, String>()
        response.headers.forEach { name, values -> headers[name.lowercase()] = values.joinToString(", ") }
        val out = LinkedHashMap<String, Any?>()
        out["status"] = response.status.value
        out["statusText"] = response.status.description
        out["url"] = response.request.url.toString()
        out["headers"] = headers

        val type = response.contentType()
        val text = if (type != null && isText(type)) decode(bytes.toByteArray(), type) else null
        if (text != null) out["text"] = text else out["base64"] = Base64.Default.encode(bytes.toByteArray())
        return out
    }

    /** The text of [bytes], or null if they aren't text in the character set of [type], so they go as bytes. */
    private fun decode(bytes: ByteArray, type: ContentType): String? = try {
        val decoder = (runCatching { type.charset() }.getOrNull() ?: Charsets.UTF_8).newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
        decoder.decode(ByteBuffer.wrap(bytes)).toString()
    } catch (e: CharacterCodingException) {
        null
    }

    companion object {
        const val KIND_TIMEOUT = "timeout"
        const val KIND_NETWORK = "network"
        const val KIND_ABORT = "abort"
        const val KIND_REFUSED = "refused"

        /** A script reads an answer into memory as a whole. A larger one has to be a download, which this is not. */
        const val MAX_BODY_BYTES = 24 * 1024 * 1024

        /** As many as `fetch` follows. */
        const val MAX_REDIRECTS = 20
        private const val BUFFER_BYTES = 64 * 1024
        private const val MAX_ERROR = 200
        private const val MAX_CAUSES = 8

        private const val REQUEST_TIMEOUT_MS = 120_000L
        private const val CONNECT_TIMEOUT_MS = 20_000L
        private const val SOCKET_TIMEOUT_MS = 60_000L

        private const val SEE_OTHER = 303

        /** The redirects after which a POST asks again as a GET. */
        private val MOVED = setOf(301, 302)
        private val REDIRECTS = setOf(301, 302, 303, 307, 308)

        private val OWN_HEADERS = listOf(
            HttpHeaders.ContentLength, HttpHeaders.TransferEncoding, HttpHeaders.Upgrade, HttpHeaders.Host, HttpHeaders.Connection,
        )

        /** Headers that describe the body, and go with it. */
        private val BODY_HEADERS = listOf(
            HttpHeaders.ContentType, HttpHeaders.ContentEncoding, HttpHeaders.ContentLanguage, HttpHeaders.ContentLocation,
        )

        /** Headers that a script writes for one server. A redirect to another server goes without them. */
        private val PRIVATE_HEADERS = listOf(HttpHeaders.Authorization, HttpHeaders.Cookie, HttpHeaders.ProxyAuthorization)

        private val WEB_ADDRESS = Regex("^https?://", RegexOption.IGNORE_CASE)

        private fun String.isOneOf(names: List<String>) = names.any { it.equals(this, ignoreCase = true) }

        fun isWebAddress(address: String) = WEB_ADDRESS.containsMatchIn(address)

        /** Whether both addresses name the same server, the same way to it and the same port. */
        fun sameOrigin(first: String, second: String): Boolean = try {
            val a = Url(first)
            val b = Url(second)
            a.protocol.name == b.protocol.name && a.host.equals(b.host, ignoreCase = true) && a.port == b.port
        } catch (e: Exception) {
            false
        }

        fun failure(error: String, kind: String): Map<String, Any?> = mapOf("error" to error, "kind" to kind)

        /**
         * The proxy that the app's own connections to [address] take, as `http://host:port`. Null for a direct
         * connection, and for a kind of proxy that this client can't use.
         */
        fun appProxy(address: String): String? = try {
            val proxy = ProxySelector.getDefault()?.select(URI(address))?.firstOrNull()
            (proxy?.takeIf { it.type() == Proxy.Type.HTTP }?.address() as? InetSocketAddress)?.let { at ->
                val host = at.hostString
                "http://${if (':' in host) "[$host]" else host}:${at.port}"
            }
        } catch (e: Exception) {
            null
        }

        /** Whether an answer of [type] is text, which goes to JS as it is. Anything else goes as base64. */
        fun isText(type: ContentType): Boolean {
            val sub = type.contentSubtype.lowercase()
            return type.contentType.equals("text", ignoreCase = true) || sub == "json" || sub.endsWith("+json") ||
                sub == "xml" || sub.endsWith("+xml") || sub == "javascript" || sub == "x-www-form-urlencoded"
        }

        /** A client without cookies and without a header of its own, which connects through [proxy] if there is one. */
        fun newClient(proxy: String? = null) = HttpClient(CIO) {
            expectSuccess = false
            followRedirects = false
            install(HttpTimeout) {}
            if (proxy != null) engine { this.proxy = ProxyBuilder.http(proxy) }
        }
    }
}
