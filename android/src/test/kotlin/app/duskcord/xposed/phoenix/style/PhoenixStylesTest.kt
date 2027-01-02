package app.duskcord.xposed.phoenix.style

import app.duskcord.xposed.phoenix.discord.MessageFact
import app.duskcord.xposed.phoenix.discord.MessageFacts
import app.duskcord.xposed.phoenix.ui.Prop
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.WireValue
import java.io.File
import java.nio.file.Files
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PhoenixStylesTest {
    private val table = PropTable(listOf("text", "accessibilityId", "hidden", "opacity"))
    private val dir: File = Files.createTempDirectory("phoenix-styles").toFile()
    private val notes = ArrayList<String>()
    private val warnings = ArrayList<String>()
    private var now = 1_000L
    private val ends = HashMap<Int, Boolean?>()

    private fun styles() = PhoenixStyles(notes::add, warnings::add) { now }

    private fun guard(pid: Int) = StyleGuard(dir, pid) { ends[it] }.also { it.start() }

    private fun named(id: Int, name: String) = UiOp.Create(id, "view", listOf(Prop(table.key("accessibilityId"), WireValue.Str(name))))

    private fun batch(vararg ops: UiOp) = UiOps.encode(ops.toList())

    private fun rules(name: String, prop: String = "hidden", value: Any = true) = StyleRules.read(
        mapOf(
            "rules" to listOf(
                mapOf(
                    "compounds" to listOf(mapOf("names" to listOf(mapOf("operator" to "=", "value" to name)))),
                    "box" to mapOf(prop to value),
                ),
            ),
        ),
    )

    private fun PhoenixStyles.restyle(vararg ops: UiOp) = batch(*ops).let { restyle(it, it.size) }

    /** A rule for the messages of bots, which has to know who wrote a message. */
    private val asksForBots = StyleRules.read(
        mapOf(
            "rules" to listOf(
                mapOf(
                    "compounds" to listOf(
                        mapOf(
                            "names" to listOf(mapOf("operator" to "^=", "value" to "message.content:")),
                            "message" to mapOf("flags" to listOf("bot")),
                        ),
                    ),
                    "box" to mapOf("opacity" to 0.5),
                ),
            ),
        ),
    )

    @AfterTest
    fun clean() {
        dir.deleteRecursively()
    }

    @Test
    fun `rules change the views of the batches that come`() {
        val styles = styles()
        styles.start(table)
        styles.show(rules("composer.gift"))

        assertNotNull(styles.restyle(named(1, "composer.gift")))
        assertNull(styles.restyle(named(2, "composer")))
        assertEquals(1, styles.styledViews)
    }

    @Test
    fun `batches from before the prop table are kept and read once it is there`() {
        val styles = styles()
        styles.show(rules("composer.gift"))
        assertFalse(styles.ready)

        assertNull(styles.restyle(named(1, "composer.gift")))
        styles.start(table)
        assertTrue(styles.ready)

        // The view of the early batch gets its style with the next batch
        val added = assertNotNull(styles.restyle(named(2, "composer")))
        val op = UiOps.decode(byteArrayOf(1) + added).single().op as UiOp.Update
        assertEquals(1, op.id)
    }

    @Test
    fun `new rules reach the views on screen without a batch of the core`() {
        val styles = styles()
        styles.start(table)
        styles.restyle(named(1, "composer.gift"))
        assertNull(styles.refresh())

        styles.show(rules("composer.gift"))
        val batch = assertNotNull(styles.refresh())
        assertEquals(1, (UiOps.decode(batch).single().op as UiOp.Update).id)

        styles.show(StyleSet.NONE)
        assertNotNull(styles.refresh())
        assertEquals(0, styles.styledViews)
    }

    @Test
    fun `too many batches before the prop table leave the styles off`() {
        val styles = styles()
        val large = batch(UiOp.Create(1, "view", listOf(Prop(table.key("text"), WireValue.Str("x".repeat(1024 * 1024))))))
        repeat(7) { assertNull(styles.restyle(large, large.size)) }

        styles.start(table)
        styles.show(rules("composer.gift"))

        assertNull(styles.restyle(named(2, "composer.gift")))
        assertTrue(styles.stopped)
        assertEquals(1, warnings.size)
        assertNull(styles.restyle(named(3, "composer.gift")))
        assertEquals(1, warnings.size)
    }

    @Test
    fun `a batch that Duskcord can't read turns the styles off, and nothing of the batch goes to the log`() {
        val styles = styles()
        styles.start(table, guard(1))
        styles.show(rules("composer.gift"))
        styles.restyle(named(1, "composer.gift"))

        val broken = batch(named(2, "composer.gift")) + byteArrayOf(99)
        assertNull(styles.restyle(broken, broken.size))

        assertTrue(styles.stopped)
        assertFalse(warnings.single().contains("composer"))
        assertNull(styles.restyle(named(3, "composer.gift")))
        assertNull(styles.refresh())
        // What comes after isn't the styles' doing
        assertFalse(File(dir, StyleGuard.TRIAL_FILE).exists())
    }

    @Test
    fun `rules that are new are on trial from the first view they change`() {
        val styles = styles()
        styles.start(table, guard(7))
        val set = rules("composer.gift")
        styles.show(set)

        styles.restyle(named(1, "composer"))
        assertFalse(File(dir, StyleGuard.TRIAL_FILE).exists())

        styles.restyle(named(2, "composer.gift"))
        assertEquals("7 ${set.signature}", File(dir, StyleGuard.TRIAL_FILE).readText())
    }

    @Test
    fun `rules are trusted after they showed for a while`() {
        val styles = styles()
        val guard = guard(7)
        styles.start(table, guard)
        val set = rules("composer.gift")
        styles.show(set)
        styles.restyle(named(1, "composer.gift"))

        // Many batches in a short time are not a while
        repeat(PhoenixStyles.TRIAL_BATCHES + 5) { styles.restyle(named(10 + it, "composer")) }
        assertFalse(guard.isProven(set.signature))

        now += PhoenixStyles.TRIAL_MS
        styles.restyle(named(100, "composer"))
        assertTrue(guard.isProven(set.signature))
        assertFalse(File(dir, StyleGuard.TRIAL_FILE).exists())

        // Trusted rules go on no trial again
        styles.restyle(named(101, "composer.gift"))
        assertFalse(File(dir, StyleGuard.TRIAL_FILE).exists())
    }

    @Test
    fun `rules that closed Phoenix stay off, and other rules show`() {
        val bad = rules("composer.gift")
        styles().apply {
            start(table, guard(1))
            show(bad)
            restyle(named(1, "composer.gift"))
        }
        ends[1] = true

        val styles = styles()
        val guard = StyleGuard(dir, 2) { ends[it] }
        assertTrue(guard.start())
        styles.start(table, guard)
        styles.show(bad)

        assertNull(styles.restyle(named(1, "composer.gift")))
        assertEquals(1, warnings.size)
        // The same rules again tell nothing new
        styles.show(rules("composer.gift"))
        assertEquals(1, warnings.size)

        styles.show(rules("composer.gift", "opacity", 0.5))
        assertNotNull(styles.refresh())
    }

    @Test
    fun `no rules end a trial`() {
        val styles = styles()
        styles.start(table, guard(7))
        styles.show(rules("composer.gift"))
        styles.restyle(named(1, "composer.gift"))
        assertTrue(File(dir, StyleGuard.TRIAL_FILE).exists())

        styles.show(StyleSet.NONE)
        styles.refresh()

        assertFalse(File(dir, StyleGuard.TRIAL_FILE).exists())
    }

    @Test
    fun `a new core starts from nothing`() {
        val styles = styles()
        styles.start(table)
        styles.show(rules("composer.gift"))
        styles.restyle(named(1, "composer.gift"))

        styles.coreChanged()

        assertEquals(0, styles.styledViews)
        assertNotNull(styles.restyle(named(1, "composer.gift")))
    }

    private fun state(on: Boolean, rules: Int, views: Int, waiting: Boolean = false, off: Boolean = false) =
        mapOf<String, Any?>("on" to on, "rules" to rules, "views" to views, "waiting" to waiting, "off" to off)

    @Test
    fun `the page reads what the styles do`() {
        val styles = styles()
        assertEquals(state(on = false, rules = 0, views = 0), styles.state())

        styles.show(rules("composer.gift"))
        styles.start(table, guard(7))
        assertEquals(state(on = true, rules = 1, views = 0), styles.state())

        styles.restyle(named(1, "composer.gift"), named(2, "composer.gift"), named(3, "composer"))
        assertEquals(state(on = true, rules = 1, views = 2), styles.state())

        styles.show(StyleSet.NONE)
        styles.refresh()
        assertEquals(state(on = true, rules = 0, views = 0), styles.state())

        styles.stop()
        assertEquals(state(on = false, rules = 0, views = 0), styles.state())
    }

    @Test
    fun `the page reads that rules stay off after a crash`() {
        styles().apply {
            start(table, guard(1))
            show(rules("composer.gift"))
            restyle(named(1, "composer.gift"))
        }
        ends[1] = true

        val styles = styles()
        styles.start(table, StyleGuard(dir, 2) { ends[it] }.also { it.start() })
        styles.show(rules("composer.gift"))
        styles.restyle(named(1, "composer.gift"))
        assertEquals(state(on = true, rules = 0, views = 0, off = true), styles.state())

        // Other rules show again
        styles.show(rules("composer.gift", "opacity", 0.5))
        styles.refresh()
        assertEquals(state(on = true, rules = 1, views = 1), styles.state())
    }

    @Test
    fun `the page reads that a message rule waits to hear who wrote a message`() {
        val facts = MessageFacts()
        val styles = styles()
        styles.start(table, facts = facts)
        styles.show(asksForBots)

        styles.restyle(named(1, "message.content:100"))
        assertEquals(state(on = true, rules = 1, views = 0, waiting = true), styles.state())

        facts.put(100, MessageFact(8, 56, bot = true, everyone = false, mentions = longArrayOf()))
        styles.refresh()
        assertEquals(state(on = true, rules = 1, views = 1), styles.state())
        assertTrue(notes.none { "wait" in it }, "It didn't take long")
    }

    @Test
    fun `the log hears once that messages wait long, with what Duskcord knows`() {
        val facts = MessageFacts()
        val styles = styles()
        styles.start(table, facts = facts)
        styles.show(asksForBots)
        fun waiting() = notes.filter { "wait for a message rule" in it }

        styles.restyle(named(1, "message.content:100"), named(2, "message.content:101"))
        now += PhoenixStyles.WAITING_MS - 1
        styles.restyle(named(3, "composer"))
        assertEquals(emptyList(), waiting())

        now += 1
        styles.restyle(named(4, "composer"))
        assertTrue(waiting().single().startsWith("2 views wait"), waiting().toString())
        assertTrue("knows 0 messages, and not who is signed in" in waiting().single())

        now += PhoenixStyles.WAITING_MS * 10
        facts.signedIn(7)
        styles.restyle(named(5, "message.content:102"))
        assertEquals(1, waiting().size, "Once is enough")
    }

    @Test
    fun `messages that wait one after the other are not one long wait`() {
        val facts = MessageFacts()
        val styles = styles()
        styles.start(table, facts = facts)
        styles.show(asksForBots)

        for (message in 100L..110L) {
            styles.restyle(named(message.toInt(), "message.content:$message"))
            now += PhoenixStyles.WAITING_MS - 1
            facts.put(message, MessageFact(8, 56, bot = false, everyone = false, mentions = longArrayOf()))
            styles.refresh()
        }

        assertTrue(notes.none { "wait" in it }, notes.toString())
    }

    @Test
    fun `the page reads the names of the views that came`() {
        val styles = styles()
        styles.restyle(named(1, "main-screen"))
        assertEquals(emptyList(), styles.names())

        styles.start(table)
        styles.restyle(named(2, "message.content:1234567890123456789"), UiOp.Create(3, "text", listOf(Prop(table.key("text"), WireValue.Str("hello")))))

        assertEquals(
            listOf(
                mapOf<String, Any?>("name" to "main-screen", "kind" to "view"),
                mapOf<String, Any?>("name" to "message.content:#", "kind" to "view"),
            ),
            styles.names(),
        )
    }

    @Test
    fun `the notes hold counts and nothing of a sheet or a view`() {
        val styles = styles()
        styles.start(table, guard(7))
        styles.show(rules("composer.gift"))
        styles.restyle(named(1, "composer.gift"))

        assertTrue(notes.isNotEmpty())
        for (note in notes + warnings) {
            assertFalse(note.contains("composer"), note)
            assertFalse(note.contains("hidden"), note)
        }
    }
}
