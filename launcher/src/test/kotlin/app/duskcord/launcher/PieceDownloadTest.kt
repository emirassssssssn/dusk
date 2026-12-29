package app.duskcord.launcher

import java.io.File
import java.io.IOException
import java.util.Collections
import kotlin.concurrent.thread
import kotlin.io.path.createTempDirectory
import kotlin.random.Random
import kotlin.system.measureTimeMillis
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue

class PieceDownloadTest {
    private val root = createTempDirectory("duskcord").toFile()
    private val server = TestServer()

    // Random, so a piece in the wrong place can't go unnoticed. The last piece is shorter than the others.
    private val data = Random(7).nextBytes(1_050_000)
    private val size = data.size.toLong()
    private val target = File(root, "file.apk.part")
    private val pauses: MutableList<Long> = Collections.synchronizedList(mutableListOf())

    private fun pieces(
        tries: Int = 4,
        connections: Int = 4,
        direct: String? = null,
        open: Opener = server.open,
    ) = PieceDownload(
        open,
        "${server.address}/file",
        target,
        size,
        "file.apk",
        PIECE.toLong(),
        connections,
        tries,
        { pauses += it },
        direct,
    )

    private fun piece(index: Int): File {
        val start = index * PIECE
        return File(root, "file.apk.$start-${minOf(start + PIECE, data.size) - 1}.part")
    }

    private val kept get() = PieceDownload.piecesOf(root, "file.apk").sumOf { it.length() }

    /** How many bytes the requests asked for. */
    private val asked get() = server.requests.toList().sumOf { it.bytes!! }

    private fun serve() {
        server.pages["/file"] = TestServer.Page(data)
    }

    @AfterTest
    fun cleanUp() {
        server.close()
        root.deleteRecursively()
    }

    @Test
    fun `a file comes in pieces over several connections`() {
        serve()
        // So that the pieces take long enough to be on their way together.
        server.bytesPerSecond = 2_000_000
        val progress = mutableListOf<Long>()
        assertEquals(4, pieces().run(progress::add))

        assertContentEquals(data, target.readBytes())
        assertEquals(listOf("file.apk.part"), root.list()!!.toList())
        val ranges = List(11) { "bytes=${it * PIECE}-${minOf((it + 1) * PIECE, data.size) - 1}" }
        val inOrder = server.requests.map { it.range!! }.sortedBy { it.substringAfter('=').substringBefore('-').toInt() }
        assertEquals(ranges, inOrder)
        assertEquals(setOf("/file"), server.requests.map { it.path }.toSet())
        assertTrue(server.peak in 2..4, "${server.peak} at once")

        assertEquals(0, progress.first())
        assertEquals(size, progress.last())
        assertEquals(progress.sorted(), progress)
        assertEquals(progress.distinct(), progress)
    }

    @Test
    fun `several connections are faster where each one is slowed down`() {
        serve()
        server.bytesPerSecond = 1_000_000
        val one = measureTimeMillis { pieces(connections = 1).run({}) }
        assertContentEquals(data, target.readBytes())
        target.delete()
        val eight = measureTimeMillis { assertEquals(8, pieces(connections = 8).run({})) }
        assertContentEquals(data, target.readBytes())
        assertTrue(eight * 2 < one, "$eight ms with eight connections, $one ms with one")
    }

    @Test
    fun `a connection that breaks goes on with its piece`() {
        serve()
        server.breakAfter += listOf(10_000, 0, 20_000)
        assertEquals(1, pieces(connections = 1).run({}))
        assertContentEquals(data, target.readBytes())
        assertEquals(
            listOf("bytes=0-99999", "bytes=10000-99999", "bytes=10000-99999", "bytes=30000-99999", "bytes=100000-199999"),
            server.requests.take(5).map { it.range },
        )
        // A try that got something doesn't count against the next one.
        assertEquals(listOf(1500L, 3000L, 1500L), pauses)
        assertEquals(size, asked - 90_000 - 90_000 - 70_000)
    }

    @Test
    fun `what has arrived stays when it gives up`() {
        serve()
        server.breakAfter += List(4) { 30_000 }
        assertFailsWith<IOException> { pieces(tries = 1).run({}) }
        assertEquals(emptyList(), pauses)
        assertEquals(120_000, kept)
        assertFalse(target.exists())

        server.requests.clear()
        val progress = mutableListOf<Long>()
        pieces().run(progress::add)
        assertContentEquals(data, target.readBytes())
        assertEquals(120_000, progress.first())
        // Only what was missing is asked for.
        assertEquals(size - 120_000, asked)
        assertEquals(4, server.requests.count { it.range!!.startsWith("bytes=") && it.bytes == PIECE - 30_000L })
    }

    @Test
    fun `it goes on as long as it gets somewhere`() {
        serve()
        // The second try gets nothing, which is all that a connection tries here. But the first one got something.
        server.breakAfter += listOf(5_000, 0)
        assertEquals(1, pieces(tries = 2, connections = 1).run({}))
        assertContentEquals(data, target.readBytes())
        assertEquals(listOf("bytes=0-99999", "bytes=5000-99999", "bytes=5000-99999"), server.requests.take(3).map { it.range })
        assertEquals(listOf(1500L), pauses)

        // Without that, it would never end.
        target.delete()
        server.breakAfter += listOf(0, 0)
        assertFailsWith<IOException> { pieces(tries = 2, connections = 1).run({}) }
    }

    @Test
    fun `a server that never answers ends it`() {
        server.pages["/file"] = TestServer.Page(ByteArray(0), status = 503)
        val retries: MutableList<Int> = Collections.synchronizedList(mutableListOf())
        val failure = assertFailsWith<IOException> { pieces().run({}, retries::add) }
        assertEquals("HTTP 503", failure.message)
        // Four connections, with four tries each.
        assertEquals(16, server.requests.size)
        assertEquals(List(4) { listOf(1500L, 3000L, 4500L) }.flatten().sorted(), pauses.sorted())
        assertTrue(retries.isNotEmpty() && retries.all { it in 2..4 }, "$retries")
        assertEquals(emptyList(), root.list()!!.toList())
    }

    @Test
    fun `a file that one connection began is taken over`() {
        serve()
        target.writeBytes(data.copyOf(250_000))
        val progress = mutableListOf<Long>()
        pieces().run(progress::add)
        assertContentEquals(data, target.readBytes())
        assertEquals(250_000, progress.first())
        assertEquals(size - 250_000, asked)
        assertTrue("bytes=250000-299999" in server.requests.map { it.range })
    }

    @Test
    fun `nothing is lost if it ends while the pieces are put together`() {
        // The first two pieces and a part of the third are in the file already, and their own files are gone.
        target.writeBytes(data.copyOf(230_000))
        for (index in 2..10) piece(index).writeBytes(data.copyOfRange(index * PIECE, minOf((index + 1) * PIECE, data.size)))
        pieces().run({})
        assertContentEquals(data, target.readBytes())
        assertEquals(emptyList(), server.requests)
        assertEquals(listOf("file.apk.part"), root.list()!!.toList())
    }

    @Test
    fun `pieces that were cut differently are thrown away`() {
        serve()
        File(root, "file.apk.0-49999.part").writeBytes(data.copyOf(50_000))
        File(root, "file.apk.50000-99999.part").writeBytes(data.copyOfRange(50_000, 100_000))
        // Longer than a piece can be.
        piece(1).writeBytes(ByteArray(PIECE + 1))
        // Not a piece of this file.
        val other = File(root, "file.apk.en.0-99999.part").apply { writeText("Other") }
        pieces().run({})
        assertContentEquals(data, target.readBytes())
        assertEquals(size, asked)
        assertEquals(setOf("file.apk.part", other.name), root.list()!!.toSet())
    }

    @Test
    fun `a server that only sends whole files is told apart`() {
        server.pages["/file"] = TestServer.Page(data, supportsRange = false)
        assertFailsWith<NoRangesException> { pieces().run({}) }
        assertEquals(emptyList(), pauses)
        assertEquals(emptyList(), root.list()!!.toList())
    }

    @Test
    fun `a file that the server doesn't have ends it at once`() {
        assertEquals(404, assertFailsWith<StatusException> { pieces().run({}) }.status)
        assertEquals(emptyList(), pauses)
    }

    @Test
    fun `a file of another size isn't mixed in`() {
        server.pages["/file"] = TestServer.Page(data + ByteArray(10))
        val failure = assertFailsWith<WrongSizeException> { pieces().run({}) }
        assertEquals("The file has ${size + 10} bytes", failure.message)
        assertEquals(emptyList(), pauses)
        assertEquals(0, kept)
    }

    @Test
    fun `the server may refuse some of the connections`() {
        serve()
        server.bytesPerSecond = 2_000_000
        server.limit = 2
        assertEquals(4, pieces(tries = 2).run({}))
        assertContentEquals(data, target.readBytes())
        assertTrue(server.refused.get() > 0)
        assertEquals(2, server.peak)
    }

    @Test
    fun `the address that a server passes on to is asked directly`() {
        server.redirects["/file"] = "/direct"
        server.pages["/direct"] = TestServer.Page(data)
        pieces(connections = 1).run({})
        assertContentEquals(data, target.readBytes())
        assertEquals(1, server.requests.count { it.path == "/file" })
        assertEquals(11, server.requests.count { it.path == "/direct" })

        // Whoever asked for the size knows the address already.
        target.delete()
        server.requests.clear()
        pieces(direct = "${server.address}/direct").run({})
        assertContentEquals(data, target.readBytes())
        assertEquals(setOf("/direct"), server.requests.map { it.path }.toSet())
    }

    @Test
    fun `an address that stopped working is asked for again`() {
        server.redirects["/file"] = "/first"
        server.pages["/first"] = TestServer.Page(data)
        server.pages["/second"] = TestServer.Page(data)
        server.onRequest = { request ->
            // Google's addresses are only good for a while, and for the network that the phone had.
            if (request.path == "/first" && server.requests.count { it.path == "/first" } == 3) {
                server.pages["/first"] = TestServer.Page(ByteArray(0), status = 403)
                server.redirects["/file"] = "/second"
            }
        }
        pieces(connections = 1).run({})
        assertContentEquals(data, target.readBytes())
        assertEquals(2, server.requests.count { it.path == "/file" })
        assertEquals(3, server.requests.count { it.path == "/first" })
        // That isn't a broken connection.
        assertEquals(emptyList(), pauses)
    }

    @Test
    fun `it can be stopped, and goes on later`() {
        serve()
        server.bytesPerSecond = 500_000
        var failure: Throwable? = null
        val worker = thread {
            failure = runCatching {
                pieces().run({ if (it > 300_000) Thread.currentThread().interrupt() })
            }.exceptionOrNull()
        }
        worker.join(10_000)
        assertIs<InterruptedException>(failure)
        val left = kept
        assertTrue(left in 300_001 until size, "$left bytes")
        assertFalse(target.exists())
        // Nothing writes after it has ended.
        Thread.sleep(300)
        assertEquals(left, kept)

        server.bytesPerSecond = null
        server.requests.clear()
        pieces().run({})
        assertContentEquals(data, target.readBytes())
        assertEquals(size - left, asked)
    }

    @Test
    fun `a cancellation ends every connection`() {
        serve()
        server.bytesPerSecond = 200_000
        val connections = Connections(server.open)
        thread {
            Thread.sleep(300)
            connections.cancel()
        }
        val time = measureTimeMillis { assertFailsWith<InterruptedException> { pieces(open = connections).run({}) } }
        assertTrue(time < 3_000, "$time ms")
        assertEquals(emptyList(), pauses)
        val left = kept
        Thread.sleep(300)
        assertEquals(left, kept)
        // The next installation starts with new connections.
        connections.reset()
        server.bytesPerSecond = null
        pieces(open = connections).run({})
        assertContentEquals(data, target.readBytes())
    }

    @Test
    fun `a file of a release comes in pieces too`() {
        serve()
        val file = ReleaseFile("${server.address}/file", size, sha256(data))
        val apk = File(root, "duskcord.apk")
        val progress = mutableListOf<Long>()
        assertEquals(8, server.open.download(file, apk, pieceBytes = PIECE.toLong(), onProgress = progress::add))
        assertContentEquals(data, apk.readBytes())
        assertEquals(listOf("duskcord.apk"), root.list()!!.toList())
        assertEquals(size, progress.last())
        assertEquals(progress.sorted(), progress)
        assertEquals(11, server.requests.size)

        // Small files come over one connection, as before.
        server.requests.clear()
        assertEquals(1, server.open.download(file, apk) {})
        assertEquals(listOf<String?>(null), server.requests.map { it.range })

        fun assertProblem(problem: Problem, file: ReleaseFile, tries: Int = 1) {
            val failure = assertFailsWith<ProblemException> {
                server.open.download(file, apk, tries, PIECE.toLong()) {}
            }
            assertEquals(problem, failure.problem, failure.message)
            // Nothing of it stays.
            assertEquals(emptyList(), root.list()!!.toList())
        }
        assertProblem(Problem.UPDATE_INVALID, file.copy(sha256 = sha256(byteArrayOf(1))))
        assertProblem(Problem.UPDATE_INVALID, file.copy(size = size + 1))
        server.breakAfter += List(8) { 20_000 }
        assertProblem(Problem.UPDATE_UNREACHABLE, file)
        server.pages.remove("/file")
        assertProblem(Problem.UPDATE_UNREACHABLE, file)

        // A server that only sends whole files.
        server.pages["/file"] = TestServer.Page(data, supportsRange = false)
        assertEquals(1, server.open.download(file, apk, pieceBytes = PIECE.toLong()) {})
        assertContentEquals(data, apk.readBytes())
        assertEquals(listOf("duskcord.apk"), root.list()!!.toList())
    }

    private companion object {
        const val PIECE = 100_000
    }
}
