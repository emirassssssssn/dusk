package app.duskcord.xposed.link

import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.test.*

class LinkControllerTest {
    private val computer = FakeComputer()

    @Volatile
    private var instance: Any? = Any()
    private val notified = LinkedBlockingQueue<Any>()
    private val controller = LinkController(
        currentInstance = { instance },
        notify = { notified += it },
        startSession = { target, code, listener ->
            LinkSession(target, code, listener, timeouts = LinkTimeouts(tickMs = 50), iterations = TEST_ITERATIONS)
                .also { it.start() }
        },
    )
    private val address get() = "127.0.0.1:${computer.address.port}"

    @AfterTest
    fun cleanUp() {
        controller.close()
        computer.close()
    }

    private fun awaitSnapshot(state: String): LinkSnapshot {
        val deadline = System.currentTimeMillis() + 10_000
        while (System.currentTimeMillis() < deadline) {
            val snapshot = controller.take()
            if (snapshot.state == state) return snapshot
            notified.poll(100, TimeUnit.MILLISECONDS)
        }
        fail("No snapshot in state $state")
    }

    private fun link(): FakeComputer.Connection {
        assertNull(controller.connect(address, "k7qm-2xr9-ht4p"))
        val connection = computer.link()
        awaitSnapshot("linked")
        notified.clear()
        return connection
    }

    @Test
    fun `idle before a link`() {
        assertEquals(LinkSnapshot("idle"), controller.take())
        assertFalse(controller.relink())
        assertFalse(controller.send(listOf("{}")))
    }

    @Test
    fun `refuses addresses outside of the network, and what is no address or code`() {
        assertEquals(ConnectError.NOT_LOCAL, controller.connect("8.8.8.8", TEST_CODE))
        assertEquals(ConnectError.INVALID_ADDRESS, controller.connect("pc.local", TEST_CODE))
        assertEquals(ConnectError.INVALID_CODE, controller.connect(address, "abc"))
        assertEquals("idle", controller.take().state)
    }

    @Test
    fun `links, and tells what it is linked to`() {
        assertNull(controller.connect(address, "k7qm-2xr9-ht4p"))
        computer.link(name = "desk")

        val snapshot = awaitSnapshot("linked")
        assertEquals(address, snapshot.address)
        assertEquals("desk", snapshot.computer)
        assertTrue(snapshot.since!! > 0)
        assertFalse(snapshot.canRelink)
    }

    @Test
    fun `hands over each message once, and tells JS once until it reads`() {
        val connection = link()
        val sent = List(3) { """{"type":"run","id":$it,"code":"$it"}""" }
        sent.forEach(connection::send)

        val received = mutableListOf<String>()
        val deadline = System.currentTimeMillis() + 10_000
        while (received.size < 3 && System.currentTimeMillis() < deadline) {
            notified.poll(100, TimeUnit.MILLISECONDS)
            received += controller.take().messages
        }
        assertEquals(sent, received)
        assertEquals(emptyList(), controller.take().messages)
    }

    @Test
    fun `one notice for many messages`() {
        val connection = link()
        repeat(5) { connection.send("""{"type":"run","id":$it,"code":"x"}""") }
        Thread.sleep(500)
        assertEquals(1, notified.size)
        assertEquals(5, controller.take().messages.size)
    }

    @Test
    fun `sends to the computer`() {
        val connection = link()
        assertTrue(controller.send(listOf("""{"type":"result","id":1,"ok":true,"text":"2","ms":0}""")))
        assertEquals("""{"type":"result","id":1,"ok":true,"text":"2","ms":0}""", connection.receiveMessage())
    }

    @Test
    fun `ends the link when the app's JS started again, and links again on request`() {
        val connection = link()
        instance = Any()

        val closed = controller.take()
        assertEquals("closed", closed.state)
        assertEquals("restarted", closed.error)
        assertTrue(closed.canRelink)
        assertTrue(closed.restarted)
        assertFails { connection.receiveMessage() }

        // Once, so that the next start of the app doesn't offer it again
        assertFalse(controller.take().restarted)

        assertTrue(controller.relink())
        computer.link()
        assertEquals("linked", awaitSnapshot("linked").state)
    }

    @Test
    fun `the session notices a new JS by itself`() {
        link()
        instance = Any()
        assertNotNull(notified.poll(10, TimeUnit.SECONDS))
        assertEquals("restarted", awaitSnapshot("closed").error)
    }

    @Test
    fun `closing ends the link without an error`() {
        link()
        controller.close()
        val closed = awaitSnapshot("closed")
        assertNull(closed.error)
        assertTrue(closed.canRelink)
        assertFalse(closed.restarted)
    }

    @Test
    fun `a new link ends the one before`() {
        val first = link()
        FakeComputer().use { other ->
            assertNull(controller.connect("127.0.0.1:${other.address.port}", TEST_CODE))
            assertFails { first.receiveMessage() }
            other.link(name = "laptop")
            assertEquals("laptop", awaitSnapshot("linked").computer)
        }
    }

    @Test
    fun `too many messages that nobody reads end the link, and none of them runs`() {
        val connection = link()
        repeat(1_001) { connection.send("""{"type":"run","id":$it,"code":"x"}""") }

        // The phone closes the connection
        assertFails { connection.receiveMessage() }
        val closed = controller.take()
        assertEquals("closed", closed.state)
        assertEquals("protocol", closed.error)
        assertEquals(emptyList(), closed.messages)
    }

    @Test
    fun `a link that ended hands over nothing, also before the session told the controller`() {
        val told = CountDownLatch(1)
        val sessions = LinkedBlockingQueue<LinkSession>()
        val late = LinkController(
            currentInstance = { instance },
            notify = { notified += it },
            startSession = { target, code, listener ->
                // The session ends at once, but tells the controller only when the test lets it
                val slow = object : LinkSession.Listener by listener {
                    override fun onState(session: LinkSession, state: LinkState) {
                        if (state is LinkState.Closed) told.await(10, TimeUnit.SECONDS)
                        listener.onState(session, state)
                    }
                }
                LinkSession(target, code, slow, timeouts = LinkTimeouts(tickMs = 50), iterations = TEST_ITERATIONS)
                    .also { sessions += it; it.start() }
            },
        )
        try {
            assertNull(late.connect(address, TEST_CODE))
            val connection = computer.link()
            val session = assertNotNull(sessions.poll(10, TimeUnit.SECONDS))
            connection.send("""{"type":"run","id":1,"code":"x"}""")
            connection.socket.close()

            val deadline = System.currentTimeMillis() + 10_000
            while (session.state !is LinkState.Closed && System.currentTimeMillis() < deadline) Thread.sleep(5)
            val closed = late.take()
            assertEquals("closed", closed.state)
            assertEquals(emptyList(), closed.messages)
        } finally {
            told.countDown()
            late.close()
        }
    }

    @Test
    fun `messages that came before the computer ended the link don't run`() {
        val connection = link()
        connection.send("""{"type":"run","id":1,"code":"x"}""")
        connection.socket.close()

        val closed = awaitSnapshot("closed")
        assertEquals("closed", closed.error)
        assertEquals(emptyList(), closed.messages)
    }
}
