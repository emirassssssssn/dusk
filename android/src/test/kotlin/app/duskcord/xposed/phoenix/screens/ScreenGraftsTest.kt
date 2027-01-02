package app.duskcord.xposed.phoenix.screens

import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.BAR
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.BOX
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.GIFT
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.MESSAGES
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.PLUS
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.ROOT
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.SEND
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Views of scripts among the views of Phoenix's own screens, against the rules of Phoenix's Java side. */
class ScreenGraftsTest {
    private val rig = ScreensRig()
    private val java get() = rig.java

    /** Whether the test expects Phoenix to refuse a batch. */
    private var refusals = 0

    @AfterTest
    fun `nothing shows wrong`() {
        assertEquals(emptyList(), java.problems)
        assertEquals(refusals, java.rejected.size, "Phoenix refused: ${java.rejected}")
    }

    @Test
    fun `puts the views of a script beside a view of the core`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "after", GIFT, anchorName = "composer.gift"))

        val mine = rig.own("mine")
        assertEquals(listOf(PLUS, BOX, GIFT, mine, SEND), java.children(BAR))
        assertEquals(1, rig.screens.graftViews)
        assertTrue(rig.gone.isEmpty())
        assertTrue(rig.infos.any { "for the first time" in it })

        rig.graft(8, rig.label("first"), rig.place(BAR, "before", PLUS))
        assertEquals(listOf(rig.own("first"), PLUS, BOX, GIFT, mine, SEND), java.children(BAR))
    }

    @Test
    fun `puts views at the start and at the end of a view of the core`() {
        rig.chat()
        rig.graft(7, rig.label("last"), rig.place(BAR, "end"))
        rig.graft(8, rig.label("first"), rig.place(BAR, "start"))
        // No side means the end
        rig.graft(9, rig.label("very last"), rig.place(BAR))

        assertEquals(listOf(rig.own("first"), PLUS, BOX, GIFT, SEND, rig.own("last"), rig.own("very last")), java.children(BAR))
    }

    @Test
    fun `a script scrolls a row of its own and moves the focus to its own field`() {
        rig.chat()
        val views = """["c",1,"view",{}],["c",2,"hscroll",{}],["c",3,"input",{}],["k",1,[2,3]],["r",[1]]"""
        rig.graft(7, views, rig.place(BAR, "end"))
        val row = java.own.single { it.kind == "hscroll" }.id
        val field = java.own.single { it.kind == "input" }.id

        rig.graft(7, """["s",2,{"index":0,"offset":-8}],["f",3]""")
        val target = WireValue.Obj(listOf(rig.key("index") to WireValue.I32(0), rig.key("offset") to WireValue.F64(-8.0)))
        assertEquals(listOf<Pair<Int, WireValue>>(row to target), java.scrolls.toList())
        assertEquals(field, java.focused)

        // A view that JS never made is none of Phoenix's
        rig.graft(7, """["s",9,{"index":0}],["f",9]""")
        assertEquals(1, java.scrolls.size)
        assertEquals(field, java.focused)
        rig.graft(7, """["f",null]""")
        assertNull(java.focused)
    }

    @Test
    fun `grafts at the same place stand in the order they came`() {
        rig.chat()
        rig.graft(7, rig.label("one"), rig.place(BAR, "after", BOX))
        rig.graft(8, rig.label("two"), rig.place(BAR, "after", BOX))

        assertEquals(listOf(PLUS, BOX, rig.own("one"), rig.own("two"), GIFT, SEND), java.children(BAR))
    }

    @Test
    fun `without Duskcord's rewrite, an edit of the core would take the wrong view away`() {
        // What Phoenix's Java side does with an edit that was made for another list. This is why every change of
        // the children of a view with a graft goes to Phoenix as a whole list.
        val plain = FakeJava(rig.table)
        plain.apply(rig.core.batch {
            for (id in listOf(BAR, PLUS, BOX, GIFT, SEND, 99)) create(id)
            children(BAR, PLUS, BOX, GIFT, 99, SEND)
        })
        plain.apply(rig.core.batch { rawEdit(BAR, 3, 1) })

        // The core meant the send button, which was the fourth of the views it knows
        assertEquals(listOf(PLUS, BOX, GIFT, SEND), plain.children(BAR))
        assertEquals(emptyList(), plain.rejected)
    }

    @Test
    fun `keeps the views of a script in place when the core edits the children`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "after", BOX))
        val mine = rig.own("mine")

        // The core takes a button away
        rig.core {
            edit(BAR, PLUS, BOX, SEND)
            delete(GIFT)
        }
        assertEquals(listOf(PLUS, BOX, mine, SEND), java.children(BAR))

        // And puts two in
        rig.core {
            named(30, "composer.emoji")
            named(31, "composer.voice")
            edit(BAR, PLUS, BOX, 30, 31, SEND)
        }
        assertEquals(listOf(PLUS, BOX, mine, 30, 31, SEND), java.children(BAR))

        // And sends the whole list
        rig.core { children(BAR, SEND, BOX, PLUS) }
        assertEquals(listOf(SEND, BOX, mine, PLUS), java.children(BAR))
        assertTrue(rig.gone.isEmpty())
        assertTrue(java.has(mine))
    }

    @Test
    fun `a batch that changes nothing of a graft goes to Phoenix as it came`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "end"))

        val bytes = rig.core.batch {
            create(40)
            create(41)
            children(40, 41)
            edit(ROOT, MESSAGES, BAR, 40)
            update(BOX, "hidden" to WireValue.Bool(false))
        }
        assertNull(rig.screens.read(bytes, bytes.size))
    }

    @Test
    fun `only the op of the view with a graft changes in a batch`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "end"))
        val mine = rig.own("mine")

        val bytes = rig.core.batch {
            create(40, "text", "text" to WireValue.Str("before"))
            edit(BAR, PLUS, BOX, SEND)
            others()
            create(41, "text", "text" to WireValue.Str("after"))
        }
        val rewrite = rig.screens.read(bytes, bytes.size)!!
        assertNull(rewrite.before)
        assertNull(rewrite.after)

        val before = UiOps.decode(bytes)
        val after = UiOps.decode(rewrite.batch!!)
        assertEquals(before.size, after.size)
        for ((old, new) in before.zip(after)) {
            if (old.op is UiOp.ChildEdits) {
                val children = new.op as UiOp.Children
                assertEquals(BAR, children.id)
                assertEquals(listOf(PLUS, BOX, SEND, mine), children.ids.toList())
            } else {
                // Byte for byte as the core wrote it
                assertEquals(bytes.copyOfRange(old.start, old.end).toList(), rewrite.batch!!.copyOfRange(new.start, new.end).toList())
            }
        }
    }

    @Test
    fun `the views leave when the view that the graft is tied to goes`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "after", GIFT))
        val mine = rig.own("mine")

        rig.core {
            edit(BAR, PLUS, BOX, SEND)
            delete(GIFT)
        }

        assertEquals(listOf(PLUS, BOX, SEND), java.children(BAR))
        assertFalse(java.has(mine))
        assertEquals(listOf(7), rig.gone)
        assertEquals(0, rig.screens.graftViews)
    }

    @Test
    fun `the views leave when the view beside them is deleted before its parent gets a new list`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "after", GIFT))
        val mine = rig.own("mine")

        // Phoenix keeps the deleted view in the list of the bar until the core sends that list
        rig.core { delete(GIFT) }
        assertFalse(java.has(mine))
        assertEquals(listOf(PLUS, BOX, SEND), java.children(BAR))

        rig.core { edit(BAR, PLUS, BOX, SEND) }
        assertEquals(listOf(PLUS, BOX, SEND), java.children(BAR))
    }

    @Test
    fun `a graft at the end can be tied to a view too`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "end", GIFT, anchorName = "composer.gift"))
        val mine = rig.own("mine")
        assertEquals(listOf(PLUS, BOX, GIFT, SEND, mine), java.children(BAR))

        rig.core { rename(GIFT, "composer.nitro") }
        assertFalse(java.has(mine))
        assertEquals(listOf(PLUS, BOX, GIFT, SEND), java.children(BAR))
        assertEquals(listOf(7), rig.gone)
    }

    @Test
    fun `the views leave a little later when the core takes their parent away`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "end"))
        val mine = rig.own("mine")

        rig.core {
            edit(ROOT, MESSAGES)
            delete(BAR, PLUS, BOX, GIFT, SEND)
        }
        // Phoenix may still show the bar while it fades out, with the view of the script in it
        assertEquals(listOf(7), rig.gone)
        assertTrue(java.has(mine))

        rig.advance(PhoenixScreens.EXIT_MS)
        assertFalse(java.has(mine))
        assertEquals(0, rig.screens.graftViews)
    }

    @Test
    fun `every view on top of a graft leaves the screen, also when Phoenix still shows their parent`() {
        rig.chat()
        rig.graft(
            7,
            """["c",1,"text",{"text":"one"}],["c",2,"text",{"text":"inside"}],["c",3,"view",{}],["k",3,[2]],["r",[1,3]]""",
            rig.place(BAR, "end"),
        )
        val one = rig.own("one")
        val inside = rig.own("inside")
        val box = java.views.getValue(inside).parent!!
        assertEquals(listOf(PLUS, BOX, GIFT, SEND, one, box), java.children(BAR))

        // Phoenix's Java side keeps a view on screen while it fades out, and the core can take such a view back. So
        // Duskcord reads that the bar went, and Phoenix goes on showing it.
        val bytes = rig.core.batch {
            edit(ROOT, MESSAGES)
            delete(BAR, PLUS, BOX, GIFT, SEND)
        }
        assertNull(rig.screens.read(bytes, bytes.size))
        assertEquals(listOf(7), rig.gone)

        // Phoenix takes only the first view of a delete out of its place, so each view on top needs a delete of its own
        rig.advance(PhoenixScreens.EXIT_MS)
        assertEquals(listOf(PLUS, BOX, GIFT, SEND), java.children(BAR))
        assertEquals(emptyList(), java.own)
    }

    @Test
    fun `views that JS deletes leave the screen even when JS forgot to take them out first`() {
        rig.chat()
        rig.graft(
            7,
            """["c",1,"text",{"text":"one"}],["c",2,"text",{"text":"two"}],["c",3,"text",{"text":"three"}],["r",[1,2,3]]""",
            rig.place(BAR, "end"),
        )
        val three = rig.own("three")

        // No new list of the views on top, which JS should have sent
        rig.graft(7, """["d",1],["d",2]""")

        assertEquals(listOf(PLUS, BOX, GIFT, SEND, three), java.children(BAR))
        assertEquals(listOf(three), java.own.map { it.id })
    }

    @Test
    fun `a parent that gets another name loses its grafts`() {
        rig.core {
            named(50, "message.actions.root")
            create(51)
            children(50, 51)
        }
        rig.graft(7, rig.label("mine"), rig.place(50, "end", parentName = "message.actions.root"))
        val mine = rig.own("mine")
        assertEquals(listOf(51, mine), java.children(50))

        // A list uses a view again for something else
        rig.core { rename(50, "message.actions.other") }
        assertEquals(listOf(51), java.children(50))
        assertFalse(java.has(mine))
        assertEquals(listOf(7), rig.gone)
    }

    @Test
    fun `when the core starts anew, nothing is left to delete and JS hears of it`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "end"))
        val before = rig.epoch

        rig.core {
            root(0)
            create(ROOT)
            create(BAR)
            named(BOX, "composer", "input")
            children(BAR, BOX)
            children(ROOT, BAR)
            root(ROOT)
        }

        assertEquals(emptyList(), java.own)
        assertEquals(listOf(BOX), java.children(BAR))
        assertEquals(listOf(7), rig.gone)
        assertEquals(before + 1, rig.epoch)
        assertEquals(listOf(listOf<Any?>("r", before + 1)), rig.heard("r"))
        // Once for each start, as soon as there is a view around all of Phoenix's screens
        assertEquals(2, rig.heard("o").size)
        assertEquals(0, rig.screens.graftViews)

        // What JS drew for the place of before means nothing now, even though a view has that id again
        rig.graft(7, """["u",1,{"text":"changed"}]""")
        rig.graft(8, rig.label("late"), rig.place(BAR, "end"), epoch = before)
        assertEquals(emptyList(), java.own)
        assertEquals(listOf(7, 8), rig.gone)

        // With the new time it goes in
        rig.graft(7, closed = true)
        rig.graft(9, rig.label("new"), rig.place(BAR, "end"))
        assertEquals(listOf(BOX, rig.own("new")), java.children(BAR))
    }

    @Test
    fun `a place whose views have other names than JS saw is refused`() {
        rig.chat()
        rig.graft(7, rig.label("one"), rig.place(BAR, "after", SEND, anchorName = "composer.gift"))
        rig.graft(8, rig.label("two"), rig.place(BAR, "end", parentName = "composer.bar"))
        rig.graft(9, rig.label("three"), rig.place(BAR, "after", 999))
        rig.graft(10, rig.label("four"), rig.place(999, "end"))
        // Beside a view, but without one
        rig.graft(11, rig.label("five"), rig.place(BAR, "before"))
        // A view that is in another view
        rig.graft(12, rig.label("six"), rig.place(ROOT, "after", GIFT))

        assertEquals(emptyList(), java.own)
        assertEquals(listOf(7, 8, 9, 10, 11, 12), rig.gone)
        assertEquals(listOf(PLUS, BOX, GIFT, SEND), java.children(BAR))
        assertTrue(rig.infos.any { "wasn't there" in it })
    }

    @Test
    fun `no graft hangs in a navigator, in a list of rows or in what Duskcord's pages keep`() {
        rig.chat()
        rig.core {
            create(60, "navigator")
            create(61, "scroll")
            edit(ROOT, MESSAGES, BAR, 60, 61)
        }
        rig.reserved += 61

        rig.graft(7, rig.label("one"), rig.place(60, "end"))
        rig.graft(8, rig.label("two"), rig.place(MESSAGES, "end"))
        rig.graft(9, rig.label("three"), rig.place(61, "end"))

        assertEquals(emptyList(), java.own)
        assertEquals(listOf(7, 8, 9), rig.gone)
    }

    @Test
    fun `no graft hangs in a view that shows a text or a picture`() {
        rig.chat()
        rig.core {
            create(60, "text")
            create(61, "markup")
            create(62, "image")
            create(63, "view")
            edit(ROOT, MESSAGES, BAR, 60, 61, 62, 63)
        }

        rig.graft(7, rig.label("one"), rig.place(60, "end"))
        rig.graft(8, rig.label("two"), rig.place(61, "start"))
        rig.graft(9, rig.label("three"), rig.place(62, "end"))
        assertEquals(emptyList(), java.own)
        assertEquals(listOf(7, 8, 9), rig.gone)

        // A view without any children yet can take some
        rig.graft(10, rig.label("four"), rig.place(63, "end"))
        assertEquals(listOf(rig.own("four")), java.children(63))
    }

    @Test
    fun `a view that Duskcord's pages start to keep loses its grafts`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "end"))
        rig.reserved += BAR

        rig.core { edit(BAR, PLUS, BOX, GIFT) }

        assertEquals(listOf(PLUS, BOX, GIFT), java.children(BAR))
        assertEquals(emptyList(), java.own)
        assertEquals(listOf(7), rig.gone)
    }

    @Test
    fun `JS changes what a graft shows`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "end"))
        val mine = rig.own("mine")

        rig.graft(7, """["u",1,{"text":"changed"}]""")
        assertEquals("changed", java.text(mine))

        // A second view on top, and a view inside a new one
        rig.graft(7, """["c",2,"view",{}],["c",3,"text",{"text":"inside"}],["k",2,[3]],["r",[1,2]]""")
        val inside = rig.own("inside")
        val box = java.views.getValue(inside).parent!!
        assertEquals(listOf(PLUS, BOX, GIFT, SEND, mine, box), java.children(BAR))

        // The first one goes
        rig.graft(7, """["r",[2]],["d",1]""")
        assertEquals(listOf(PLUS, BOX, GIFT, SEND, box), java.children(BAR))
        assertFalse(java.has(mine))
        assertEquals(2, rig.screens.graftViews)
    }

    @Test
    fun `a graft without views waits until it has some, and leaves when it has none anymore`() {
        rig.chat()
        rig.graft(7, place = rig.place(BAR, "start"))
        assertEquals(emptyList(), java.own)
        assertTrue(rig.gone.isEmpty())

        rig.graft(7, rig.label("mine"))
        val mine = rig.own("mine")
        assertEquals(listOf(mine, PLUS, BOX, GIFT, SEND), java.children(BAR))

        rig.graft(7, """["r",[]]""")
        assertEquals(listOf(PLUS, BOX, GIFT, SEND), java.children(BAR))
        assertEquals(emptyList(), java.own)
        assertTrue(rig.gone.isEmpty())

        // The same views again get new ids, as Phoenix dropped the ones before
        rig.graft(7, """["r",[1]]""")
        val again = rig.own("mine")
        assertTrue(again != mine)
        assertEquals(listOf(again, PLUS, BOX, GIFT, SEND), java.children(BAR))
    }

    @Test
    fun `JS moves a graft to another place`() {
        rig.chat()
        rig.core {
            create(70)
            create(71)
            children(70, 71)
            edit(ROOT, MESSAGES, BAR, 70)
        }
        rig.graft(7, rig.label("mine"), rig.place(BAR, "end"))
        val mine = rig.own("mine")

        rig.graft(7, place = rig.place(BAR, "before", BOX))
        assertEquals(listOf(PLUS, mine, BOX, GIFT, SEND), java.children(BAR))

        rig.graft(7, place = rig.place(70, "start"))
        assertEquals(listOf(PLUS, BOX, GIFT, SEND), java.children(BAR))
        assertEquals(listOf(mine, 71), java.children(70))
        assertTrue(rig.gone.isEmpty())

        // The view it left is no parent of a graft anymore, so its edits pass as they come
        val bytes = rig.core.batch { edit(BAR, PLUS, BOX) }
        assertNull(rig.screens.read(bytes, bytes.size))

        // A place that isn't there ends the graft, and takes its views out of where they were
        rig.graft(7, place = rig.place(999, "start"))
        assertEquals(listOf(71), java.children(70))
        assertEquals(emptyList(), java.own)
        assertEquals(listOf(7), rig.gone)
    }

    @Test
    fun `JS ends a graft`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "after", BOX))
        rig.graft(7, """["r",[]],["d",1]""", closed = true)

        assertEquals(listOf(PLUS, BOX, GIFT, SEND), java.children(BAR))
        assertEquals(emptyList(), java.own)
        assertTrue(rig.gone.isEmpty())
        assertEquals(0, rig.screens.graftViews)

        val bytes = rig.core.batch { edit(BAR, PLUS, BOX) }
        assertNull(rig.screens.read(bytes, bytes.size))
    }

    @Test
    fun `a graft that JS ends without deleting its views leaves nothing behind`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "after", BOX))
        rig.graft(7, closed = true)

        assertEquals(listOf(PLUS, BOX, GIFT, SEND), java.children(BAR))
        assertEquals(emptyList(), java.own)
    }

    @Test
    fun `after a failure the scripts leave Phoenix's screens`() {
        rig.chat()
        rig.graft(7, rig.label("one"), rig.place(BAR, "after", BOX))
        rig.graft(8, rig.label("two"), rig.place(ROOT, "end"))

        rig.screens.failed(IllegalStateException("a failure of the test"))
        assertFalse(rig.screens.on)
        assertEquals(listOf(listOf<Any?>("x")), rig.heard("x"))
        assertEquals(setOf(7, 8), rig.gone.toSet())
        assertTrue(rig.warnings.any { "IllegalStateException" in it && "until the next start" in it })
        // The text of an error could hold anything, so it stays out of the log
        assertFalse(rig.warnings.any { "a failure of the test" in it })

        // The views leave on the thread of the core
        assertEquals(2, java.own.size)
        rig.advance()
        assertEquals(emptyList(), java.own)
        assertEquals(listOf(PLUS, BOX, GIFT, SEND), java.children(BAR))
        assertEquals(listOf(MESSAGES, BAR), java.children(ROOT))

        // From here on everything passes as it comes, and JS draws into nothing
        val bytes = rig.core.batch { edit(BAR, PLUS, BOX) }
        assertNull(rig.screens.read(bytes, bytes.size))
        rig.graft(9, rig.label("late"), rig.place(BAR, "end"))
        assertEquals(emptyList(), java.own)
        assertTrue(9 in rig.gone)
    }

    @Test
    fun `after a failure a batch of the core finds the children that the core knows`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "after", BOX))

        rig.screens.failed(IllegalStateException())
        // The core's thread brings the next batch before it gets to Duskcord's work
        rig.core { edit(BAR, PLUS, SEND) }

        assertEquals(listOf(PLUS, SEND), java.children(BAR))
        assertEquals(emptyList(), java.own)
        rig.advance()
        assertEquals(listOf(PLUS, SEND), java.children(BAR))
    }

    @Test
    fun `a batch that Duskcord can't read takes the scripts off Phoenix's screens first`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "after", BOX))

        rig.give(rig.core.batch {
            edit(BAR, PLUS, BOX)
            unknown()
        })
        // Phoenix can't read that batch either, and asks its core to draw everything anew
        refusals = 1

        assertFalse(rig.screens.on)
        assertEquals(emptyList(), java.own)
        assertEquals(listOf(PLUS, BOX, GIFT, SEND), java.children(BAR))
        assertTrue(rig.warnings.any { "Unknown op" in it })
        assertEquals(listOf(7), rig.gone)
    }

    @Test
    fun `when the JS engine stops, its views leave Phoenix's screens`() {
        rig.chat()
        rig.graft(7, rig.label("one"), rig.place(BAR, "after", BOX))
        rig.graft(8, rig.label("two"), rig.place(BAR, "start"))

        rig.screens.host!!.send(rig.screens.jsStopped())

        assertEquals(emptyList(), java.own)
        assertEquals(listOf(PLUS, BOX, GIFT, SEND), java.children(BAR))
        assertTrue(rig.screens.on)
        assertEquals(0, rig.screens.graftViews)
    }

    @Test
    fun `a new core takes everything with it`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "end"))
        val before = rig.epoch

        rig.screens.coreChanged()

        assertEquals(0, rig.screens.coreViews)
        assertEquals(0, rig.screens.graftViews)
        assertEquals(listOf(7), rig.gone)
        assertEquals(before + 1, rig.epoch)
        assertEquals(listOf(listOf<Any?>("r", before + 1)), rig.heard("r"))
        assertEquals(0, rig.waiting)
    }

    @Test
    fun `views that wait to be deleted are forgotten when the core starts anew`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "end"))
        rig.core {
            edit(ROOT, MESSAGES)
            delete(BAR, PLUS, BOX, GIFT, SEND)
        }
        assertEquals(1, rig.waiting)

        rig.core {
            root(0)
            create(ROOT)
            root(ROOT)
        }
        // Phoenix dropped them with every other view, so nothing is sent for them anymore
        val applied = java.applied
        rig.advance(PhoenixScreens.EXIT_MS)
        assertEquals(applied, java.applied)
        assertEquals(0, rig.waiting)
    }

    @Test
    fun `views that wait to be deleted are forgotten with the core that had them`() {
        rig.chat()
        rig.graft(7, rig.label("mine"), rig.place(BAR, "end"))
        rig.core {
            edit(ROOT, MESSAGES)
            delete(BAR, PLUS, BOX, GIFT, SEND)
        }

        rig.screens.coreChanged()
        val applied = java.applied
        rig.advance(PhoenixScreens.EXIT_MS)
        assertEquals(applied, java.applied)
    }
}
