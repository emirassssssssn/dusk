package app.duskcord.xposed.phoenix.screens

import org.junit.Test
import kotlin.random.Random
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class BoxTextsTest {
    private val texts = BoxTexts()
    private var count = 0L

    private fun type(vararg typed: String) = typed.forEach { texts.typed(BOX, it, ++count) }

    @Test
    fun `knows an old text again that the user typed twice`() {
        // A letter and its deletion, while the core is busy
        type("hi", "hit", "hi", "hi!")
        for (text in listOf("hi", "hit", "hi", "hi!")) {
            assertFalse(texts.tell(BOX, text))
            assertEquals("hi!", texts[BOX])
        }
        assertNull(texts.doubt(BOX))
        assertTrue(texts.tell(BOX, "hit"))
    }

    @Test
    fun `a text of the core counts once nothing follows it`() {
        // The core took all three at once, and told the last one
        type("h", "", "h")
        assertFalse(texts.tell(BOX, "h"))
        // Then it emptied the box, as after a message was sent
        assertFalse(texts.tell(BOX, ""))
        assertEquals("h", texts[BOX])
        val doubt = assertNotNull(texts.doubt(BOX))
        assertTrue(texts.settle(BOX, doubt))
        assertEquals("", texts[BOX])
        assertFalse(texts.settle(BOX, doubt))
    }

    @Test
    fun `nothing is left to come once some time went by`() {
        type("h", "", "h")
        texts.tell(BOX, "h")
        assertFalse(texts.settle(BOX, assertNotNull(texts.doubt(BOX))))
        assertTrue(texts.tell(BOX, ""))
        assertEquals("", texts[BOX])
    }

    @Test
    fun `an old doubt doesn't count after the user typed or the core told more`() {
        type("h", "", "h")
        texts.tell(BOX, "h")
        texts.tell(BOX, "")
        val first = assertNotNull(texts.doubt(BOX))
        type("ha")
        assertFalse(texts.settle(BOX, first))
        assertEquals("ha", texts[BOX])

        type("", "ha")
        texts.tell(BOX, "ha")
        val second = assertNotNull(texts.doubt(BOX))
        texts.tell(BOX, "")
        assertFalse(texts.settle(BOX, second))
        texts.remove(BOX)
        assertFalse(texts.settle(BOX, second))
        assertNull(texts[BOX])
    }

    @Test
    fun `a forced text that is older than what the user typed leaves the box to Phoenix's field`() {
        type("hello")
        val sent = count
        type("hello w")
        // The core emptied the box for the message that it sent, and didn't know of the last letters
        assertFalse(texts.force(BOX, "", sent))
        assertEquals("hello w", texts[BOX])
        // The field keeps those letters and tells them
        type("w")
        assertEquals("w", texts[BOX])

        assertTrue(texts.force(BOX, "", count))
        assertTrue(texts.force(BOX, "a reply", null))
        assertEquals("a reply", texts[BOX])

        // It is the newest text of the core all the same, so one from before it doesn't count anymore
        type("b", "")
        texts.tell(BOX, "b")
        val doubt = assertNotNull(texts.doubt(BOX))
        texts.force(BOX, "", count - 1)
        assertFalse(texts.settle(BOX, doubt))
        assertEquals("", texts[BOX])
    }

    @Test
    fun `waits for nothing that the core won't tell`() {
        // A keyboard can set the text that is there already
        type("h", "h")
        texts.tell(BOX, "h")
        assertNull(texts.doubt(BOX))
        // The same after a script wrote: the core tells it back first, and then Phoenix's field tells it as typed
        texts.typed(BOX, "hey", null)
        texts.tell(BOX, "hey")
        type("hey")
        assertTrue(texts.tell(BOX, ""))

        // The core knew all that the user typed when it chose its text
        type("h", "", "h")
        texts.force(BOX, "", count)
        assertTrue(texts.tell(BOX, "h"))
        assertNull(texts.doubt(BOX))
    }

    @Test
    fun `a text that the user never typed counts at once`() {
        type("hello", "hello!")
        // Such as the message that the user wants to edit
        assertTrue(texts.tell(BOX, "an older message"))
        assertEquals("an older message", texts[BOX])

        // What the user typed doesn't come anymore
        assertFalse(texts.settle(BOX, assertNotNull(texts.doubt(BOX))))
        assertEquals("an older message", texts[BOX])
        assertTrue(texts.tell(BOX, "hello"))
        assertNull(texts.doubt(BOX))

        // It ends a doubt about another one
        type("b", "", "b")
        texts.tell(BOX, "b")
        val doubt = assertNotNull(texts.doubt(BOX))
        assertTrue(texts.tell(BOX, "another message"))
        assertFalse(texts.settle(BOX, doubt))
        assertEquals("another message", texts[BOX])

        // Nobody types so much that the core could still tell the first text of it
        type(*Array(70) { "$it" })
        assertFalse(texts.tell(BOX, "6"))
        assertTrue(texts.tell(BOX, "5"))
    }

    @Test
    fun `holds what Phoenix's field shows, whatever comes in which order`() {
        for (seed in 0 until 4000) Phone(Random(seed), onlyTyping = seed % 4 == 0).run("seed $seed")
    }

    /** Phoenix's text field and its core, which works on another thread, with a [BoxTexts] that sees what Duskcord's hooks see. */
    private class Phone(private val random: Random, private val onlyTyping: Boolean) {
        private val texts = BoxTexts()

        /** What the main thread has still to do, such as a batch of the core. */
        private val main = ArrayDeque<() -> Unit>()

        /** What the core didn't take yet: a text and the count of the field, or null for a press on the button that sends. */
        private val events = ArrayDeque<Pair<String, Long?>?>()

        private var field = ""
        private var count = 0L
        private val before = HashMap<Long, String>(mapOf(0L to ""))

        /** How much of what the user typed the core didn't take. Phoenix's field leaves the prop `value` out meanwhile. */
        private var waiting = 0

        private var core = ""
        private var coreCount = 0L
        private var toldByCore = ""

        private val log = ArrayList<String>()

        fun run(seed: String) {
            repeat(3) {
                repeat(random.nextInt(12, 40)) { step() }
                while (events.isNotEmpty() || main.isNotEmpty()) if (random.nextBoolean()) turn() else main.removeFirstOrNull()?.invoke()
                // Nothing happens for a while
                texts.doubt(BOX)?.let { note("waited, ${texts.settle(BOX, it)}") }
                assertEquals(field, texts[BOX] ?: "", "$seed: ${log.joinToString(" | ")}")
            }
        }

        private fun step() {
            when (random.nextInt(if (onlyTyping) 9 else 12)) {
                in 0..3 -> typed(if (field.isNotEmpty() && random.nextInt(3) == 0) field.dropLast(1) else field + "ab"[random.nextInt(2)])
                4, 5 -> turn()
                in 6..8 -> main.removeFirstOrNull()?.invoke()
                9 -> events += null
                10 -> script("ab".repeat(random.nextInt(3)))
                11 -> if (events.isEmpty()) tell(listOf("", "a", "ab", "a draft")[random.nextInt(4)])
            }
        }

        private fun typed(text: String) {
            field = text
            waiting++
            count++
            before[count] = text
            events += text to count
            note("typed \"$text\" as $count")
            texts.typed(BOX, text, count)
        }

        /** A script of Duskcord writes [text], see `PhoenixScreens.setText`. */
        private fun script(text: String) {
            note("script \"$text\"")
            events += text to null
            texts.typed(BOX, text, null)
            main += { force(text, null) }
        }

        /** The core takes one or more events, and answers all of them with one batch. */
        private fun turn() {
            if (events.isEmpty()) return
            val taken = List(random.nextInt(1, events.size + 1)) { events.removeFirst() }
            var sends = false
            for (event in taken) {
                sends = event == null
                core = event?.first.orEmpty()
                event?.second?.let { coreCount = it }
            }
            note("turn of ${taken.size}")
            if (sends) {
                val known = coreCount
                note("forced \"\" from $known, ${texts.force(BOX, "", known)}")
                main += { force("", known) }
                toldByCore = ""
            } else {
                tell(core)
            }
            val typed = taken.count { it?.second != null }
            main += { waiting -= typed }
        }

        private fun tell(text: String) {
            core = text
            if (toldByCore == text) return
            toldByCore = text
            val isNew = texts.tell(BOX, text)
            note("told \"$text\", $isNew")
            if (onlyTyping) assertFalse(isNew, log.joinToString(" | "))
            main += { if (waiting <= 0) field = text.also { before[count] = it } }
        }

        private fun force(text: String, known: Long?) {
            val next = if (known == null || known >= count) {
                text
            } else {
                // Phoenix puts both together. What the user typed at the end stays.
                val base = before[known] ?: return
                if (field.startsWith(base)) text + field.drop(base.length) else field
            }
            if (next != field) typed(next)
        }

        private fun note(line: String) {
            log += line
        }
    }

    private companion object {
        const val BOX = 5
    }
}
