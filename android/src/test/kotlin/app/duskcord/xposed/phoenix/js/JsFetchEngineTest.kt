package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.network.engine.API_HOST
import app.duskcord.xposed.network.engine.CDN_HOST
import app.duskcord.xposed.network.engine.Consent
import app.duskcord.xposed.network.engine.EngineStatus
import app.duskcord.xposed.network.engine.EngineTest
import app.duskcord.xposed.network.engine.Filtering
import app.duskcord.xposed.network.engine.LocalProxy
import app.duskcord.xposed.network.engine.NetworkEngine
import io.ktor.client.HttpClient
import io.ktor.client.engine.ProxyBuilder
import io.ktor.client.engine.cio.CIO
import io.ktor.client.engine.http
import io.ktor.client.plugins.HttpTimeout
import kotlinx.coroutines.runBlocking
import kotlin.io.encoding.Base64
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The requests of scripts through Duskcord's network engine. In the app they reach it by the app's proxy, as the
 * requests of the other client do. The network of this test filters by the name of the server, as the networks do
 * that block Discord.
 */
internal class JsFetchEngineTest : EngineTest() {
    /** A client like the app's, which also trusts the servers of the test network. */
    private fun trusting(proxy: String?) = HttpClient(CIO) {
        expectSuccess = false
        followRedirects = false
        install(HttpTimeout) {}
        engine {
            if (proxy != null) this.proxy = ProxyBuilder.http(proxy)
            https { trustManager = network.trustManager }
        }
    }

    private fun addressOf(proxy: LocalProxy) = "http://${LocalProxy.HOST}:${assertNotNull(proxy.port)}"

    private fun address(host: String = API_HOST, path: String = "/") = "https://$host:${network.port}$path"

    private fun get(fetch: JsFetch, address: String): Map<String, Any?> = runBlocking { fetch.fetch(mapOf("url" to address)) }

    private fun body(answer: Map<String, Any?>) = Base64.Default.decode(answer["base64"] as String).toString(Charsets.UTF_8)

    /** An engine that the user turned on, in a network that blocked nothing so far. */
    private fun startedEngine(): NetworkEngine = engine(Consent.GRANTED).also {
        it.start()
        it.await(EngineStatus.DISABLED)
    }

    @Test
    fun `a request of a script passes the filter through the app's proxy`() {
        val engine = startedEngine()
        val proxy = addressOf(engine.proxy())
        network.filtering = Filtering.RESET_BY_RECORD
        network.blockedConnections.set(0)
        val fetch = JsFetch(newClient = ::trusting, proxyFor = { proxy })

        val answer = get(fetch, address())

        assertEquals(200, answer["status"], "The request failed: $answer")
        assertTrue("wss://" in body(answer), "the answer of the server came through")
        assertEquals(address(), answer["url"])
        assertEquals(1, network.blockedConnections.get(), "the filter stopped the first try")
        assertEquals(1, engine.report().retriedConnections, "and the engine found a way around it")

        // The engine remembers the way, also for the other servers
        assertEquals(200, get(fetch, address(CDN_HOST, "/attachments/1/2/song.mp3"))["status"])
        assertEquals(0, engine.report().failedConnections)
    }

    @Test
    fun `the proxy changes nothing where nothing is blocked`() {
        val engine = startedEngine()
        val proxy = addressOf(engine.proxy())
        val fetch = JsFetch(newClient = ::trusting, proxyFor = { proxy })

        repeat(2) { assertEquals(200, get(fetch, address())["status"]) }

        val report = engine.report()
        assertEquals(listOf(2, 2, 0, 0, 0), report.run {
            listOf(connections, proxiedConnections, adjustedConnections, retriedConnections, failedConnections)
        })
    }

    @Test
    fun `the certificate of the server is checked through the proxy as without it`() {
        val engine = startedEngine()
        val proxy = addressOf(engine.proxy())
        // The client of the app: nobody that it trusts vouches for the servers of the test network
        val fetch = JsFetch(proxyFor = { proxy })

        val answer = get(fetch, address())

        assertEquals(JsFetch.KIND_NETWORK, answer["kind"], "The request went on: $answer")
        assertTrue("CertPath" in answer["error"] as String, "It failed for another reason: $answer")
        assertNull(answer["status"])
    }

    @Test
    fun `a certificate for another name is refused`() {
        val engine = startedEngine()
        val proxy = addressOf(engine.proxy())
        val fetch = JsFetch(newClient = ::trusting, proxyFor = { proxy })
        assertEquals(200, get(fetch, address())["status"], "the certificate is trusted for its own names")

        // The same server by its number, which its certificate doesn't name
        val answer = get(fetch, "https://127.0.0.1:${network.port}/")

        assertEquals(JsFetch.KIND_NETWORK, answer["kind"], "The request went on: $answer")
        assertTrue("No server host" in answer["error"] as String, "It failed for another reason: $answer")
        assertNull(answer["status"])
    }

    @Test
    fun `follows the app's proxy when it moves`() {
        val engine = startedEngine()
        val first = engine.proxy()
        val second = engine.proxy()
        val places = listOf(addressOf(first), addressOf(second))
        var place = places[0]
        val made = ArrayList<String?>()
        val fetch = JsFetch(
            newClient = { proxy ->
                made += proxy
                trusting(proxy)
            },
            proxyFor = { place },
        )

        repeat(2) { assertEquals(200, get(fetch, address())["status"]) }
        first.close()
        place = places[1]
        repeat(2) { assertEquals(200, get(fetch, address())["status"]) }

        assertEquals<List<String?>>(places, made, "one client for each place of the proxy")
    }

    @Test
    fun `a proxy that isn't there is a network error`() {
        val engine = startedEngine()
        val proxy = engine.proxy()
        val place = addressOf(proxy)
        proxy.close()
        val fetch = JsFetch(newClient = ::trusting, proxyFor = { place })

        val answer = get(fetch, address())

        assertEquals(JsFetch.KIND_NETWORK, answer["kind"], "The request went on: $answer")
    }

    @Test
    fun `a connection that no way gets through fails as a network error`() {
        val engine = startedEngine()
        val proxy = addressOf(engine.proxy())
        // A filter that no way of the engine gets around
        network.filtering = Filtering.RESET_BY_HANDSHAKE
        val fetch = JsFetch(newClient = ::trusting, proxyFor = { proxy })

        val answer = get(fetch, address())

        assertEquals(JsFetch.KIND_NETWORK, answer["kind"], "The request went on: $answer")
        assertNull(answer["status"])
    }
}
