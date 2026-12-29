package app.duskcord.launcher

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.URL
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

/** A server on this computer, which can also behave badly. It answers several requests at once. */
internal class TestServer : AutoCloseable {
    data class Request(val path: String, val range: String?) {
        /** How many bytes it asks for, if its range has an end. */
        val bytes: Long?
            get() = RANGE.matchEntire(range.orEmpty())?.destructured?.let { (first, last) ->
                last.toLongOrNull()?.let { it - first.toLong() + 1 }
            }
    }

    class Page(val bytes: ByteArray, val supportsRange: Boolean = true, val status: Int = 200)

    val pages: MutableMap<String, Page> = ConcurrentHashMap()

    /** Paths that pass on to another path, as the real servers pass on to Google. */
    val redirects: MutableMap<String, String> = ConcurrentHashMap()
    val requests: MutableList<Request> = Collections.synchronizedList(mutableListOf())

    /** The paths of requests that only ask for the size. They aren't in [requests], and never break. */
    val probes: MutableList<String> = Collections.synchronizedList(mutableListOf())

    /** Whether the answers say how large a file is. */
    @Volatile var tellsSize = true

    /** How many bytes the next answers send before the connection breaks. */
    val breakAfter = ArrayDeque<Int>()

    /** How fast each connection is, as some servers and networks slow every one of them down. */
    @Volatile var bytesPerSecond: Int? = null

    /** How many requests it answers at once. The others get a 503. */
    @Volatile var limit = Int.MAX_VALUE
    val refused = AtomicInteger()

    /** Runs before each answer that is in [requests]. */
    @Volatile var onRequest: (Request) -> Unit = {}

    /** The most requests that it answered at once. */
    val peak: Int get() = most.get()
    private val most = AtomicInteger()
    private val busy = AtomicInteger()
    private val threads = Executors.newCachedThreadPool { Thread(it, "test-server").apply { isDaemon = true } }

    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        executor = threads
        createContext("/", ::answer)
        start()
    }
    val address = "http://127.0.0.1:${server.address.port}"
    val open = Opener { URL(it).openConnection() as HttpURLConnection }

    private fun answer(exchange: HttpExchange) {
        val path = exchange.requestURI.path
        val range = exchange.requestHeaders.getFirst("Range")
        val isProbe = range == "bytes=0-0"
        if (isProbe) {
            probes += path
        } else {
            val request = Request(path, range)
            requests += request
            onRequest(request)
        }
        val now = busy.incrementAndGet()
        try {
            val target = redirects[path]
            when {
                target != null -> {
                    exchange.responseHeaders["Location"] = listOf(address + target)
                    exchange.sendResponseHeaders(302, -1)
                }

                !isProbe && now > limit -> {
                    refused.incrementAndGet()
                    exchange.sendResponseHeaders(503, -1)
                }

                else -> {
                    most.accumulateAndGet(now) { a, b -> maxOf(a, b) }
                    send(exchange, pages[path], range, isProbe)
                }
            }
        } finally {
            busy.decrementAndGet()
            // Without all of the promised bytes, this breaks the connection.
            exchange.close()
        }
    }

    private fun send(exchange: HttpExchange, page: Page?, range: String?, isProbe: Boolean) {
        val wanted = RANGE.matchEntire(range.orEmpty())?.takeIf { page?.supportsRange == true && tellsSize }
        val start = wanted?.groupValues?.get(1)?.toInt()
        val size = page?.bytes?.size ?: 0
        when {
            page == null -> exchange.sendResponseHeaders(404, -1)
            page.status != 200 -> exchange.sendResponseHeaders(page.status, -1)

            start != null && start >= size -> {
                exchange.responseHeaders["Content-Range"] = listOf("bytes */$size")
                exchange.sendResponseHeaders(416, -1)
            }

            else -> {
                val last = wanted?.groupValues?.get(2)?.toIntOrNull()
                val end = if (last != null) minOf(last + 1, size) else size
                val rest = page.bytes.copyOfRange(start ?: 0, end)
                if (start != null) exchange.responseHeaders["Content-Range"] = listOf("bytes $start-${end - 1}/$size")
                // 0 stands for an answer in pieces, without a size.
                exchange.sendResponseHeaders(if (start != null) 206 else 200, if (tellsSize) rest.size.toLong() else 0)
                val sent = if (isProbe) null else synchronized(breakAfter) { breakAfter.removeFirstOrNull() }
                write(exchange, rest, sent?.coerceAtMost(rest.size) ?: rest.size)
            }
        }
    }

    private fun write(exchange: HttpExchange, bytes: ByteArray, count: Int) {
        val speed = bytesPerSecond
        if (speed == null) {
            exchange.responseBody.write(bytes, 0, count)
        } else {
            var offset = 0
            while (offset < count) {
                val chunk = minOf(CHUNK, count - offset)
                exchange.responseBody.write(bytes, offset, chunk)
                exchange.responseBody.flush()
                offset += chunk
                Thread.sleep(chunk * 1000L / speed)
            }
        }
        exchange.responseBody.flush()
    }

    override fun close() {
        server.stop(0)
        threads.shutdownNow()
    }

    private companion object {
        const val CHUNK = 10_000

        // "bytes=100-199", or "bytes=100-" for everything from there.
        val RANGE = Regex("bytes=(\\d+)-(\\d*)")
    }
}
