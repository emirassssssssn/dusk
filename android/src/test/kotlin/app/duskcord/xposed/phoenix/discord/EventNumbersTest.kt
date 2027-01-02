package app.duskcord.xposed.phoenix.discord

import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertNotNull

class EventNumbersTest {
    /** Built as Discord's reply event is: two whole numbers, and members that Duskcord has no business with. */
    @Suppress("unused")
    private class Reply(private val a: Int, private val b: Int) {
        private val c: Map<String, String> = mapOf("set-cookie" to "a cookie")
        private val d: String? = "an error"
        private val e: Boolean? = true
        private val f: List<String> = listOf("more")
        private val g: Long = 77L
        private val h: Int? = 5

        companion object {
            @JvmStatic
            private val COUNT = 9
        }
    }

    @Suppress("unused")
    private class Other(private val text: String)

    private val numbers = EventNumbers()

    @Test
    fun `reads the plain whole numbers of an event and nothing else`() {
        val found = assertNotNull(numbers.of(Reply(42, 200)))

        assertEquals(setOf(42, 200), found.toSet())
        assertEquals(2, found.size, "No long number, no boxed number and nothing that is shared by all events")
    }

    @Test
    fun `reads each event of a kind anew`() {
        numbers.of(Reply(1, 200))

        assertEquals(setOf(7, 404), numbers.of(Reply(7, 404))!!.toSet())
    }

    @Test
    fun `an event without whole numbers has none`() {
        assertContentEquals(IntArray(0), numbers.of(Other("text")))
    }
}
