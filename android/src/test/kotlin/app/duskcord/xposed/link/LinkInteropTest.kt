package app.duskcord.xposed.link

import java.net.InetAddress
import java.net.InetSocketAddress
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assume.assumeTrue
import kotlin.test.*

/**
 * Links to the computer's own script, `bundle/scripts/link/server.ts`, with the real number of rounds. Runs only
 * when `DUSKCORD_LINK_INTEROP` holds `<port> <code>` of a server that sends one `run` and waits for its result.
 */
class LinkInteropTest {
    @Test
    fun `links to the computer's script`() {
        val setting = System.getenv("DUSKCORD_LINK_INTEROP")
        assumeTrue("Set DUSKCORD_LINK_INTEROP to run this", setting != null)
        val (port, code) = setting!!.split(' ')

        val states = LinkedBlockingQueue<LinkState>()
        val messages = LinkedBlockingQueue<String>()
        val session = LinkSession(
            InetSocketAddress(InetAddress.getLoopbackAddress(), port.toInt()),
            LinkCrypto.normalizeCode(code)!!,
            object : LinkSession.Listener {
                override fun onState(session: LinkSession, state: LinkState) {
                    states += state
                }

                override fun onMessage(session: LinkSession, text: String) {
                    messages += text
                }
            },
        )
        session.start()

        while (true) {
            val state = states.poll(30, TimeUnit.SECONDS) ?: fail("No link")
            if (state is LinkState.Closed) fail("Closed: $state")
            if (state is LinkState.Linked) break
        }
        assertTrue(session.send(listOf("""{"type":"info","app":"Duskcord","version":"test","discord":"none","system":"JVM"}""")))

        val run = Json.parseToJsonElement(messages.poll(30, TimeUnit.SECONDS) ?: fail("No run")).jsonObject
        assertEquals("run", run["type"]?.jsonPrimitive?.content)
        val id = run["id"]!!.jsonPrimitive.int
        val text = run["code"]!!.jsonPrimitive.content

        assertTrue(session.send(listOf("""{"type":"result","id":$id,"ok":true,"text":"ran $text","ms":0}""")))
        Thread.sleep(1_000)
        session.close()
    }
}
