package app.duskcord.xposed.phoenix.screens

import app.duskcord.xposed.phoenix.js.FakePhoenix
import app.duskcord.xposed.phoenix.ui.NodeIds
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.WireException
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class CoreTreeTest {
    private val layers = "transition" to WireValue.Str("layers")

    /** The pages of the app that the tree finds, as the navigator and its pages that are there. */
    private fun ScreensRig.app() = screens.appPages()?.let { it.navigator to it.pages.filterNot(it.gone::contains) }

    @Test
    fun `finds the navigator of the whole app with its pages`() {
        val rig = ScreensRig()
        assertEquals(null, rig.app(), "nothing is on screen yet")
        rig.core {
            create(1)
            root(1)
            create(2)
            create(3, "navigator", layers)
            create(4)
            create(5, "navigator")
            create(6)
            create(7, "navigator")
            create(8)
            // A window over the app has a navigator of its own, nearer to the top
            create(9, "sheet")
            create(10, "navigator")
            create(11)
            children(10, 11)
            children(9, 10)
            children(7, 8)
            children(6, 7)
            children(5, 6)
            children(4, 5)
            children(3, 4)
            children(2, 3)
            children(1, 9, 2)
        }
        assertEquals(5 to listOf(6), rig.app())

        // Phoenix opens its settings, and later takes them away before it says so of the list
        rig.core {
            create(12)
            children(5, 6, 12)
        }
        assertEquals(5 to listOf(6, 12), rig.app())
        assertEquals(0, rig.screens.appPages()?.index)
        rig.core { update(5, "index" to WireValue.I32(1)) }
        assertEquals(1, rig.screens.appPages()?.index)
        rig.core { delete(12) }
        assertEquals(5 to listOf(6), rig.app())
        assertEquals(listOf(6, 12), rig.screens.appPages()?.pages?.toList(), "The core still counts the other one")

        // Without a page of its own, the navigator inside it is none of the app either, as it hangs nowhere
        rig.core { children(5) }
        assertEquals(null, rig.app())
    }

    @Test
    fun `knows the page that Phoenix went back to by itself`() {
        val rig = ScreensRig()
        rig.core {
            create(1)
            root(1)
            create(5, "navigator", "index" to WireValue.I32(1))
            create(6)
            create(7)
            children(5, 6, 7)
            children(1, 5)
        }
        fun back(index: Int) = assertFalse(rig.event(5, "navigate", rig.field("index", WireValue.I32(index))), "The core hears of it too")

        // The back button closes the page on top. No batch tells of it, and no script listens.
        back(0)
        assertEquals(0, rig.screens.appPages()?.index)

        rig.core { update(5, "index" to WireValue.I32(1)) }
        assertEquals(1, rig.screens.appPages()?.index)

        // With pages of Duskcord on the navigator, the number counts these too
        rig.reserved += 5
        back(0)
        assertEquals(1, rig.screens.appPages()?.index)

        // Another view and a payload without a page mean nothing
        rig.reserved.clear()
        assertFalse(rig.event(6, "navigate", rig.field("index", WireValue.I32(0))))
        assertFalse(rig.event(5, "navigate"))
        assertEquals(1, rig.screens.appPages()?.index)
    }

    private val table = FakePhoenix.phoenixTable()
    private val core = FakeCore(table)
    private val tree = CoreTree(table)
    private val changes = TreeChanges()

    private fun scan(build: FakeCore.Batch.() -> Unit): ByteArray {
        val bytes = core.batch(build)
        changes.clear()
        tree.scan(bytes, bytes.size, changes)
        return bytes
    }

    private fun key(name: String) = table.key(name)

    @Test
    fun `keeps the kind, the name and the place of every view`() {
        scan {
            create(1, "scroll")
            named(2, "composer.gift")
            create(3, "text", "text" to WireValue.Str("a text that the tree never keeps"))
            children(1, 2, 3)
            root(1)
        }

        assertEquals(3, tree.size)
        assertEquals(1, tree.root)
        assertEquals("scroll", tree[1]?.kind)
        assertEquals("composer.gift", tree[2]?.name)
        assertEquals(1, tree[2]?.parent)
        assertNull(tree[3]?.name)
        assertEquals(1, tree[3]?.parent)
        assertEquals(CoreTree.NONE, tree[1]?.parent)
        assertContentEquals(intArrayOf(2, 3), tree[1]?.children)
        assertTrue(changes.structure)
        assertTrue(tree.hasNames)
    }

    @Test
    fun `a view that a list names before it comes hangs in that list`() {
        scan {
            create(1)
            children(1, 2, 3)
            create(2)
        }
        scan { create(3) }

        assertEquals(1, tree[2]?.parent)
        assertEquals(1, tree[3]?.parent)
    }

    @Test
    fun `an edit changes the list that the view has`() {
        scan {
            create(1)
            for (id in 2..5) create(id)
            children(1, 2, 3, 4, 5)
        }
        scan {
            create(6)
            edit(1, 2, 6, 5)
        }

        assertContentEquals(intArrayOf(2, 6, 5), tree[1]?.children)
        assertEquals(1, tree[6]?.parent)
        // A view that left the list hangs nowhere, until a list names it again
        assertEquals(CoreTree.NONE, tree[3]?.parent)
        assertEquals(CoreTree.NONE, tree[4]?.parent)
        assertEquals(1, tree[2]?.parent)
    }

    @Test
    fun `a view that moves to another view hangs there, whichever list comes first`() {
        scan {
            for (id in 1..4) create(id)
            children(1, 3, 4)
            children(2)
        }
        scan {
            edit(2, 4)
            edit(1, 3)
        }
        assertEquals(2, tree[4]?.parent)

        scan {
            edit(2)
            edit(1, 3, 4)
        }
        assertEquals(1, tree[4]?.parent)
    }

    @Test
    fun `a deleted view stays in the list of its parent until the core sends the list again`() {
        scan {
            for (id in 1..3) create(id)
            children(1, 2, 3)
        }
        scan { delete(3) }

        // As Phoenix's Java side: only an op that names the parent changes its list
        assertNull(tree[3])
        assertContentEquals(intArrayOf(2, 3), tree[1]?.children)
        assertTrue(tree.holds(1, 3))
        assertNull(tree.rowAt(1, 1))
        assertEquals(2, tree.size)

        scan { edit(1, 2) }
        assertContentEquals(intArrayOf(2), tree[1]?.children)
        assertFalse(tree.holds(1, 3))
    }

    @Test
    fun `when the core starts anew, every view from before is forgotten`() {
        scan {
            named(1, "old")
            create(2)
            children(1, 2)
            root(1)
        }
        tree.wantNames = true
        scan {
            named(9, "dropped with the others")
            root(0)
            named(7, "new")
            root(7)
        }

        assertTrue(changes.reset)
        assertEquals(1, tree.size)
        assertNull(tree[1])
        assertNull(tree[9])
        assertEquals(7, tree.root)
        // Only what came after the start tells of itself
        assertEquals(listOf("new"), changes.named.map { it.after })
    }

    @Test
    fun `tells every name that comes and goes while that is asked for`() {
        tree.wantNames = true
        scan {
            named(1, "a")
            create(2)
        }
        assertEquals(listOf(Triple(1, null, "a")), changes.named.map { Triple(it.id, it.before, it.after) })

        scan {
            rename(1, "b")
            rename(2, "c")
        }
        assertEquals(listOf(Triple(1, "a", "b"), Triple(2, null, "c")), changes.named.map { Triple(it.id, it.before, it.after) })

        scan {
            rename(1, null)
            delete(2)
        }
        assertEquals(listOf(Triple(1, "b", null), Triple(2, "c", null)), changes.named.map { Triple(it.id, it.before, it.after) })
        assertNull(tree[1]?.name)

        // The same name again is no change
        scan { rename(1, null) }
        assertTrue(changes.named.isEmpty())
    }

    @Test
    fun `tells only of followed views while no names are asked for`() {
        tree.tracked = { it == 2 || it == 4 }
        scan {
            named(1, "a")
            named(2, "b")
            create(3)
            create(4)
            children(2, 3)
            children(1, 2, 4)
        }
        // Of the two views with a name, only the followed one is told. The view 4 is followed too, and has no name.
        assertEquals(listOf(2), changes.named.map { it.id })
        assertEquals(listOf(2), changes.childOps.map { it.parent })

        scan {
            rename(1, "c")
            rename(2, "d")
            update(1, "hidden" to WireValue.Bool(true))
            update(2, "hidden" to WireValue.Bool(true))
            update(4, "opacity" to WireValue.F64(0.5))
            delete(3)
            delete(4)
        }
        assertEquals(listOf(2), changes.named.map { it.id })
        assertEquals(listOf(2, 4), changes.hidden.toList())
        assertEquals(listOf(4), changes.deleted)
        assertEquals(true, tree[1]?.hidden)
        assertEquals(true, tree[2]?.hidden)
    }

    @Test
    fun `a change of the children of a followed view tells where its op is and what the view has then`() {
        tree.tracked = { it == 1 }
        val first = scan {
            create(1)
            create(2)
            create(3)
            children(2)
            children(1, 2, 3)
            create(4)
        }
        val whole = changes.childOps.single()
        assertEquals(1, whole.parent)
        assertContentEquals(intArrayOf(2, 3), whole.list)
        val written = UiOps.decode(first).single { it.start == whole.start }
        assertEquals(whole.end, written.end)
        assertIs<UiOp.Children>(written.op)

        val second = scan {
            create(5)
            edit(1, 2, 5, 3)
            create(6)
        }
        val edit = changes.childOps.single()
        assertContentEquals(intArrayOf(2, 5, 3), edit.list)
        val edited = UiOps.decode(second).single { it.start == edit.start }
        assertEquals(edit.end, edited.end)
        assertIs<UiOp.ChildEdits>(edited.op)
    }

    @Test
    fun `keeps the text of the message box only`() {
        scan { named(5, "composer", "input", "value" to WireValue.Str("a draft")) }
        assertEquals("a draft", tree.textOf(5))
        assertEquals(listOf(5 to "a draft"), changes.texts)

        scan {
            update(5, "value" to WireValue.Str("hello"))
            // Any other field, such as the one for a password
            named(6, "login.password", "input", "value" to WireValue.Str("secret"))
            create(7, "input", "value" to WireValue.Str("secret too"))
        }
        assertEquals("hello", tree.textOf(5))
        assertNull(tree.textOf(6))
        assertNull(tree.textOf(7))
        assertEquals(listOf(5 to "hello"), changes.texts)

        // The core puts a text into the box, as after a message was sent
        scan { update(5, "forceValue" to WireValue.Obj(listOf(key("seq") to WireValue.I64(3), key("text") to WireValue.Str("")))) }
        assertEquals("", tree.textOf(5))

        // What the user types comes as an event
        tree.typed(5, "typed")
        tree.typed(6, "typed elsewhere")
        assertEquals("typed", tree.textOf(5))
        assertNull(tree.textOf(6))

        // A view that stops being the message box loses the text
        scan { rename(5, "something.else") }
        assertNull(tree.textOf(5))

        scan { rename(5, "composer") }
        assertNull(tree.textOf(5))
        tree.typed(5, "again")
        scan { delete(5) }
        assertNull(tree.textOf(5))
    }

    @Test
    fun `leaves out what the core tells back while the user typed more`() {
        val told = ArrayList<String>()
        fun core(text: String, prop: String = "value") {
            val value = WireValue.Str(text)
            scan { update(5, prop to if (prop == "value") value else WireValue.Obj(listOf(key("text") to value))) }
            told += changes.texts.map { it.second }
        }

        scan { named(5, "composer", "input") }
        for (text in listOf("h", "he", "hel")) tree.typed(5, text)
        core("h")
        core("he")
        assertEquals("hel", tree.textOf(5))
        core("hel")
        assertEquals("hel", tree.textOf(5))
        assertTrue(told.isEmpty())

        // The same text again is one that the core chose, such as the text of a message to edit
        core("he")
        assertEquals("he", tree.textOf(5))
        assertEquals(listOf("he"), told)

        // The core skips a text that is gone already, and the last one ends the wait for all
        for (text in listOf("a", "", "b")) tree.typed(5, text)
        core("b")
        core("a")
        assertEquals("a", tree.textOf(5))

        // A forced text counts although it is one that the user typed
        for (text in listOf("sent", "sent ")) tree.typed(5, text)
        core("sent", "forceValue")
        assertEquals("sent", tree.textOf(5))
        assertEquals(listOf("he", "a", "sent"), told)

        // The same text is no change
        core("sent")
        assertEquals(listOf("he", "a", "sent"), told)
    }

    @Test
    fun `tells of a text that can be an old one, and counts how often the text of the box changed`() {
        scan { named(5, "composer", "input") }
        for (text in listOf("h", "", "h")) tree.typed(5, text)
        scan { update(5, "value" to WireValue.Str("h")) }
        scan { update(5, "value" to WireValue.Str("")) }
        assertTrue(changes.texts.isEmpty())
        val (id, doubt) = changes.doubts.single()
        assertEquals(5, id)
        assertEquals("", tree.settle(5, doubt))
        assertNull(tree.settle(5, doubt))
        assertEquals("", tree.textOf(5))

        fun force(text: String, count: WireValue) =
            scan { update(5, "forceValue" to WireValue.Obj(listOf(key("text") to WireValue.Str(text), key("eventCount") to count))) }

        tree.typed(5, "hello", 7)
        tree.typed(5, "hello w", 8)
        for (count in listOf(WireValue.I64(7), WireValue.I32(7), WireValue.F64(7.0), WireValue.Null)) {
            force("", count)
            assertEquals("hello w", tree.textOf(5))
            assertTrue(changes.texts.isEmpty())
        }
        force("", WireValue.I64(8))
        assertEquals(listOf(5 to ""), changes.texts)
    }

    @Test
    fun `a list that only holds the rows on screen tells the row at a place`() {
        scan {
            create(1, "list", "first" to WireValue.I32(10))
            for (id in 20..22) create(id)
            children(1, 20, 21, 22)
            create(2, "scroll")
        }

        assertEquals(true, tree[1]?.windowed)
        assertEquals(false, tree[2]?.windowed)
        assertEquals(20, tree.rowAt(1, 10))
        assertEquals(22, tree.rowAt(1, 12))
        assertNull(tree.rowAt(1, 9))
        assertNull(tree.rowAt(1, 13))

        scan { update(1, "first" to WireValue.I32(11)) }
        assertEquals(20, tree.rowAt(1, 11))
    }

    @Test
    fun `leaves out the views that Duskcord made itself`() {
        val own = NodeIds.FIRST + 5
        scan {
            create(1)
            create(own)
            children(1, own)
        }
        scan { update(own, "accessibilityId" to WireValue.Str("named")) }

        assertEquals(1, tree.size)
        assertNull(tree[own])
        assertContentEquals(intArrayOf(own), tree[1]?.children)
    }

    @Test
    fun `reads past the ops that it doesn't follow`() {
        scan {
            create(1)
            others()
            frame()
            revive(4)
            named(2, "after them")
            children(1, 2)
        }

        assertEquals("after them", tree[2]?.name)
        assertEquals(1, tree[2]?.parent)
        assertEquals(1, changes.revived)
    }

    @Test
    fun `fails for a batch that it can't read`() {
        assertFailsWith<WireException> { scan { unknown() } }
        val bytes = core.batch { create(1) }
        assertFailsWith<WireException> { tree.scan(bytes, bytes.size - 1, TreeChanges()) }
        assertFailsWith<WireException> { tree.scan(byteArrayOf(2), 1, TreeChanges()) }
    }

    @Test
    fun `finds views by name, below a view and above it`() {
        scan {
            create(1, "modal")
            create(2)
            named(3, "alert-action:0")
            named(4, "alert-action:1")
            create(5)
            children(2, 3, 4)
            children(1, 2, 5)
        }

        assertEquals(listOf(3 to "alert-action:0", 4 to "alert-action:1"), tree.named { it.startsWith("alert-action:") })
        assertEquals(3, tree.findDown(1, 8) { it.startsWith("alert-action:") })
        assertNull(tree.findDown(1, 1) { it.startsWith("alert-action:") })
        assertNull(tree.findDown(5, 8) { true })
        assertEquals(1, tree.findUp(3, 40) { it.kind == "modal" })
        assertNull(tree.findUp(3, 1) { it.kind == "modal" })

        // A deleted view that a list still names isn't looked into
        scan { delete(2, 3, 4) }
        assertNull(tree.findDown(1, 8) { it.startsWith("alert-action:") })
        assertNotNull(tree[1])
    }
}
