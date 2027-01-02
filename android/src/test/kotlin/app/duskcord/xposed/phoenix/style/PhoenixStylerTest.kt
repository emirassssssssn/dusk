package app.duskcord.xposed.phoenix.style

import app.duskcord.xposed.phoenix.HiddenViews
import app.duskcord.xposed.phoenix.ui.ChildEdit
import app.duskcord.xposed.phoenix.ui.NodeIds
import app.duskcord.xposed.phoenix.ui.Prop
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.WireException
import app.duskcord.xposed.phoenix.wire.WireValue
import app.duskcord.xposed.phoenix.wire.WireWriter
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PhoenixStylerTest {
    private val table = PropTable(
        listOf(
            "text", "accessibilityId", "background", "hidden", "padding", "color", "fontSize", "tint", "opacity", "width",
            "onPress", "uri", "radius", "fontWeight", "margin",
        ),
    )
    private var set = StyleSet.NONE
    private val hiddenViews = HiddenViews()
    private val styler = PhoenixStyler(table, hidden = hiddenViews) { set }

    private fun props(vararg props: Pair<String, WireValue>) = props.map { (name, value) -> Prop(table.key(name), value) }

    private fun create(id: Int, kind: String, vararg props: Pair<String, WireValue>) = UiOp.Create(id, kind, props(*props))

    private fun named(id: Int, name: String, kind: String = "view", vararg more: Pair<String, WireValue>) =
        create(id, kind, "accessibilityId" to WireValue.Str(name), *more)

    private fun update(id: Int, vararg props: Pair<String, WireValue>) = UiOp.Update(id, props(*props))

    private fun children(id: Int, vararg ids: Int) = UiOp.Children(id, ids)

    private fun compound(
        kinds: List<String>? = null,
        name: String? = null,
        operator: String = "=",
        child: Boolean = false,
        not: List<Map<String, Any?>> = emptyList(),
    ): Map<String, Any?> = mapOf(
        "kinds" to kinds,
        "names" to listOfNotNull(name?.let { mapOf("operator" to operator, "value" to it, "ignoreCase" to false) }),
        "not" to not,
        "child" to child,
    )

    private fun rule(
        vararg compounds: Map<String, Any?>,
        box: Map<String, Any?> = emptyMap(),
        text: Map<String, Any?> = emptyMap(),
        image: Map<String, Any?> = emptyMap(),
    ): Map<String, Any?> = mapOf("compounds" to compounds.toList(), "box" to box, "text" to text, "image" to image)

    private fun show(vararg rules: Map<String, Any?>) {
        set = StyleRules.read(mapOf("rules" to rules.toList()))
        assertEquals(rules.size, set.rules.size, "Every rule of the test is read")
    }

    /** The updates that the styles put behind a batch, by the id of the view and the name of the prop. */
    private fun restyle(vararg ops: UiOp): Map<Int, Map<String, WireValue>> {
        val bytes = UiOps.encode(ops.toList())
        return updates(styler.restyle(bytes, bytes.size), bytes)
    }

    private fun refresh(): Map<Int, Map<String, WireValue>> = updates(styler.refresh()?.let { it.copyOfRange(1, it.size) }, byteArrayOf(1))

    private fun updates(added: ByteArray?, batch: ByteArray): Map<Int, Map<String, WireValue>> {
        if (added == null) return emptyMap()
        // What the styles add has to read as a part of the batch
        val all = UiOps.decode(batch + added)
        val before = UiOps.decode(batch).size
        val out = LinkedHashMap<Int, Map<String, WireValue>>()
        for (op in all.drop(before).map { it.op }) {
            op as UiOp.Update
            assertNull(out[op.id], "One op per view")
            out[op.id] = op.props.associate { table.name(it.key)!! to it.value }
        }
        return out
    }

    private val hide = mapOf("hidden" to true)
    private val hidden = mapOf("hidden" to WireValue.Bool(true))

    @Test
    fun `a view that a script hides stays hidden whatever the rules say`() {
        show(rule(compound(name = "composer.gift"), box = hide))
        restyle(named(1, "composer.gift"))
        hiddenViews.byScripts += 1

        show()
        assertEquals(mapOf(1 to hidden), refresh())
        show(rule(compound(name = "composer.gift"), box = mapOf("hidden" to false)))
        assertEquals(mapOf(1 to hidden), refresh())

        // The script lets go of it, and the next rule counts again
        hiddenViews.byScripts -= 1
        show()
        assertEquals(mapOf(1 to mapOf("hidden" to WireValue.Null)), refresh())
    }

    @Test
    fun `tells which views the rules hide, and forgets the ones that are gone`() {
        show(rule(compound(name = "composer.gift"), box = hide), rule(compound(name = "composer.send"), box = mapOf("hidden" to false)))
        restyle(named(1, "composer.gift"), named(2, "composer.send"), named(3, "composer.emoji"))
        assertEquals(mapOf(1 to true, 2 to false), hiddenViews.byStyles.toMap())

        restyle(UiOp.Delete(intArrayOf(1)))
        assertEquals(mapOf(2 to false), hiddenViews.byStyles.toMap())

        // The core sets the prop itself in the batch with which the rule goes, so the styles send nothing
        show()
        assertEquals(emptyMap(), restyle(update(2, "hidden" to WireValue.Bool(true))))
        assertEquals(emptyMap(), hiddenViews.byStyles.toMap())

        show(rule(compound(name = "composer.emoji"), box = hide))
        refresh()
        assertEquals(mapOf(3 to true), hiddenViews.byStyles.toMap())
        styler.reset()
        assertEquals(emptyMap(), hiddenViews.byStyles.toMap())
    }

    @Test
    fun `a rule never hides a window, which would still take every touch`() {
        val faint = mapOf("opacity" to WireValue.F64(0.5))
        show(rule(compound(kinds = listOf("modal", "view")), box = mapOf("hidden" to true, "opacity" to 0.5)))

        assertEquals(mapOf(1 to faint, 2 to hidden + faint), restyle(create(1, "modal"), create(2, "view"), children(1, 2)))
        assertEquals(mapOf(2 to true), hiddenViews.byStyles.toMap())
        // The scripts ask for it when they let go of a window
        assertEquals(mapOf<Int, WireValue>(1 to WireValue.F64(0.5)), hiddenViews.opacities.toMap())
    }

    @Test
    fun `a rule never makes a window so see-through that nobody sees it`() {
        val kinds = compound(kinds = listOf("sheet", "view"))
        show(rule(kinds, box = mapOf("opacity" to 0.6)), rule(kinds, box = mapOf("opacity" to 0, "radius" to 4)))

        val added = restyle(create(1, "sheet"), create(2, "view"), children(1, 2))

        // The rest of the rule holds for the window too
        val round = "radius" to WireValue.F64(4.0)
        assertEquals(mapOf(1 to mapOf("opacity" to WireValue.F64(0.6), round), 2 to mapOf("opacity" to WireValue.F64(0.0), round)), added)
        assertEquals(mapOf<Int, WireValue>(1 to WireValue.F64(0.6)), hiddenViews.opacities.toMap())
    }

    @Test
    fun `a window that a script hides stays see-through whatever the rules say`() {
        show(rule(compound(kinds = listOf("modal")), box = mapOf("opacity" to 0.5)))
        restyle(create(1, "modal"), create(2, "modal"))
        hiddenViews.byScripts += 1

        show(rule(compound(kinds = listOf("modal")), box = mapOf("opacity" to 0.9)))
        assertEquals(mapOf(1 to mapOf("opacity" to WireValue.F64(0.0)), 2 to mapOf("opacity" to WireValue.F64(0.9))), refresh())
        assertEquals(setOf(1, 2), hiddenViews.opacities.keys.toSet())

        show()
        assertEquals(mapOf(1 to mapOf("opacity" to WireValue.F64(0.0)), 2 to mapOf("opacity" to WireValue.Null)), refresh())
        assertEquals(emptyMap(), hiddenViews.opacities.toMap())

        show(rule(compound(kinds = listOf("modal")), box = mapOf("opacity" to 0.9)))
        refresh()
        restyle(UiOp.Delete(intArrayOf(1)))
        assertEquals(setOf(2), hiddenViews.opacities.keys.toSet())
        styler.reset()
        assertEquals(emptyMap(), hiddenViews.opacities.toMap())
    }

    @Test
    fun `a rule finds a view by its name`() {
        show(rule(compound(name = "composer.gift"), box = hide))

        val added = restyle(named(1, "composer"), named(2, "composer.gift"), children(1, 2))

        assertEquals(mapOf(2 to hidden), added)
        assertEquals(1, styler.styledViews)
    }

    @Test
    fun `a batch without a view for a rule stays as it came`() {
        show(rule(compound(name = "composer.gift"), box = hide))

        val bytes = UiOps.encode(listOf(named(1, "composer")))

        assertNull(styler.restyle(bytes, bytes.size))
    }

    @Test
    fun `a rule finds views by kind and by the parts of a name`() {
        show(
            rule(compound(kinds = listOf("text")), text = mapOf("fontSize" to 20)),
            rule(compound(name = "settings.row.", operator = "^="), box = mapOf("opacity" to 0.5)),
            rule(compound(name = ".logout", operator = "$="), box = mapOf("background" to 0x112233)),
            rule(compound(name = "row", operator = "*="), box = mapOf("radius" to 4)),
        )

        val added = restyle(
            create(1, "text"),
            named(2, "settings.row.logout"),
            named(3, "search.entry"),
        )

        assertEquals(mapOf("fontSize" to WireValue.F64(20.0)), added[1])
        assertEquals(
            mapOf("opacity" to WireValue.F64(0.5), "background" to WireValue.I32(0x112233), "radius" to WireValue.F64(4.0)),
            added[2],
        )
        assertNull(added[3])
    }

    @Test
    fun `a rule can ask for a view inside another one or right below it`() {
        show(
            rule(compound(name = "chat-body"), compound(kinds = listOf("text")), text = mapOf("fontSize" to 18)),
            rule(compound(name = "chat-body"), compound(kinds = listOf("text"), child = true), box = mapOf("opacity" to 0.5)),
        )

        val added = restyle(
            named(1, "chat-body"),
            create(2, "view"),
            create(3, "text"),
            create(4, "text"),
            create(5, "text"),
            children(2, 4),
            children(1, 2, 3),
        )

        // Right below the body
        assertEquals(mapOf("fontSize" to WireValue.F64(18.0), "opacity" to WireValue.F64(0.5)), added[3])
        // Deeper inside it
        assertEquals(mapOf("fontSize" to WireValue.F64(18.0)), added[4])
        // Not on screen below the body at all
        assertNull(added[5])
    }

    @Test
    fun `a rule can leave views out`() {
        show(
            rule(
                compound(kinds = listOf("view"), not = listOf(compound(name = "composer"))),
                box = mapOf("opacity" to 0.5),
            ),
        )

        val added = restyle(named(1, "composer"), named(2, "chat-body"), create(3, "view"), create(4, "text"))

        assertEquals(setOf(2, 3), added.keys)
    }

    @Test
    fun `the later rule wins, and each rule keeps the props that no later one sets`() {
        show(
            rule(compound(kinds = listOf("view")), box = mapOf("opacity" to 0.5, "radius" to 4)),
            rule(compound(name = "composer"), box = mapOf("opacity" to 1)),
        )

        val added = restyle(named(1, "composer"))

        assertEquals(mapOf("opacity" to WireValue.F64(1.0), "radius" to WireValue.F64(4.0)), added[1])
    }

    @Test
    fun `the style goes on top again when the core sets the prop`() {
        show(rule(compound(name = "composer.gift"), box = hide))
        restyle(named(1, "composer.gift"))

        // Another prop of the view changes nothing for the style
        assertEquals(emptyMap(), restyle(update(1, "text" to WireValue.Str("x"))))
        assertEquals(mapOf(1 to hidden), restyle(update(1, "hidden" to WireValue.Bool(false))))
    }

    @Test
    fun `a view gets back what the core gave it when the rule goes`() {
        show(
            rule(compound(name = "you-bar-card"), box = mapOf("background" to 0x101010, "opacity" to 0.5)),
        )
        restyle(named(1, "you-bar-card", "view", "background" to WireValue.color(0xFF242429)))
        restyle(update(1, "background" to WireValue.color(0xFF393A41)))

        set = StyleSet.NONE

        assertEquals(
            mapOf(1 to mapOf("background" to WireValue.color(0xFF393A41), "opacity" to WireValue.Null)),
            refresh(),
        )
        assertEquals(0, styler.styledViews)
        assertEquals(emptyMap(), refresh())
    }

    @Test
    fun `new rules reach the views that are on screen`() {
        restyle(named(1, "composer.gift"), named(2, "composer"))

        show(rule(compound(name = "composer.gift"), box = hide))
        assertEquals(mapOf(1 to hidden), refresh())

        // Changed rules change only what differs
        show(rule(compound(name = "composer.gift"), box = hide), rule(compound(name = "composer"), box = mapOf("opacity" to 0.5)))
        assertEquals(mapOf(2 to mapOf("opacity" to WireValue.F64(0.5))), refresh())
    }

    @Test
    fun `a side that the rule leaves alone stays as the core has it`() {
        show(rule(compound(name = "composer"), box = mapOf("padding" to listOf(4, null, null, 8))))

        val added = restyle(named(1, "composer", "view", "padding" to WireValue.Rect(1f, 2f, 3f, 4f)), named(2, "composer"))

        assertEquals(mapOf("padding" to WireValue.Rect(4f, 2f, 3f, 8f)), added[1])
        assertEquals(mapOf("padding" to WireValue.Rect(4f, 0f, 0f, 8f)), added[2])

        // The core's new sides show through where the rule names none
        val again = restyle(update(1, "padding" to WireValue.Rect(9f, 9f, 9f, 9f)))
        assertEquals(mapOf("padding" to WireValue.Rect(4f, 9f, 9f, 8f)), again[1])
    }

    @Test
    fun `rules share the sides of a view`() {
        show(
            rule(compound(kinds = listOf("view")), box = mapOf("margin" to listOf(1, 1, 1, 1))),
            rule(compound(name = "composer"), box = mapOf("margin" to listOf(null, 5, null, null))),
        )

        assertEquals(mapOf("margin" to WireValue.Rect(1f, 5f, 1f, 1f)), restyle(named(1, "composer"))[1])
    }

    @Test
    fun `the look of text goes to texts only and a tint to pictures only`() {
        show(
            rule(
                compound(),
                box = mapOf("opacity" to 0.5),
                text = mapOf("color" to 0xFF0000, "fontWeight" to 700),
                image = mapOf("tint" to 0x00FF00),
            ),
        )

        val added = restyle(create(1, "view"), create(2, "text"), create(3, "image"), create(4, "markup"))

        assertEquals(setOf("opacity"), added[1]!!.keys)
        assertEquals(setOf("opacity", "color", "fontWeight"), added[2]!!.keys)
        assertEquals(WireValue.I32(700), added[2]!!["fontWeight"])
        assertEquals(setOf("opacity", "tint"), added[3]!!.keys)
        assertEquals(setOf("opacity", "color", "fontWeight"), added[4]!!.keys)
    }

    @Test
    fun `a rule sets only how a view looks`() {
        show(
            rule(
                compound(name = "composer"),
                // What a view shows, where it leads and what it listens to are not for styles
                box = mapOf("text" to "other", "uri" to "https://example.org/x.png", "onPress" to 7, "accessibilityId" to "x", "opacity" to 0.5),
                text = mapOf("text" to "other"),
            ),
        )

        assertEquals(mapOf(1 to mapOf("opacity" to WireValue.F64(0.5))), restyle(named(1, "composer", "text")))
    }

    @Test
    fun `a value of the wrong kind is left out`() {
        show(
            rule(
                compound(name = "composer"),
                box = mapOf(
                    "hidden" to "yes",
                    "background" to "red",
                    "opacity" to listOf(1),
                    "width" to "wide",
                    "padding" to listOf(1, 2),
                    "radius" to Double.NaN,
                    "elevation" to Double.POSITIVE_INFINITY,
                    "margin" to "4",
                ),
                text = mapOf("fontWeight" to 0.5, "fontSize" to mapOf("text" to 1), "color" to -1),
            ),
            rule(compound(name = "composer"), box = mapOf("width" to "50%")),
        )

        assertEquals(mapOf(1 to mapOf("width" to WireValue.Str("50%"))), restyle(named(1, "composer", "text")))
    }

    @Test
    fun `Duskcord's own views are left alone`() {
        show(rule(compound(), box = mapOf("opacity" to 0.5)))

        val added = restyle(create(NodeIds.FIRST, "view"), create(NodeIds.FIRST + 1, "text"), create(1, "view"), children(1, NodeIds.FIRST))

        assertEquals(setOf(1), added.keys)
    }

    @Test
    fun `a view that moves follows the rules of its new place`() {
        show(rule(compound(name = "chat-body"), compound(kinds = listOf("text")), text = mapOf("fontSize" to 18)))
        restyle(
            named(1, "chat-body"),
            named(2, "composer"),
            create(3, "view"),
            create(4, "text"),
            children(3, 4),
            children(2, 3),
        )
        assertEquals(0, styler.styledViews)

        // Into the body, with the text below it
        val moved = restyle(UiOp.ChildEdits(2, listOf(ChildEdit(0, 1, IntArray(0)))), UiOp.ChildEdits(1, listOf(ChildEdit(0, 0, intArrayOf(3)))))
        assertEquals(mapOf(4 to mapOf("fontSize" to WireValue.F64(18.0))), moved)

        // And out again
        val back = restyle(children(1), children(2, 3))
        assertEquals(mapOf(4 to mapOf("fontSize" to WireValue.Null)), back)
    }

    @Test
    fun `a view that gets its name later follows the rule from then on`() {
        show(rule(compound(name = "composer.gift"), box = hide))
        assertEquals(emptyMap(), restyle(create(1, "view")))

        assertEquals(mapOf(1 to hidden), restyle(update(1, "accessibilityId" to WireValue.Str("composer.gift"))))
        assertEquals(mapOf(1 to mapOf("hidden" to WireValue.Null)), restyle(update(1, "accessibilityId" to WireValue.Str("composer.send"))))
    }

    @Test
    fun `a view that the core took away gets nothing`() {
        show(rule(compound(name = "composer.gift"), box = hide))
        restyle(named(1, "composer.gift"), named(2, "composer.gift"))

        assertEquals(emptyMap(), restyle(UiOp.Delete(intArrayOf(1))))
        assertEquals(1, styler.size)

        set = StyleSet.NONE
        assertEquals(setOf(2), refresh().keys)
    }

    @Test
    fun `a view can be named as a child before it comes`() {
        show(rule(compound(name = "chat-body"), compound(kinds = listOf("text"), child = true), text = mapOf("fontSize" to 18)))

        val added = restyle(named(1, "chat-body"), children(1, 2), create(2, "text"))

        assertEquals(setOf(2), added.keys)
    }

    @Test
    fun `batches from before the rules are read without a change, and their views follow the rules after`() {
        val early = UiOps.encode(listOf(named(1, "composer.gift")))
        styler.learn(early, early.size)

        show(rule(compound(name = "composer.gift"), box = hide))

        assertEquals(mapOf(1 to hidden), restyle(create(2, "view")))
    }

    @Test
    fun `a new core starts with no views`() {
        show(rule(compound(name = "composer.gift"), box = hide))
        restyle(named(1, "composer.gift"))

        styler.reset()

        assertEquals(0, styler.size)
        assertEquals(mapOf(1 to hidden), restyle(named(1, "composer.gift")))
    }

    @Test
    fun `the names of the views are kept for the page, with the kind of the first view of a name`() {
        val early = UiOps.encode(listOf(named(1, "main-screen")))
        styler.learn(early, early.size)
        restyle(
            named(2, "composer.gift"),
            named(3, "composer.gift", "image"),
            create(4, "text"),
            named(5, "message.content:1234567890123456789"),
            named(6, "message.content:1234567890123456790"),
        )
        restyle(update(4, "accessibilityId" to WireValue.Str("channel.title")))

        assertEquals(
            listOf("channel.title" to "text", "composer.gift" to "view", "main-screen" to "view", "message.content:#" to "view"),
            styler.names(),
        )

        // A new core draws the same screens, so the names stay
        styler.reset()
        assertEquals(4, styler.names().size)
    }

    @Test
    fun `a name that Discord's code can't have given is not kept, and neither is one of Duskcord's own views`() {
        restyle(
            named(1, "Hello there"),
            named(2, "nav.back"),
            named(3, "12345"),
            named(4, "a".repeat(81)),
            named(5, ""),
            named(NodeIds.FIRST, "duskcord.page"),
        )

        assertEquals(listOf("nav.back" to "view"), styler.names())
    }

    @Test
    fun `the list of names has an end`() {
        restyle(*Array(PhoenixStyler.MAX_NAMES + 50) { named(it + 1, "part.a${"b".repeat(it % 40)}.c${it / 40}") })

        assertEquals(PhoenixStyler.MAX_NAMES, styler.names().size)
    }

    @Test
    fun `the number of views with a style follows every change`() {
        show(rule(compound(name = "composer.gift"), box = mapOf("hidden" to true, "opacity" to 0.5)))
        restyle(named(1, "composer.gift"), named(2, "composer.gift"), named(3, "composer"))
        assertEquals(2, styler.styledViews)

        // The core sets one of the two props, then both. The style goes on top again each time.
        restyle(update(1, "hidden" to WireValue.Bool(false)))
        assertEquals(2, styler.styledViews)
        restyle(update(1, "hidden" to WireValue.Bool(false), "opacity" to WireValue.F64(1.0)))
        assertEquals(2, styler.styledViews)

        // Another view comes under the id of the first
        restyle(named(1, "composer"))
        assertEquals(1, styler.styledViews)
        restyle(named(1, "composer.gift"))
        assertEquals(2, styler.styledViews)

        // A view that only was known by its name has no style
        restyle(UiOp.Delete(intArrayOf(3)))
        assertEquals(2, styler.styledViews)
        restyle(UiOp.Delete(intArrayOf(1)))
        assertEquals(1, styler.styledViews)

        // A view of the same name that loses the name loses the style
        restyle(update(2, "accessibilityId" to WireValue.Null))
        assertEquals(0, styler.styledViews)

        restyle(named(4, "composer.gift"))
        assertEquals(1, styler.styledViews)
        styler.reset()
        assertEquals(0, styler.styledViews)
    }

    @Test
    fun `ops and values that the styles don't need are passed over`() {
        show(rule(compound(name = "composer.gift"), box = hide))
        val writer = WireWriter()
        writer.u8(1)
        // A view with a list of words, a change of some words, and values inside values
        writer.u8(1)
        writer.i32(1)
        writer.shortText("view")
        writer.u16(4)
        writer.u16(table.key("text"))
        writer.value(WireValue.Words(intArrayOf(1, 2, 3)))
        writer.u16(table.key("uri"))
        writer.value(WireValue.WordPatch(0, listOf(1 to 5, 2 to 6)))
        writer.u16(table.key("onPress"))
        writer.value(
            WireValue.Dict(
                listOf("a" to WireValue.Arr(listOf(WireValue.Null, WireValue.Obj(listOf(3 to WireValue.Rect(1f, 2f, 3f, 4f)))))),
            ),
        )
        // The core's value of a prop that a style may set is kept only if it can be sent again
        writer.u16(table.key("opacity"))
        writer.value(WireValue.Arr(listOf(WireValue.Words(intArrayOf(7)))))
        // Focus, a scroll, a frame, motion, and the three ops that start with a number
        writer.u8(5)
        writer.i32(1)
        writer.u8(6)
        writer.u8(1)
        writer.i32(1)
        writer.u8(6)
        writer.u8(0)
        writer.u8(7)
        writer.i32(1)
        writer.value(WireValue.F64(2.5))
        writer.u8(8)
        writer.u8(9)
        writer.ints(intArrayOf(1, 2))
        writer.u8(11)
        writer.i32(4)
        writer.u8(12)
        writer.i32(4)
        writer.ints(intArrayOf(1))
        writer.u8(13)
        writer.i32(4)
        writer.i32(1)
        writer.bytes(ByteArray(9))
        writer.u16(2)
        writer.bytes(byteArrayOf(120, 121))
        val bytes = writer.toByteArray() + UiOps.encode(listOf(named(2, "composer.gift"))).drop(1)
        // The same bytes that Duskcord's reader of batches takes
        assertEquals(11, UiOps.decode(bytes).size)

        val added = styler.restyle(bytes, bytes.size)!!
        val op = UiOps.decode(byteArrayOf(1) + added).single().op as UiOp.Update

        assertEquals(2, op.id)
        assertEquals(2, styler.size)
    }

    @Test
    fun `a batch that Duskcord can't read is refused`() {
        val bytes = UiOps.encode(listOf(named(1, "composer.gift"))) + byteArrayOf(99)

        assertFailsWith<WireException> { styler.restyle(bytes, bytes.size) }
        assertFailsWith<WireException> { styler.restyle(byteArrayOf(2), 1) }
    }

    @Test
    fun `a rule that looks up far holds for no view instead of taking long`() {
        // Eleven steps that every view passes, below a view that isn't there, over a row deeper than any screen
        val steps = Array(11) { compound(kinds = listOf("view")) }
        show(rule(compound(name = "never"), *steps, box = hide))

        val ops = ArrayList<UiOp>()
        for (id in 1..400) ops += create(id, "view")
        for (id in 1 until 400) ops += children(id, id + 1)

        val started = System.nanoTime()
        restyle(*ops.toTypedArray())
        assertTrue(System.nanoTime() - started < 5_000_000_000L)
    }
}
