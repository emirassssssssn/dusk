package app.duskcord.launcher

import java.io.File
import java.io.IOException
import java.io.InterruptedIOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.Collections
import java.util.concurrent.CountDownLatch
import kotlin.concurrent.thread
import kotlin.io.path.createTempDirectory
import kotlin.random.Random
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue

class DiscordDownloadTest {
    private val root = createTempDirectory("duskcord").toFile()
    private val signer = TestSigner(File(root, "discord-key"))
    private val first = TestServer()
    private val second = TestServer()
    private val directory = File(root, "downloads")
    private val version = DiscordVersion("352.6 - Alpha", 352206)
    private val parts = listOf("base", "config.arm64_v8a", "config.en", "config.xxhdpi")
    private val arm64 = listOf("arm64-v8a", "armeabi-v7a")

    private val originals = parts.associateWith { part ->
        testApk(
            File(root, "$part.apk"),
            signer,
            split = part.takeIf { it != "base" },
            // Random, so a piece in the wrong place can't go unnoticed.
            data = Random(part.hashCode()).nextBytes(if (part == "base") 1_000_000 else 1_000),
        ).readBytes()
    }

    private fun path(part: String, version: DiscordVersion = this.version) = "/tracker/download/${version.code}/$part"

    private fun serve(server: TestServer = first, supportsRange: Boolean = true) =
        originals.forEach { (part, bytes) -> server.pages[path(part)] = TestServer.Page(bytes, supportsRange) }

    private val pauses: MutableList<Long> = Collections.synchronizedList(mutableListOf())

    /** By default, the files here are too small for pieces. [inPieces] has pieces of 100,000 bytes. */
    private fun download(open: Opener = first.open, pieceBytes: Long = PieceDownload.PIECE_BYTES) = DiscordDownload(
        directory,
        listOf(first.address, second.address),
        setOf(signer.certificate),
        open,
        { pauses += it },
        pieceBytes,
        connections = 4,
    )

    private fun inPieces(tries: Int = DiscordDownload.TRIES, onEvent: (DownloadEvent) -> Unit = {}) =
        download(pieceBytes = PIECE).get(version, arm64, tries, onEvent)

    private val base get() = originals.getValue("base")

    /** The requests for the base APK, which is the only file here that is large enough for pieces. */
    private fun TestServer.forBase() = requests.toList().filter { it.path == path("base") }

    private fun get(tries: Int = DiscordDownload.TRIES, onEvent: (DownloadEvent) -> Unit = {}) =
        download().get(version, arm64, tries, onEvent)

    private val total = originals.values.sumOf { it.size.toLong() }
    private val host = "127.0.0.1"

    private fun assertProblem(problem: Problem, block: () -> Unit): ProblemException =
        assertFailsWith<ProblemException>(block = block).also { assertEquals(problem, it.problem, it.message) }

    private fun assertComplete(files: List<File>) {
        assertEquals(parts.map { "$it.apk" }, files.map { it.name })
        for ((part, file) in parts.zip(files)) assertContentEquals(originals[part], file.readBytes(), part)
        assertTrue(directory.walk().none { it.extension == "part" })
    }

    @AfterTest
    fun cleanUp() {
        first.close()
        second.close()
        root.deleteRecursively()
    }

    @Test
    fun `the servers are asked for a version without downloading it`() {
        serve(second)
        assertEquals(total, download().find(version, arm64))
        assertEquals(parts.map(::path), second.probes)
        assertEquals(emptyList(), second.requests)
        assertTrue(directory.listFiles().isNullOrEmpty())

        val missing = DiscordVersion("360.9 - Alpha", 360209)
        assertProblem(Problem.DOWNLOAD_MISSING) { download().find(missing, arm64) }

        second.tellsSize = false
        assertEquals(null, download().find(version, arm64))
    }

    @Test
    fun `everything is downloaded once`() {
        serve()
        val events = mutableListOf<DownloadEvent>()
        assertComplete(get(onEvent = events::add))
        assertEquals(parts.map(::path), first.probes)
        assertEquals(parts.map(::path), first.requests.map { it.path })

        val progress = events.filterIsInstance<DownloadEvent.Receiving>()
        assertEquals(progress.map { it.bytes }.sorted(), progress.map { it.bytes })
        // The size of everything is known before the first byte.
        assertEquals(setOf<Long?>(total), progress.map { it.total }.toSet())
        assertEquals(DownloadEvent.Receiving("config.xxhdpi.apk", 4, 4, host, total, total), progress.last())

        // Only complete downloads are verified.
        val verified = events.filterIsInstance<DownloadEvent.Verifying>()
        assertEquals(parts.map { "$it.apk" }, verified.map { it.file })
        assertEquals<List<DownloadEvent>>(verified, events.takeLast(4))
        assertEquals(0, verified.first().bytes)

        first.requests.clear()
        events.clear()
        assertComplete(get(onEvent = events::add))
        assertEquals<List<DownloadEvent>>(parts.map { DownloadEvent.Checking("$it.apk") }, events)
        assertEquals(emptyList(), first.requests)
        assertEquals(total, download().size())
        assertEquals(0, download().partialSize(version))
        assertTrue(download().isComplete(version, arm64))
        assertFalse(download().isComplete(version, listOf("x86_64")))
    }

    @Test
    fun `other processors get their own files`() {
        assertProblem(Problem.DOWNLOAD_MISSING) { download().get(version, listOf("armeabi-v7a", "armeabi")) {} }
        val arm = testApk(File(root, "arm.apk"), signer, split = "config.armeabi_v7a")
        serve()
        first.pages[path("config.armeabi_v7a")] = TestServer.Page(arm.readBytes())
        assertEquals("config.armeabi_v7a.apk", download().get(version, listOf("armeabi-v7a", "armeabi")) {}[1].name)
        assertProblem(Problem.INSTALL_INCOMPATIBLE) { download().get(version, listOf("riscv64")) {} }
    }

    @Test
    fun `a broken connection goes on where it stopped`() {
        serve()
        first.breakAfter += listOf(300_000, 200_000)
        assertComplete(get())
        val base = first.requests.filter { it.path == path("base") }
        assertEquals(listOf(null, "bytes=300000-", "bytes=500000-"), base.map { it.range })
        assertEquals(2, pauses.size)
        assertEquals(emptyList(), second.requests)
    }

    @Test
    fun `a broken connection is reported`() {
        serve()
        first.breakAfter += listOf(0, 0)
        val events = mutableListOf<DownloadEvent>()
        get(onEvent = events::add)
        assertEquals(
            listOf(DownloadEvent.Retrying(host, 2, 4), DownloadEvent.Retrying(host, 3, 4)),
            events.filterIsInstance<DownloadEvent.Retrying>(),
        )
    }

    @Test
    fun `it only tries as often as the user wants`() {
        serve()
        first.breakAfter += 300_000
        assertProblem(Problem.DOWNLOAD_UNREACHABLE) { get(tries = 1) }
        assertEquals(emptyList(), pauses)
        assertEquals(300_000, download().partialSize(version))

        val plan = download().plan(version, arm64) {}
        assertEquals(300_000, plan.kept)
        assertEquals(null, plan.total)
        plan.connect()
        assertEquals(total, plan.total)
        val progress = mutableListOf<DownloadEvent.Receiving>()
        get { if (it is DownloadEvent.Receiving) progress += it }
        // What is there already counts from the start.
        assertEquals(300_000, progress.first().bytes)
    }

    @Test
    fun `servers don't have to say how large a file is`() {
        serve()
        first.tellsSize = false
        val progress = mutableListOf<DownloadEvent.Receiving>()
        assertComplete(get { if (it is DownloadEvent.Receiving) progress += it })
        assertEquals(setOf<Long?>(null), progress.map { it.total }.toSet())
        assertEquals(total, progress.last().bytes)
    }

    @Test
    fun `a later try goes on too`() {
        serve()
        first.breakAfter += listOf(300_000, 0, 0, 0, 0)
        // That the second server has nothing is less important.
        val failure = assertProblem(Problem.DOWNLOAD_UNREACHABLE) { get() }
        assertEquals(listOf(Problem.DOWNLOAD_MISSING), failure.suppressed.map { (it as ProblemException).problem })
        assertComplete(get())
        assertEquals("bytes=300000-", first.requests.last { it.path == path("base") }.range)
    }

    @Test
    fun `servers that can't continue start again`() {
        serve(supportsRange = false)
        first.breakAfter += 300_000
        assertComplete(get())
    }

    @Test
    fun `a file that was complete already isn't downloaded again`() {
        serve()
        File(directory, "352206").mkdirs()
        File(directory, "352206/base.apk.part").writeBytes(originals.getValue("base"))
        assertComplete(get())
        assertEquals(0, first.requests.count { it.path == path("base") })
    }

    @Test
    fun `the second server helps out`() {
        serve(second)
        assertComplete(get())

        directory.deleteRecursively()
        originals.keys.forEach { first.pages[path(it)] = TestServer.Page(ByteArray(0), status = 503) }
        assertComplete(get())
    }

    @Test
    fun `files that Discord didn't sign are refused`() {
        val foreign = TestSigner(File(root, "foreign-key"))
        serve()
        val fake = testApk(File(root, "fake.apk"), foreign, data = Random(1).nextBytes(5_000)).readBytes()
        first.pages[path("base")] = TestServer.Page(fake)
        second.pages[path("base")] = TestServer.Page(fake)
        assertProblem(Problem.DOWNLOAD_INVALID) { get() }
        // Both servers had their chance, and the other files are kept.
        for (server in listOf(first, second)) assertEquals(1, server.requests.count { it.path == path("base") })
        assertEquals(total - originals.getValue("base").size, download().size())

        // The other server has the right one.
        serve(second)
        assertComplete(get())
    }

    @Test
    fun `wrong files are refused`() {
        serve()
        fun refuse(bytes: ByteArray) {
            first.pages[path("base")] = TestServer.Page(bytes)
            second.pages[path("base")] = TestServer.Page(bytes)
            assertProblem(Problem.DOWNLOAD_INVALID) { get() }
        }
        refuse("<html>Blocked</html>".toByteArray())
        refuse(originals.getValue("config.en"))
        refuse(testApk(File(root, "old.apk"), signer, versionCode = 351000).readBytes())
        refuse(testApk(File(root, "other.apk"), signer, packageName = "com.example").readBytes())
    }

    @Test
    fun `a file that changed on the disk is downloaded again`() {
        serve()
        val base = get().first()
        base.writeBytes(base.readBytes().also { it[500_000]++ })
        assertComplete(get())
        assertEquals(2, first.requests.count { it.path == path("base") })
    }

    @Test
    fun `older versions are deleted`() {
        serve()
        val old = File(directory, "351000/base.apk").apply { parentFile!!.mkdirs() }.apply { writeText("Old") }
        get()
        assertFalse(old.exists())
    }

    @Test
    fun `nothing reachable`() {
        first.close()
        second.close()
        assertProblem(Problem.DOWNLOAD_UNREACHABLE) { get() }
    }

    @Test
    fun `every server is asked before any of them is asked again`() {
        originals.keys.forEach { first.pages[path(it)] = TestServer.Page(ByteArray(0), status = 503) }
        serve(second)
        assertComplete(get())
        assertEquals(listOf(path("base")), first.probes)
        assertEquals(emptyList(), pauses)

        directory.deleteRecursively()
        originals.keys.forEach { second.pages[path(it)] = TestServer.Page(ByteArray(0), status = 503) }
        first.probes.clear()
        second.probes.clear()
        assertProblem(Problem.DOWNLOAD_UNREACHABLE) { get(tries = 3) }
        for (server in listOf(first, second)) assertEquals(List(3) { path("base") }, server.probes)
        assertEquals(2, pauses.size)
    }

    @Test
    fun `large files come in pieces over several connections`() {
        serve()
        first.bytesPerSecond = 4_000_000
        val events = mutableListOf<DownloadEvent>()
        assertComplete(inPieces(onEvent = events::add))

        val pieces = first.forBase()
        assertEquals((base.size + PIECE - 1) / PIECE, pieces.size.toLong())
        assertEquals(base.size.toLong(), pieces.sumOf { it.bytes!! })
        assertTrue(first.peak in 2..4, "${first.peak} at once")
        // The other files are small, and come whole.
        assertEquals(List(3) { null }, first.requests.filter { it.path != path("base") }.map { it.range })

        val progress = events.filterIsInstance<DownloadEvent.Receiving>()
        assertEquals(progress.map { it.bytes }.sorted(), progress.map { it.bytes })
        assertEquals(setOf<Long?>(total), progress.map { it.total }.toSet())
        assertEquals(DownloadEvent.Receiving("config.xxhdpi.apk", 4, 4, host, total, total), progress.last())

        val received = events.filterIsInstance<DownloadEvent.Received>()
        assertEquals(parts.map { "$it.apk" }, received.map { it.file })
        assertEquals(listOf(4, 1, 1, 1), received.map { it.connections })
        assertEquals(originals.values.map { it.size.toLong() }, received.map { it.bytes })
        assertEquals(0, download().partialSize(version))
    }

    @Test
    fun `pieces are kept and counted`() {
        serve()
        first.breakAfter += List(4) { 30_000 }
        val failure = assertProblem(Problem.DOWNLOAD_UNREACHABLE) { inPieces(tries = 1) }
        // The second server doesn't have the file, which takes nothing away.
        assertEquals(listOf(Problem.DOWNLOAD_MISSING), failure.suppressed.map { (it as ProblemException).problem })
        assertEquals(emptyList(), pauses)
        assertEquals(120_000, download().partialSize(version))
        assertFalse(File(directory, "352206/base.apk.part").exists())

        val plan = download(pieceBytes = PIECE).plan(version, arm64) {}
        assertEquals(120_000, plan.kept)
        first.requests.clear()
        val events = mutableListOf<DownloadEvent>()
        assertComplete(inPieces(onEvent = events::add))
        // What is there already counts from the start, and isn't asked for again.
        assertEquals(120_000, events.filterIsInstance<DownloadEvent.Receiving>().first().bytes)
        assertEquals(base.size - 120_000L, first.forBase().sumOf { it.bytes!! })
        assertEquals(base.size - 120_000L, events.filterIsInstance<DownloadEvent.Received>().first().bytes)
    }

    @Test
    fun `what one connection left of a file goes on in pieces`() {
        serve()
        first.breakAfter += 250_000
        assertProblem(Problem.DOWNLOAD_UNREACHABLE) { get(tries = 1) }
        assertEquals(250_000, File(directory, "352206/base.apk.part").length())

        first.requests.clear()
        assertComplete(inPieces())
        assertEquals(base.size - 250_000L, first.forBase().sumOf { it.bytes!! })
    }

    @Test
    fun `servers that only send whole files get one connection`() {
        serve(supportsRange = false)
        val events = mutableListOf<DownloadEvent>()
        assertComplete(inPieces(onEvent = events::add))
        assertEquals(listOf(1, 1, 1, 1), events.filterIsInstance<DownloadEvent.Received>().map { it.connections })
        assertEquals(emptyList(), pauses)
    }

    @Test
    fun `the pieces come from where the server passes on to`() {
        serve()
        first.redirects[path("base")] = "/google/base"
        first.pages["/google/base"] = TestServer.Page(base)
        assertComplete(inPieces())
        // The answer about the size already said where the file is.
        assertEquals(emptyList(), first.forBase())
        assertEquals(base.size.toLong(), first.requests.filter { it.path == "/google/base" }.sumOf { it.bytes!! })
    }

    @Test
    fun `the second server helps out with pieces`() {
        serve(second)
        originals.keys.forEach { first.pages[path(it)] = TestServer.Page(ByteArray(0), status = 503) }
        assertComplete(inPieces())
        assertEquals(base.size.toLong(), second.forBase().sumOf { it.bytes!! })

    }

    @Test
    fun `a file in pieces that Discord didn't sign is refused`() {
        val foreign = TestSigner(File(root, "foreign-key"))
        val fake = testApk(File(root, "fake.apk"), foreign, data = Random(1).nextBytes(500_000)).readBytes()
        for (server in listOf(first, second)) {
            serve(server)
            server.pages[path("base")] = TestServer.Page(fake)
        }
        assertProblem(Problem.DOWNLOAD_INVALID) { inPieces() }
        // Both servers had their chance, with all of the file. Nothing of it stays, and the other files are kept.
        for (server in listOf(first, second)) assertEquals(fake.size.toLong(), server.forBase().sumOf { it.bytes!! })
        assertEquals(total - base.size, download().partialSize(version))

        // The other server has the right one, which has another size than the first server said.
        serve(second)
        assertComplete(inPieces())
    }

    @Test
    fun `pieces of another server's file aren't mixed in`() {
        serve()
        serve(second)
        // The first server has another file in place of the base APK, and breaks off for good with a part of it there.
        first.pages[path("base")] = TestServer.Page(base + ByteArray(150_000))
        first.breakAfter += List(4) { 30_000 }
        val events = mutableListOf<DownloadEvent>()
        assertComplete(inPieces(tries = 1, onEvent = events::add))
        assertEquals(4, first.forBase().size)
        assertTrue(second.forBase().sumOf { it.bytes!! } >= base.size)
        // The total is the one of the files that came in the end.
        assertEquals(total, events.filterIsInstance<DownloadEvent.Receiving>().last().total)
    }

    @Test
    fun `pieces can be stopped`() {
        serve()
        first.bytesPerSecond = 500_000
        var failure: Throwable? = null
        val worker = thread {
            failure = runCatching {
                inPieces { if (it is DownloadEvent.Receiving && it.bytes > 300_000) Thread.currentThread().interrupt() }
            }.exceptionOrNull()
        }
        worker.join(10_000)
        assertIs<InterruptedException>(failure)
        val kept = download().partialSize(version)
        assertTrue(kept in 300_001 until base.size, "$kept bytes")

        // The server may only now see the last requests from before.
        Thread.sleep(300)
        assertEquals(kept, download().partialSize(version))
        first.bytesPerSecond = null
        first.requests.clear()
        assertComplete(inPieces())
        assertEquals(base.size - kept, first.forBase().sumOf { it.bytes!! })
    }

    /** Stops a download at the first event that [isTime] picks, and returns how it ended. */
    private fun stop(isTime: (DownloadEvent) -> Boolean): Throwable? {
        var failure: Throwable? = null
        val worker = thread {
            failure = runCatching { get { if (isTime(it)) Thread.currentThread().interrupt() } }.exceptionOrNull()
        }
        worker.join(10_000)
        return failure
    }

    @Test
    fun `it can be stopped`() {
        serve()
        assertIs<InterruptedException>(stop { it is DownloadEvent.Receiving && it.bytes > 100_000 })
        assertTrue(File(directory, "352206/base.apk.part").length() > 0)
        assertComplete(get())
    }

    @Test
    fun `nothing is lost if it's stopped during a check`() {
        serve()
        assertIs<InterruptedException>(stop { it is DownloadEvent.Verifying })
        assertEquals(total, download().partialSize(version))
        first.requests.clear()
        assertComplete(get())

        assertIs<InterruptedException>(stop { it is DownloadEvent.Checking })
        assertEquals(total, download().size())
        assertComplete(get())
        assertEquals(emptyList(), first.requests)
    }

    @Test
    fun `a connection that forgets the interrupt doesn't start again`() {
        serve()
        var opened = 0
        lateinit var connections: Connections
        connections = Connections { url ->
            opened++
            object : HttpURLConnection(URL(url)) {
                override fun connect() = Unit
                override fun usingProxy() = false
                override fun disconnect() = Unit

                // As in Android's okio.Timeout, which clears the interrupt.
                override fun getResponseCode(): Int {
                    connections.cancel()
                    throw InterruptedIOException("thread interrupted")
                }
            }
        }
        val events = mutableListOf<DownloadEvent>()
        assertFailsWith<InterruptedException> { download(connections).get(version, arm64, onEvent = events::add) }
        assertEquals(1, opened)
        assertEquals<List<DownloadEvent>>(listOf(DownloadEvent.Connecting(host)), events)
        assertEquals(emptyList(), pauses)

        assertFailsWith<InterruptedException> { connections.use(first.address) {} }
        assertEquals(1, opened)
    }

    @Test
    fun `waiting for a server ends with a cancellation`() {
        val isClosed = CountDownLatch(1)
        val connections = Connections { url ->
            object : HttpURLConnection(URL(url)) {
                override fun connect() = Unit
                override fun usingProxy() = false
                override fun disconnect() = isClosed.countDown()
                override fun getResponseCode(): Int {
                    isClosed.await()
                    throw IOException("Socket closed")
                }
            }
        }
        thread { Thread.sleep(50); connections.cancel() }
        assertFailsWith<InterruptedException> { connections.use(first.address) { it.responseCode } }

        connections.reset()
        assertFailsWith<IOException> { connections.use(first.address) { it.responseCode } }
    }

    private companion object {
        const val PIECE = 100_000L
    }
}
