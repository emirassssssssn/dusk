package app.duskcord.launcher

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.OutputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/** The server sends the whole file when it's asked for a part of it, so more than one connection is of no use. */
internal class NoRangesException : IOException("The server only sends whole files")

/** The server's file isn't as large as the caller said, so it's another file. */
internal class WrongSizeException(size: String) : IOException("The file has $size bytes")

/**
 * Downloads one file of a known size over several connections at once.
 *
 * One connection is often much slower than the phone's line. A server that sends a file for the first time in a
 * while gets it from elsewhere at that moment, and some networks slow each connection down. So every connection gets
 * a piece of the file, and writes it to a file of its own next to [target]. What has arrived of a piece stays for the
 * next try, and [target] only has the file once every piece is complete.
 */
internal class PieceDownload(
    private val open: Opener,
    /** A server may pass on to another address. That one is then asked directly, as long as it works. */
    private val address: String,
    private val target: File,
    private val size: Long,
    /** The pieces are `<stem>.<first byte>-<last byte>.part`. */
    private val stem: String,
    pieceBytes: Long = PIECE_BYTES,
    private val connections: Int = CONNECTIONS,
    /** How often a connection tries a piece in a row before it leaves that piece to the others. */
    private val tries: Int = DiscordDownload.TRIES,
    private val sleep: (Long) -> Unit = Thread::sleep,
    /** Where [address] passed on to earlier, if anyone knows. */
    @Volatile private var direct: String? = null,
) {
    private class Piece(val start: Long, val end: Long, val file: File) {
        val size = end - start + 1

        /** Only the connection that has the piece changes this. */
        @Volatile var received = 0L
        val isComplete get() = received == size
    }

    private val pieces = (0L until size step pieceBytes).map { start ->
        val end = minOf(start + pieceBytes, size) - 1
        Piece(start, end, File(target.parentFile, "$stem.$start-$end.$EXTENSION"))
    }
    private val received get() = pieces.sumOf { it.received }

    /** The pieces that no connection has. */
    private val waiting = ConcurrentLinkedQueue<Piece>()
    private val inUse: MutableSet<HttpURLConnection> = Collections.newSetFromMap(ConcurrentHashMap())

    /** The numbers of the tries that are about to start, for the screen. */
    private val retries = ConcurrentLinkedQueue<Int>()

    @Volatile private var workers = emptyList<Thread>()
    @Volatile private var isStopped = false
    @Volatile private var isCanceled = false
    @Volatile private var failure: Exception? = null
    @Volatile private var lastBreak: IOException? = null

    /**
     * Returns how many connections it used at most. [onProgress] gets how many bytes of the file are there, and
     * [onRetry] the number of the next try when a connection broke and nothing else arrives. Both run on this thread.
     *
     * Fails with a [NoRangesException] if the server can't send pieces, with a [StatusException] if it doesn't have
     * the file, with a [WrongSizeException] if its file has another size, and with another [IOException] if the
     * connections kept breaking.
     */
    fun run(onProgress: (Long) -> Unit, onRetry: (Int) -> Unit = {}): Int {
        takeOver()
        var most = 0
        var shown = -1L
        fun show() {
            val bytes = received
            val retry = generateSequence(retries::poll).lastOrNull()
            if (bytes != shown) {
                shown = bytes
                onProgress(bytes)
            } else if (retry != null) {
                // As long as other connections go on, one that broke is nothing to tell the user about.
                onRetry(retry)
            }
        }
        show()

        while (pieces.any { !it.isComplete }) {
            val before = received
            waiting.clear()
            waiting += pieces.filterNot { it.isComplete }
            val count = minOf(connections, waiting.size)
            most = maxOf(most, count)
            val done = CountDownLatch(count)
            workers = List(count) { number ->
                thread(start = false, isDaemon = true, name = "download-$number") {
                    try {
                        work()
                    } finally {
                        done.countDown()
                    }
                }
            }
            workers.forEach { it.start() }
            try {
                while (!done.await(TICK, TimeUnit.MILLISECONDS)) show()
                show()
            } catch (e: Throwable) {
                // A cancellation, or something that the caller's own code threw.
                end()
                throw e
            }
            failure?.let { throw it }
            if (isCanceled) throw InterruptedException()
            if (pieces.all { it.isComplete }) break
            // Every connection gave up. Another round is another try, and only worth it if this one got somewhere.
            if (tries <= 1 || received == before) throw lastBreak ?: IOException("The download stopped")
        }
        join()
        return most
    }

    /** What one connection does: a piece after the other, until there are none left. */
    private fun work() {
        while (!isStopped) {
            val piece = waiting.poll() ?: return
            var failures = 0
            while (true) {
                val before = piece.received
                try {
                    fetch(piece)
                    break
                } catch (e: Exception) {
                    if (isStopped) return
                    when (e) {
                        // The user canceled, which ends the connections before it reaches this thread.
                        is InterruptedException -> {
                            isCanceled = true
                            return stop()
                        }

                        is NoRangesException, is StatusException, is WrongSizeException -> return fail(e)

                        is IOException -> {
                            lastBreak = e
                            if (piece.received > before) failures = 0
                            if (++failures >= tries) {
                                // The server may not want this many connections. The others take the piece.
                                waiting += piece
                                return
                            }
                            retries += failures + 1
                            try {
                                sleep(failures * PAUSE)
                            } catch (_: InterruptedException) {
                                return
                            }
                        }

                        else -> return fail(e)
                    }
                }
            }
        }
    }

    private fun fail(e: Exception) {
        synchronized(this) { if (failure == null) failure = e }
        stop()
    }

    private fun stop() {
        isStopped = true
        inUse.forEach { runCatching { it.disconnect() } }
        workers.forEach { it.interrupt() }
    }

    /** Stops the connections, and waits for them, as nothing may write to the pieces after this. */
    private fun end() {
        stop()
        val wasInterrupted = Thread.interrupted()
        val until = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(STOP_WAIT)
        for (worker in workers) {
            val left = TimeUnit.NANOSECONDS.toMillis(until - System.nanoTime())
            if (left > 0) runCatching { worker.join(left) }
        }
        if (wasInterrupted) Thread.currentThread().interrupt()
    }

    /** Gets what is missing of [piece]. Asks [address] again if the address that it passed on to stopped working. */
    private fun fetch(piece: Piece) {
        while (true) {
            // A write that failed halfway may have left more than was counted.
            piece.received = piece.file.length()
            if (piece.isComplete) return
            val known = direct
            val first = piece.start + piece.received
            val prepare = { connection: HttpURLConnection ->
                connection.setRequestProperty("Range", "bytes=$first-${piece.end}")
                inUse += connection
                // Whoever stops the download ends the connections that are in the list by then.
                if (isStopped) throw InterruptedException()
            }
            val isThere = open.use(known ?: address, prepare) { connection ->
                try {
                    val status = connection.responseCode
                    when {
                        status == HttpURLConnection.HTTP_PARTIAL -> {
                            checkRange(connection.getHeaderField("Content-Range"), first)
                            if (known == null) direct = connection.url.toString().takeIf { it != address }
                            save(connection, piece)
                            true
                        }
                        // It was only for a while, or for the network that the phone had then.
                        known != null -> false
                        status == HttpURLConnection.HTTP_OK -> throw NoRangesException()
                        status == HttpURLConnection.HTTP_NOT_FOUND -> throw StatusException(status)
                        else -> throw IOException("HTTP $status")
                    }
                } catch (e: IOException) {
                    // Another one of the server's computers may do better.
                    forget(known)
                    throw e
                } finally {
                    inUse -= connection
                }
            }
            if (isThere) return
            forget(known)
        }
    }

    private fun forget(known: String?) {
        if (known != null) synchronized(this) { if (direct == known) direct = null }
    }

    /** The answer has to be the part that was asked for, of a file of the size that the pieces were cut for. */
    private fun checkRange(header: String?, first: Long) {
        val (start, total) = RANGE.matchEntire(header.orEmpty().trim())?.destructured
            ?: throw IOException("The server doesn't say which part of the file it sends")
        if (total != "*" && total.toLongOrNull() != size) throw WrongSizeException(total)
        if (start.toLongOrNull() != first) throw IOException("The server sent another part of the file")
    }

    private fun save(connection: HttpURLConnection, piece: Piece) {
        FileOutputStream(piece.file, true).use { output ->
            connection.inputStream.use { input ->
                val buffer = ByteArray(BUFFER)
                while (!piece.isComplete) {
                    if (isStopped) throw InterruptedException()
                    // A server may send more than it was asked for.
                    val read = input.read(buffer, 0, minOf(buffer.size.toLong(), piece.size - piece.received).toInt())
                    if (read < 0) break
                    output.write(buffer, 0, read)
                    piece.received += read
                }
            }
        }
        if (!piece.isComplete) throw IOException("Got ${piece.received} of ${piece.size} bytes of a piece")
    }

    /**
     * Looks at what earlier tries left. Pieces of another size are from a launcher that cut the file differently.
     * What a single connection left of [target] is cut into pieces, from the end, so that nothing is there twice.
     */
    private fun takeOver() {
        val own = pieces.mapTo(HashSet()) { it.file.name }
        piecesOf(target.parentFile, stem).filterNot { it.name in own }.forEach { it.delete() }
        for (piece in pieces) if (piece.file.length() > piece.size) piece.file.delete()

        val kept = target.length()
        if (kept in 1..size) {
            RandomAccessFile(target, "rw").use { whole ->
                for (piece in pieces.asReversed()) {
                    if (piece.start >= kept) continue
                    interruptible()
                    val there = minOf(piece.end + 1, kept) - piece.start
                    // A piece that has more is from a try that broke off while it put the pieces together.
                    if (there > piece.file.length()) {
                        whole.seek(piece.start)
                        FileOutputStream(piece.file).use { whole.copy(there, it) }
                    }
                    whole.setLength(piece.start)
                }
            }
        }
        target.delete()
        for (piece in pieces) piece.received = piece.file.length()
    }

    private fun RandomAccessFile.copy(bytes: Long, output: OutputStream) {
        val buffer = ByteArray(BUFFER)
        var left = bytes
        while (left > 0) {
            val read = read(buffer, 0, minOf(buffer.size.toLong(), left).toInt())
            if (read < 0) throw IOException("The file is shorter than it was")
            output.write(buffer, 0, read)
            left -= read
        }
    }

    /** Puts the pieces together. Each goes away once it's in [target], so that the file is never there twice. */
    private fun join() {
        FileOutputStream(target, true).use { output ->
            for (piece in pieces) {
                piece.file.inputStream().use { it.copyTo(output::write) {} }
                piece.file.delete()
            }
        }
        if (target.length() != size) throw IOException("Got ${target.length()} of $size bytes")
    }

    companion object {
        const val PIECE_BYTES = 4L * 1024 * 1024

        /** As many as download programs use. A connection that the server refuses leaves on its own. */
        const val CONNECTIONS = 8
        private const val EXTENSION = "part"
        private const val PAUSE = 1500L

        /** How often the caller hears about the progress. */
        private const val TICK = 100L

        /** How long all connections together get to end. One that is closed ends at once. */
        private const val STOP_WAIT = 10_000L

        // "bytes 100-199/1000", or "bytes 100-199/*" from a server that doesn't know the size.
        private val RANGE = Regex("bytes (\\d+)-\\d+/(\\d+|\\*)")

        /** What earlier tries left of the pieces of a file, by the [stem] of their names. */
        fun piecesOf(directory: File?, stem: String): List<File> {
            val names = Regex(Regex.escape(stem) + "\\.\\d+-\\d+\\." + EXTENSION)
            return directory?.listFiles().orEmpty().filter { names.matches(it.name) }
        }
    }
}
