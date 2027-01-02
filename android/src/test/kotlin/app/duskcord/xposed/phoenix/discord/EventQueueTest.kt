package app.duskcord.xposed.phoenix.discord

import java.lang.reflect.Method
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

class EventQueueTest {
    /** A function of Discord's own Kotlin, which Duskcord only knows by its shape. */
    fun interface Callback {
        fun invoke(): Any?
    }

    interface Event {
        fun number(): Int
    }

    interface Two {
        fun one()
        fun two()
    }

    class Guest

    @Suppress("unused", "UNUSED_PARAMETER")
    object Methods {
        @JvmStatic
        fun enqueue(guest: Guest, event: Event, body: ByteArray?, later: Callback?, after: Callback?, other: Any?, defaults: Int) = Unit

        @JvmStatic
        fun strange(guest: Guest, event: Event, body: ByteArray?, later: Two?, after: Two?, other: Any?, defaults: Int) = Unit

        @JvmStatic
        fun mixed(guest: Guest, event: Event, body: ByteArray?, later: Callback?, after: Runnable?, other: Any?, defaults: Int) = Unit

        fun named(name: String): Method = Methods::class.java.methods.single { it.name == name }
    }

    private val calls = ArrayList<Array<Any?>>()
    private val main = ArrayList<() -> Unit>()
    private val ran = ArrayList<String>()
    private val guest = Guest()
    private val event = object : Event {
        override fun number() = 1
    }

    private val queue = assertNotNull(EventQueue.of(Methods.named("enqueue"), { calls += it }, { main += it }))

    private fun args(later: Callback? = null, after: Callback? = Callback { ran += "after" }, mask: Int = 52) =
        arrayOf(guest, event, byteArrayOf(1, 2), later, after, null, mask)

    @Test
    fun `a message that waited goes on with everything that came with it`() {
        val args = args()
        queue.delivery(args).pass(byteArrayOf(1, 2))

        val call = calls.single()
        assertContentEquals(args.copyOf().also { it[2] = null }, call.copyOf().also { it[2] = null })
        assertContentEquals(byteArrayOf(1, 2), call[2] as ByteArray)
        // Phoenix runs the function itself, once its core took the message
        assertTrue(ran.isEmpty())
        assertContentEquals(byteArrayOf(1, 2), args[2] as ByteArray, "What the hook got stays as it was")
    }

    @Test
    fun `a changed message goes on in the place of the one that came`() {
        queue.delivery(args()).pass(byteArrayOf(9))

        assertContentEquals(byteArrayOf(9), calls.single()[2] as ByteArray)
        assertSame(event, calls.single()[1])
    }

    @Test
    fun `a message that the core never gets still counts as taken`() {
        queue.delivery(args(later = { ran += "later" })).drop()

        assertTrue(calls.isEmpty())
        assertEquals(listOf("after"), ran)
        main.forEach { it() }
        assertEquals(listOf("after", "later"), ran)

        queue.delivery(args(after = null)).drop()
        assertEquals(2, ran.size)
    }

    @Test
    fun `a message that a plugin made up comes without the functions of another one`() {
        val delivery = queue.delivery(args())
        delivery.add(byteArrayOf(7))
        delivery.add(byteArrayOf(8))

        assertEquals(2, calls.size)
        val call = calls.first()
        assertSame(guest, call[0])
        assertSame(event, call[1])
        assertContentEquals(byteArrayOf(7), call[2] as ByteArray)
        assertNull(call[3])
        assertNull(call[4])
        // Kotlin's mask: the two functions and the argument after them take their defaults
        assertEquals(60, call[6])
        assertTrue(ran.isEmpty())
    }

    @Test
    fun `a function of Phoenix that fails tells its own error`() {
        val failing = queue.delivery(args(after = { error("counted twice") }))

        assertFailsWith<IllegalStateException> { failing.drop() }
    }

    @Test
    fun `a queue with other functions is left alone`() {
        assertNull(EventQueue.of(Methods.named("strange"), {}, {}))
        assertNull(EventQueue.of(Methods.named("mixed"), {}, {}))
        assertNull(EventQueue.of(String::class.java.getMethod("length"), {}, {}))
    }
}
