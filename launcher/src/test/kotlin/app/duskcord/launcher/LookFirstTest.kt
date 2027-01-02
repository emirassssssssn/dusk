package app.duskcord.launcher

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking

/** An installation looks for the newest Duskcord before it starts, see `LauncherModel.lookFirst`. */
class LookFirstTest {
    private val file = ReleaseFile("https://example.com", 1, "00")
    private val discord = DiscordVersion("361.11 - Alpha", 361211)
    private val parts = Update.Parts("1.17.12", 11712, discord, file, file, Channel.TEST)
    private val newer = parts.copy(versionName = "1.17.13", versionCode = 11713)
    private val launcher = Update.Launcher("2.4.2", 20402, file, Channel.TEST)

    private fun after(
        known: Update?,
        found: Update?,
        isNewDiscord: Boolean = false,
        asksFirst: Boolean = false,
        isChosen: Boolean = false,
    ) = afterLook(known, found, isNewDiscord, asksFirst, isChosen)

    @Test
    fun `a Duskcord that the look finds goes into the installation`() {
        // The main button was pressed before the launcher knew of the new Duskcord
        assertEquals(AfterLook.GO_ON, after(known = null, found = parts))
        // Nothing new, or GitHub didn't answer
        assertEquals(AfterLook.GO_ON, after(known = null, found = null))
        assertEquals(AfterLook.GO_ON, after(known = parts, found = parts))
        assertEquals(AfterLook.GO_ON, after(known = parts, found = newer))
        // The newest Discord changed with the look, which is what the button installs anyway
        assertEquals(AfterLook.GO_ON, after(known = null, found = null, isNewDiscord = true))
        assertEquals(AfterLook.GO_ON, after(known = null, found = parts, isNewDiscord = true))
    }

    @Test
    fun `a launcher that the look finds comes first`() {
        assertEquals(AfterLook.SHOW, after(known = null, found = launcher))
        assertEquals(AfterLook.SHOW, after(known = parts, found = launcher))
        assertEquals(AfterLook.SHOW, after(known = null, found = launcher, isNewDiscord = true, asksFirst = true))
        // The user knew of it, and chose to go on with this launcher
        assertEquals(AfterLook.GO_ON, after(known = launcher, found = launcher))
        assertEquals(AfterLook.GO_ON, after(known = launcher, found = null))
        // The list of Discord versions has no word about a launcher, so it would end there without a reason
        assertEquals(AfterLook.GO_ON, after(known = null, found = launcher, isChosen = true))
        assertEquals(AfterLook.GO_ON, after(known = parts, found = launcher, isChosen = true))
    }

    @Test
    fun `a download that nobody was asked about waits for the question about mobile data`() {
        assertEquals(AfterLook.SHOW, after(known = null, found = parts, asksFirst = true))
        assertEquals(AfterLook.SHOW, after(known = null, found = null, isNewDiscord = true, asksFirst = true))
        assertEquals(AfterLook.SHOW, after(known = launcher, found = launcher, isNewDiscord = true, asksFirst = true))
        // Nothing more to download than before
        assertEquals(AfterLook.GO_ON, after(known = null, found = null, asksFirst = true))
        assertEquals(AfterLook.GO_ON, after(known = launcher, found = launcher, asksFirst = true))
        // The user was asked for the Duskcord that was known. A newer one is the same kind of download.
        assertEquals(AfterLook.GO_ON, after(known = parts, found = newer, asksFirst = true))
        // Another try of an installation with a chosen Discord keeps the promise too
        assertEquals(AfterLook.SHOW, after(known = null, found = parts, asksFirst = true, isChosen = true))
    }

    @Test
    fun `an installation waits for a look that ends in time`() = runBlocking {
        val look = launch { delay(50) }
        assertTrue(look.joinWithin(5_000))
        assertTrue(look.isCompleted)
        // One that is over already doesn't hold anything up
        assertTrue(look.joinWithin(1))
        assertTrue(Job().apply { complete() }.joinWithin(1))
    }

    @Test
    fun `an installation doesn't wait for a look that takes too long`() = runBlocking {
        val answer = CompletableDeferred<Unit>()
        var isOver = false
        val look = launch {
            answer.await()
            isOver = true
        }
        assertFalse(look.joinWithin(50))
        // The look goes on, and says what it found when the server answers
        assertTrue(look.isActive)
        assertFalse(isOver)
        answer.complete(Unit)
        look.join()
        assertTrue(isOver)
    }

    @Test
    fun `a look that failed or was canceled counts as over`() = runBlocking {
        val canceled = launch { delay(60_000) }
        canceled.cancel()
        assertTrue(canceled.joinWithin(5_000))

        val failed = CompletableDeferred<Unit>().apply { completeExceptionally(IllegalStateException("no network")) }
        assertTrue(failed.joinWithin(5_000))
    }

    @Test
    fun `canceling the installation ends the wait`() = runBlocking {
        val look = launch { delay(60_000) }
        val started = CompletableDeferred<Unit>()
        var failure: Throwable? = null
        val installation = launch(start = CoroutineStart.UNDISPATCHED) {
            started.complete(Unit)
            failure = runCatching { look.joinWithin(60_000) }.exceptionOrNull()
        }
        started.await()
        installation.cancelAndJoin()
        assertTrue(failure is CancellationException, "$failure")
        // Only the wait ended
        assertTrue(look.isActive)
        look.cancelAndJoin()
    }
}
