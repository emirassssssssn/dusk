package app.duskcord.xposed.link

import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.test.*

class LinkSessionTest {
    private val computer = FakeComputer()
    private val states = LinkedBlockingQueue<LinkState>()
    private val messages = LinkedBlockingQueue<String>()
    private val stay = AtomicBoolean(true)
    private val sockets = mutableListOf<Socket>()

    private val listener = object : LinkSession.Listener {
        override fun onState(session: LinkSession, state: LinkState) {
            states += state
        }

        override fun onMessage(session: LinkSession, text: String) {
            messages += text
        }

        override fun shouldStay(session: LinkSession) = stay.get()
    }

    @AfterTest
    fun cleanUp() {
        computer.close()
        sockets.forEach { it.close() }
    }

    private fun session(
        target: InetSocketAddress = computer.address,
        code: String = TEST_CODE,
        timeouts: LinkTimeouts = LinkTimeouts(tickMs = 50),
    ) = LinkSession(target, code, listener, { LinkSocket().also { sockets += it } }, timeouts, TEST_ITERATIONS).also { it.start() }

    private inline fun <reified T : LinkState> awaitState(): T {
        while (true) {
            val state = states.poll(10, TimeUnit.SECONDS) ?: fail("No state ${T::class.simpleName}")
            if (state is T) return state
            if (state is LinkState.Closed) fail("Closed with $state while waiting for ${T::class.simpleName}")
        }
    }

    private fun awaitClosed(): LinkState.Closed {
        while (true) {
            val state = states.poll(10, TimeUnit.SECONDS) ?: fail("Not closed")
            if (state is LinkState.Closed) return state
        }
    }

    @Test
    fun `links with the right code, and passes messages both ways`() {
        val session = session()
        val connection = computer.link(name = "desk")

        val linked = awaitState<LinkState.Linked>()
        assertEquals("desk", linked.computer)
        assertEquals(linked, session.state)

        connection.send("""{"type":"run","id":1,"code":"1 + 1"}""")
        assertEquals("""{"type":"run","id":1,"code":"1 + 1"}""", messages.poll(10, TimeUnit.SECONDS))

        assertTrue(session.send(listOf("""{"type":"result","id":1,"ok":true,"text":"2","ms":1}""")))
        assertEquals("""{"type":"result","id":1,"ok":true,"text":"2","ms":1}""", connection.receiveMessage())
    }

    @Test
    fun `goes through connecting and checking first`() {
        val session = LinkSession(computer.address, TEST_CODE, listener, iterations = TEST_ITERATIONS)
        assertEquals(LinkState.Connecting, session.state)

        session.start()
        computer.link()
        assertIs<LinkState.Checking>(states.poll(10, TimeUnit.SECONDS))
        assertIs<LinkState.Linked>(states.poll(10, TimeUnit.SECONDS))
        session.close()
    }

    @Test
    fun `a computer that proves another code is refused, and gets no proof`() {
        session()
        val (connection, nonce) = computer.accept()
        computer.challenge(connection, nonce, proveCode = "K7QM2XR9HT4Q")

        assertEquals(LinkError.WRONG_CODE, awaitClosed().error)
        assertFailsWith<java.io.EOFException> { connection.readLine() }
    }

    @Test
    fun `tells a busy computer and one of another version`() {
        session()
        computer.accept().first.writeLine("""{"duskcordLink":1,"step":"busy"}""")
        assertEquals(LinkError.BUSY, awaitClosed().error)

        session()
        computer.accept().first.writeLine("""{"duskcordLink":2,"step":"unsupported"}""")
        assertEquals(LinkError.VERSION, awaitClosed().error)

        session()
        computer.accept().first.writeLine("""{"duskcordLink":2,"step":"challenge"}""")
        assertEquals(LinkError.VERSION, awaitClosed().error)
    }

    @Test
    fun `refuses a challenge that isn't one`() {
        for (line in listOf("hello", """{"duskcordLink":1,"step":"challenge","nonce":"AA=="}""", """{"duskcordLink":{},"step":[]}""")) {
            session()
            computer.accept().first.writeLine(line)
            assertEquals(LinkError.PROTOCOL, awaitClosed().error, line)
        }
    }

    @Test
    fun `nothing at the address`() {
        val port = ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { it.localPort }
        session(InetSocketAddress(InetAddress.getLoopbackAddress(), port))
        assertEquals(LinkError.UNREACHABLE, awaitClosed().error)
    }

    @Test
    fun `the computer closing during the check`() {
        session()
        computer.accept().first.socket.close()
        assertEquals(LinkError.REFUSED, awaitClosed().error)
    }

    @Test
    fun `the computer ending the link`() {
        session()
        val connection = computer.link()
        awaitState<LinkState.Linked>()
        connection.socket.close()
        assertEquals(LinkError.CLOSED, awaitClosed().error)
    }

    @Test
    fun `a frame that was changed ends the link`() {
        session()
        val connection = computer.link()
        awaitState<LinkState.Linked>()

        val frame = LinkCrypto.decode(connection.sealer.seal("""{"type":"ping"}"""), 31)!!
        frame[0] = (frame[0].toInt() xor 1).toByte()
        connection.writeLine(LinkCrypto.encode(frame))
        assertEquals(LinkError.PROTOCOL, awaitClosed().error)
    }

    @Test
    fun `a line that is too long ends the link`() {
        session()
        val connection = computer.link()
        awaitState<LinkState.Linked>()
        connection.output.write(ByteArray(LinkSession.MAX_LINE_BYTES + 1) { 'a'.code.toByte() })
        connection.output.flush()
        assertEquals(LinkError.PROTOCOL, awaitClosed().error)
    }

    @Test
    fun `pings while quiet, and ends a link that went silent`() {
        session(timeouts = LinkTimeouts(tickMs = 20, pingMs = 50, silenceMs = 400))
        val connection = computer.link()
        awaitState<LinkState.Linked>()

        assertEquals("""{"type":"ping"}""", connection.receive())
        assertEquals(LinkError.LOST, awaitClosed().error)
    }

    @Test
    fun `pings from the computer keep the link and reach no listener`() {
        val session = session(timeouts = LinkTimeouts(tickMs = 20, pingMs = 50, silenceMs = 300))
        val connection = computer.link()
        awaitState<LinkState.Linked>()

        repeat(12) {
            connection.send("""{"type":"ping"}""")
            Thread.sleep(50)
        }
        assertIs<LinkState.Linked>(session.state)
        assertTrue(messages.isEmpty())
    }

    @Test
    fun `ends the link when the app's JS started again`() {
        session()
        computer.link()
        awaitState<LinkState.Linked>()
        stay.set(false)
        assertEquals(LinkError.RESTARTED, awaitClosed().error)
    }

    @Test
    fun `the phone ending the link`() {
        val session = session()
        val connection = computer.link()
        awaitState<LinkState.Linked>()

        session.close()
        assertEquals(LinkState.Closed(null), awaitClosed())
        assertFails { connection.receiveMessage() }
        assertFalse(session.send(listOf("{}")))
    }

    @Test
    fun `sends only while linked, and nothing too long`() {
        val session = session()
        assertFalse(session.send(listOf("{}")))

        computer.link()
        awaitState<LinkState.Linked>()
        assertFalse(session.send(listOf("x".repeat(LinkSession.MAX_MESSAGE_BYTES + 1))))
        assertFalse(session.send(List(LinkSession.MAX_OUTBOX + 1) { "{}" }))
        assertTrue(session.send(listOf("{}")))
    }

    @Test
    fun `a check that takes too long`() {
        session(timeouts = LinkTimeouts(tickMs = 50, handshakeMs = 300))
        computer.accept()
        assertEquals(LinkError.LOST, awaitClosed().error)
    }
}
