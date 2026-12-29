package app.duskcord.xposed.phoenix

import java.util.Collections
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class PhoenixStartupTest {
    private val starts = Collections.synchronizedList(mutableListOf<Pair<String, String>>())
    private val activities = mutableListOf<String>()
    private val startup = PhoenixStartup<String, String>(
        onStart = { context, sign -> starts += context to sign },
        onActivity = { activities += it },
    )

    private val share = "com.discord.nativeapp.ShareActivity"

    @Test
    fun `leaves the other client alone`() {
        startup.activityCreated("launcher", "com.discord.main.MainActivity", "app")
        startup.activityCreated("share", "com.discord.share.ShareActivity", "app")

        assertFalse(startup.active)
        assertEquals(emptyList(), starts)
        assertEquals(emptyList(), activities)
    }

    @Test
    fun `knows Phoenix from the start of its host`() {
        startup.hostStarts("app")

        assertTrue(startup.active)
        assertEquals(listOf("app" to "Discord starts Phoenix's host"), starts)
    }

    @Test
    fun `knows Phoenix from its bridge`() {
        startup.bridgeCreated("bridge context")

        assertTrue(startup.active)
        assertEquals(listOf("bridge context" to "Phoenix made the bridge to its core"), starts)
    }

    @Test
    fun `knows Phoenix from its main activity and gives it`() {
        startup.activityCreated("main", PhoenixStartup.MAIN_ACTIVITY, "app")

        assertTrue(startup.active)
        assertEquals(listOf("app" to "Phoenix's activity ${PhoenixStartup.MAIN_ACTIVITY} was created"), starts)
        assertEquals(listOf("main"), activities)
    }

    @Test
    fun `knows Phoenix from its share activity without giving it`() {
        startup.activityCreated("share", share, "app")

        assertTrue(startup.active)
        assertEquals(listOf("app" to "Phoenix's activity $share was created"), starts)
        assertEquals(emptyList(), activities)
    }

    @Test
    fun `takes no other activity of Phoenix's package as a sign`() {
        startup.activityCreated("tab", "com.discord.nativeapp.modules.CustomTabHostActivity", "app")

        assertFalse(startup.active)
        assertEquals(emptyList(), starts)
    }

    @Test
    fun `starts once, with the first sign`() {
        startup.hostStarts("app")
        startup.activityCreated("main", PhoenixStartup.MAIN_ACTIVITY, "app")
        startup.bridgeCreated("bridge context")
        startup.hostStarts("app")

        assertEquals(listOf("app" to "Discord starts Phoenix's host"), starts)
        assertEquals(listOf("main"), activities)
    }

    @Test
    fun `gives every new main activity`() {
        startup.activityCreated("first", PhoenixStartup.MAIN_ACTIVITY, "app")
        startup.activityCreated("second", PhoenixStartup.MAIN_ACTIVITY, "app")

        assertEquals(listOf("first", "second"), activities)
        assertEquals(1, starts.size)
    }

    // Parts for the other client ask while Duskcord's parts start for Phoenix.
    @Test
    fun `is active while it starts Duskcord's parts`() {
        var activeDuringStart = false
        lateinit var checked: PhoenixStartup<String, String>
        checked = PhoenixStartup(
            onStart = { _, _ -> activeDuringStart = checked.active },
            onActivity = {},
        )
        checked.hostStarts("app")

        assertTrue(activeDuringStart)
    }

    @Test
    fun `starts once when signs come from many threads`() {
        val ready = CountDownLatch(1)
        val workers = (0 until 9).map { i ->
            thread {
                ready.await(5, TimeUnit.SECONDS)
                when (i % 3) {
                    0 -> startup.hostStarts("app $i")
                    1 -> startup.bridgeCreated("bridge $i")
                    else -> startup.activityCreated("share $i", share, "app $i")
                }
            }
        }
        ready.countDown()
        workers.forEach { it.join(5000) }

        assertTrue(startup.active)
        assertEquals(1, starts.size)
    }
}
