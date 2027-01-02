package app.duskcord.xposed.phoenix.screens

import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.BAR
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.BOX
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.GIFT
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.PLUS
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.ROOT
import app.duskcord.xposed.phoenix.screens.ScreensRig.Companion.SEND
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Views of Phoenix's own screens that scripts hide. */
class ScreenHidesTest {
    private val rig = ScreensRig()
    private val java get() = rig.java

    @AfterTest
    fun `nothing shows wrong`() {
        assertEquals(emptyList(), java.problems)
        assertEquals(emptyList(), java.rejected)
    }

    private fun rule(name: String, reach: String? = null, hold: Int? = null): Map<String, Any?> {
        val rule = HashMap<String, Any?>()
        rule["n"] = name
        if (reach != null) rule["r"] = reach
        if (hold != null) rule["h"] = hold.toDouble()
        return rule
    }

    /** Gives the rules as a script does, and lets the thread of the core take them. */
    private fun hide(vararg rules: Map<String, Any?>): Int {
        val taken = rig.screens.hide(rules.toList())
        rig.advance()
        return taken
    }

    private fun opacity(id: Int) = (java.prop(id, "opacity") as? WireValue.F64)?.value

    /** A question in a window, as Phoenix asks before it deletes a message. */
    private fun question(window: Int = 40) = rig.core {
        create(window, "modal")
        create(window + 1)
        named(window + 2, "alert-scroll:delete-message")
        named(window + 3, "alert-action:0")
        children(window + 1, window + 2, window + 3)
        children(window, window + 1)
    }

    @Test
    fun `a view that a style wants hidden too stays hidden after the script lets go of it`() {
        rig.chat()
        hide(rule("composer.gift", "view"))
        assertEquals(setOf(GIFT), rig.hidden.byScripts)

        rig.hidden.byStyles[GIFT] = true
        hide()
        assertTrue(java.hidden(GIFT))
        assertEquals(emptySet(), rig.hidden.byScripts)

        // And what a style shows although the core hides it is as the style wants it
        rig.core { update(GIFT, "hidden" to WireValue.Bool(true)) }
        hide(rule("composer.gift", "view"))
        rig.hidden.byStyles[GIFT] = false
        hide()
        assertFalse(java.hidden(GIFT))
    }

    @Test
    fun `no view stays noted as hidden for a script after it left or after Phoenix started anew`() {
        rig.chat()
        hide(rule("composer.gift", "view"))
        assertEquals(setOf(GIFT), rig.hidden.byScripts)
        rig.core {
            edit(BAR, PLUS, BOX, SEND)
            delete(GIFT)
        }
        assertEquals(emptySet(), rig.hidden.byScripts)

        rig.core {
            named(31, "composer.gift")
            edit(BAR, PLUS, BOX, 31, SEND)
        }
        assertEquals(setOf(31), rig.hidden.byScripts)
        rig.screens.coreChanged()
        assertEquals(emptySet(), rig.hidden.byScripts)
    }

    @Test
    fun `hides a named view that is on screen, and one that comes later in the batch that brings it`() {
        rig.chat()
        assertEquals(2, rig.screens.hide(listOf(rule("composer.gift", "view"), rule("composer.nitro", "view"))))
        // The views change on the thread of the core
        assertFalse(java.hidden(GIFT))
        rig.advance()
        assertTrue(java.hidden(GIFT))
        assertEquals(1, rig.screens.hiddenViews)

        rig.core {
            named(30, "composer.nitro")
            edit(BAR, PLUS, BOX, GIFT, 30, SEND)
        }
        assertTrue(java.hidden(30))
        assertFalse(java.hidden(SEND))
        assertEquals(2, rig.screens.hiddenViews)
        assertTrue(rig.infos.any { "hid a view" in it })
    }

    @Test
    fun `rules that wait for the core's thread are in before the next batch of the core`() {
        rig.chat()
        rig.screens.hide(listOf(rule("composer.gift", "view"), rule("composer.nitro", "view")))

        // No turn of the core's thread in between
        rig.core {
            named(30, "composer.nitro")
            edit(BAR, PLUS, BOX, GIFT, 30, SEND)
        }
        assertTrue(java.hidden(GIFT))
        assertTrue(java.hidden(30))

        rig.advance()
        assertTrue(java.hidden(GIFT))
    }

    @Test
    fun `hides the views around a named one that hold nothing else`() {
        rig.core {
            create(1)
            create(30)
            create(31)
            named(32, "chat.call")
            create(33)
            children(31, 32)
            children(30, 31)
            children(1, 30, 33)
        }
        hide(rule("chat.call"))

        // The view on top of the two that only hold the button, so no gap stays where the button was
        assertTrue(java.hidden(30))
        assertFalse(java.hidden(31))
        assertFalse(java.hidden(32))
        assertFalse(java.hidden(1))

        // Once the outer view holds something else, the hiding moves inward
        rig.core {
            create(34)
            edit(30, 31, 34)
        }
        assertFalse(java.hidden(30))
        assertTrue(java.hidden(31))
        assertEquals(1, rig.screens.hiddenViews)
    }

    @Test
    fun `stops at a view with a name, and after four views`() {
        rig.core {
            create(1)
            named(2, "a.wrapper")
            named(3, "chat.call")
            children(2, 3)
            // Six views that each hold one, around a button
            for (id in 10..15) create(id)
            named(16, "chat.video")
            for (id in 10..15) children(id, id + 1)
            children(1, 2, 10)
        }
        hide(rule("chat.call"), rule("chat.video"))

        assertTrue(java.hidden(3))
        assertFalse(java.hidden(2))
        assertTrue(java.hidden(12))
        assertEquals(listOf(3, 12), (1..16).filter { java.has(it) && java.hidden(it) })
    }

    @Test
    fun `hides the window of a named view, and shows it again as it was`() {
        hide(rule("alert-scroll:delete-message*", "window"))
        question()
        rig.core { named(50, "alert-scroll:delete-message-elsewhere") }

        assertTrue(java.hidden(40))
        assertEquals(0.0, opacity(40))
        // A view with that name outside of any window stays
        assertFalse(java.hidden(50))
        assertEquals(1, rig.screens.hiddenViews)

        hide()
        assertFalse(java.hidden(40))
        assertEquals(1.0, opacity(40))
        assertEquals(0, rig.screens.hiddenViews)
    }

    @Test
    fun `the core's own hiding doesn't undo Duskcord's, and counts again when the rule goes`() {
        rig.chat()
        hide(rule("composer.gift", "view"))

        rig.core { update(GIFT, "hidden" to WireValue.Bool(false)) }
        assertTrue(java.hidden(GIFT))

        // The core hides the button itself, as it does while the user types
        rig.core { update(GIFT, "hidden" to WireValue.Bool(true)) }
        hide()
        assertTrue(java.hidden(GIFT))

        rig.core { update(GIFT, "hidden" to WireValue.Bool(false)) }
        assertFalse(java.hidden(GIFT))
    }

    @Test
    fun `a hidden window stays see-through when the core fades it in`() {
        hide(rule("alert-scroll:delete-message*", "window"))
        question()
        assertTrue(java.hidden(40))

        rig.core { update(40, "opacity" to WireValue.F64(1.0)) }
        assertEquals(0.0, opacity(40))
        assertTrue(java.hidden(40))
    }

    @Test
    fun `a hidden sheet doesn't darken the screen behind it`() {
        rig.chat()
        hide(rule("message.actions.root", "window", 1000))
        rig.core {
            create(40, "sheet", "scrimOpacity" to WireValue.F64(0.4))
            named(41, "message.actions.root")
            children(40, 41)
            create(50, "modal")
            named(51, "message.actions.root")
            children(50, 51)
            edit(ROOT, 10, BAR, 40, 50)
        }
        assertTrue(java.hidden(40))
        assertEquals(WireValue.F64(0.0), java.prop(40, "scrimOpacity"))
        // Only a sheet does that by itself
        assertTrue(java.hidden(50))
        assertNull(java.prop(50, "scrimOpacity"))

        // The core sets it while the sheet is hidden
        rig.core { update(40, "scrimOpacity" to WireValue.F64(0.6)) }
        assertEquals(WireValue.F64(0.0), java.prop(40, "scrimOpacity"))

        rig.screens.decide(41, true)
        rig.advance()
        assertFalse(java.hidden(40))
        assertEquals(WireValue.F64(0.6), java.prop(40, "scrimOpacity"))
        assertEquals(1.0, opacity(40))
    }

    @Test
    fun `a sheet whose core said nothing of the screen behind it gets Phoenix's own way back`() {
        rig.chat()
        hide(rule("message.actions.root", "window", 1000))
        rig.core {
            create(40, "sheet")
            named(41, "message.actions.root")
            children(40, 41)
            edit(ROOT, 10, BAR, 40)
        }
        assertEquals(WireValue.F64(0.0), java.prop(40, "scrimOpacity"))

        rig.advance(1001)
        assertFalse(java.hidden(40))
        // Without a value, as the core left it
        assertNull(java.prop(40, "scrimOpacity"))
    }

    @Test
    fun `a sheet whose core moves the screen behind it in an animation gets Phoenix's own way back`() {
        rig.chat()
        hide(rule("message.actions.root", "window", 1000))
        rig.core {
            create(40, "sheet")
            animate(40, "scrimOpacity")
            named(41, "message.actions.root")
            children(40, 41)
            edit(ROOT, 10, BAR, 40)
        }
        assertEquals(WireValue.F64(0.0), java.prop(40, "scrimOpacity"))

        // The animation only made sense in its own batch, and Phoenix can't read it in another one
        rig.advance(1001)
        assertFalse(java.hidden(40))
        assertNull(java.prop(40, "scrimOpacity"))
    }

    @Test
    fun `a view that waits for a script comes hidden and shows by itself after its time`() {
        rig.screens.watch(listOf("alert-scroll:delete-message*"))
        hide(rule("alert-scroll:delete-message*", "window", hold = 2000))
        question()

        assertTrue(java.hidden(40))
        assertEquals(listOf(listOf<Any?>("+", 42, "alert-scroll:delete-message")), rig.heard("+"))

        rig.advance(1999)
        assertTrue(java.hidden(40))
        rig.advance(2)
        assertFalse(java.hidden(40))
        assertEquals(1.0, opacity(40))
        assertEquals(0, rig.screens.hiddenViews)

        // It was seen, so nothing hides it again while it is there
        rig.core {
            create(44)
            edit(41, 42, 43, 44)
        }
        assertFalse(java.hidden(40))
    }

    @Test
    fun `a script keeps a view hidden, or lets it show right away`() {
        hide(rule("alert-scroll:delete-message*", "window", hold = 1000))
        question(40)
        question(60)

        assertTrue(rig.screens.decide(42, show = false))
        assertTrue(rig.screens.decide(62, show = true))
        rig.advance()
        assertTrue(java.hidden(40))
        assertFalse(java.hidden(60))
        assertEquals(1.0, opacity(60))

        // Longer than it would have waited for the script
        rig.advance(Hides.KEPT_WINDOW_MS - 1)
        assertTrue(java.hidden(40))

        // The core closes the window that the script answered
        rig.core { delete(40, 41, 42, 43) }
        assertEquals(0, rig.screens.hiddenViews)
        rig.advance(60_000)
        assertEquals(emptyList(), java.problems)
    }

    @Test
    fun `a window that a script keeps hidden shows after a while when Phoenix leaves it there`() {
        hide(rule("alert-scroll:delete-message*", "window", hold = 1000))
        question()
        rig.advance(500)

        assertTrue(rig.screens.decide(42, show = false))
        rig.advance()
        rig.advance(Hides.KEPT_WINDOW_MS - 1)
        assertTrue(java.hidden(40))
        assertEquals(0.0, opacity(40))

        // Nobody sees a hidden window, but it takes every touch. So it shows, and the user can answer it.
        rig.advance(2)
        assertFalse(java.hidden(40))
        assertEquals(1.0, opacity(40))
        assertEquals(0, rig.screens.hiddenViews)
    }

    @Test
    fun `a window never stays hidden without an end`() {
        // A rule for a window without a time gets the longest one
        hide(rule("alert-scroll:delete-message*", "window"))
        question()
        assertTrue(java.hidden(40))

        rig.advance(HideRule.MAX_HOLD_MS + 1)
        assertFalse(java.hidden(40))
        assertEquals(1.0, opacity(40))
    }

    @Test
    fun `a rule for a button never reaches the window around it`() {
        hide(rule("offer.close"))
        rig.core {
            create(40, "popover")
            create(41)
            named(42, "offer.close")
            children(41, 42)
            children(40, 41)
        }
        // The nameless view around the button goes, and the window stays
        assertTrue(java.hidden(41))
        assertFalse(java.hidden(40))
        assertNull(opacity(40))

        rig.advance(60_000)
        assertTrue(java.hidden(41))
    }

    @Test
    fun `a window that a rule names itself shows after a while too`() {
        hide(rule("offer.window", "view"))
        fun offer(window: Int) = rig.core {
            named(window, "offer.window", "modal")
            create(window + 1)
            children(window, window + 1)
        }
        offer(40)
        assertTrue(java.hidden(40))
        assertEquals(0.0, opacity(40))
        rig.advance(HideRule.MAX_HOLD_MS + 1)
        assertFalse(java.hidden(40))
        assertEquals(1.0, opacity(40))

        // A script can't keep it for good either
        offer(60)
        assertTrue(rig.screens.decide(60, show = false))
        rig.advance()
        rig.advance(Hides.KEPT_WINDOW_MS - 1)
        assertTrue(java.hidden(60))
        rig.advance(2)
        assertFalse(java.hidden(60))
        assertEquals(0, rig.screens.hiddenViews)

        // The user saw both, so the next rules leave them alone
        hide()
        hide(rule("offer.window"))
        assertFalse(java.hidden(40))
        assertFalse(java.hidden(60))
    }

    @Test
    fun `a window that a rule names is hidden itself, and no view around it`() {
        hide(rule("offer.window"))
        rig.core {
            create(50)
            named(40, "offer.window", "modal")
            children(50, 40)
        }
        assertTrue(java.hidden(40))
        assertFalse(java.hidden(50))

        // So it has an end like every hidden window
        rig.advance(HideRule.MAX_HOLD_MS + 1)
        assertFalse(java.hidden(40))
        assertEquals(1.0, opacity(40))
    }

    @Test
    fun `a window is as see-through as the core or a style made it when it shows again`() {
        hide(rule("message.actions.root", "window", hold = 1000))
        rig.core {
            create(40, "sheet", "opacity" to WireValue.F64(0.8))
            named(41, "message.actions.root")
            children(40, 41)
            create(50, "sheet", "opacity" to WireValue.F64(0.8))
            named(51, "message.actions.root")
            children(50, 51)
        }
        rig.hidden.opacities[50] = WireValue.F64(0.5)

        // The core changes it while the window is hidden
        rig.core { update(40, "opacity" to WireValue.F64(0.9)) }
        assertEquals(0.0, opacity(40))
        assertEquals(0.0, opacity(50))

        rig.advance(1001)
        assertEquals(0.9, opacity(40))
        assertEquals(0.5, opacity(50))

        // A core that leaves it to Phoenix again
        rig.core {
            create(60, "sheet", "opacity" to WireValue.F64(0.8))
            named(61, "message.actions.root")
            children(60, 61)
            update(60, "opacity" to WireValue.Null)
        }
        assertEquals(0.0, opacity(60))
        rig.advance(1001)
        assertEquals(1.0, opacity(60))
    }

    @Test
    fun `a view that is no window stays hidden for as long as a script keeps it`() {
        hide(rule("composer.gift", "view", hold = 1000))
        rig.chat()
        assertTrue(java.hidden(GIFT))

        assertTrue(rig.screens.decide(GIFT, show = false))
        rig.advance()
        rig.advance(60_000)

        assertTrue(java.hidden(GIFT))
    }

    @Test
    fun `a view that was on screen before a rule with a time came isn't hidden`() {
        question()
        hide(rule("alert-scroll:delete-message*", "window", hold = 1000))

        assertFalse(java.hidden(40))
        assertEquals(0, rig.screens.hiddenViews)

        // The next one is
        question(60)
        assertTrue(java.hidden(60))
    }

    @Test
    fun `the longest time that a view waits is three seconds`() {
        hide(rule("alert-scroll:delete-message*", "window", hold = 60_000))
        question()

        rig.advance(HideRule.MAX_HOLD_MS + 1)
        assertFalse(java.hidden(40))
    }

    @Test
    fun `other rules take the place of the ones before`() {
        rig.chat()
        hide(rule("composer.gift", "view"), rule("composer.plus", "view"))
        assertTrue(java.hidden(GIFT))
        assertTrue(java.hidden(PLUS))

        hide(rule("composer.plus", "view"), rule("composer.send", "view"))
        assertFalse(java.hidden(GIFT))
        assertTrue(java.hidden(PLUS))
        assertTrue(java.hidden(SEND))

        assertEquals(0, hide())
        assertEquals(emptyList(), listOf(PLUS, BOX, GIFT, SEND).filter { java.hidden(it) })
    }

    @Test
    fun `when the core starts anew, the rules hide the views that come`() {
        rig.chat()
        hide(rule("composer.gift", "view"))

        rig.core {
            root(0)
            create(ROOT)
            named(70, "composer.gift")
            children(ROOT, 70)
            root(ROOT)
        }

        assertTrue(java.hidden(70))
        assertEquals(1, rig.screens.hiddenViews)
    }

    @Test
    fun `a hidden view that goes needs nothing more`() {
        rig.chat()
        hide(rule("composer.gift", "view"))

        rig.core {
            edit(BAR, PLUS, BOX, SEND)
            delete(GIFT)
        }
        assertEquals(0, rig.screens.hiddenViews)

        // A view that loses the name shows again
        hide(rule("composer.plus", "view"))
        assertTrue(java.hidden(PLUS))
        rig.core { rename(PLUS, "composer.attach") }
        assertFalse(java.hidden(PLUS))

        val bytes = rig.core.batch { update(BOX, "hidden" to WireValue.Bool(false)) }
        assertNull(rig.screens.read(bytes, bytes.size))
    }

    @Test
    fun `everything shows again after a failure, and when the JS engine stops`() {
        rig.chat()
        hide(rule("composer.gift", "view"))
        rig.screens.failed(IllegalStateException())
        rig.advance()
        assertFalse(java.hidden(GIFT))
        assertEquals(0, rig.screens.hide(listOf(rule("composer.gift", "view"))))

        val other = ScreensRig()
        other.chat()
        other.screens.hide(listOf(rule("composer.gift", "view")))
        other.advance()
        assertTrue(other.java.hidden(GIFT))
        other.screens.host!!.send(other.screens.jsStopped())
        assertFalse(other.java.hidden(GIFT))
        assertEquals(emptyList(), other.java.rejected)
    }

    @Test
    fun `reads rules and leaves out what is none`() {
        val rules = HideRule.parse(
            listOf(
                mapOf("n" to "a.b", "r" to "view"),
                mapOf("n" to "a.c*", "r" to "window", "h" to 500.0),
                mapOf("n" to "a.d"),
                // The same rule again, and what is no rule
                mapOf("n" to "a.d"),
                mapOf("n" to "*"),
                mapOf("n" to "a*b*"),
                mapOf("n" to ""),
                mapOf("r" to "view"),
                "a.e",
                null,
            ),
        )

        assertEquals(3, rules.size)
        assertEquals(listOf("a.b", "a.c*", "a.d"), rules.map { it.pattern.toString() })
        assertEquals(listOf(HideRule.Reach.VIEW, HideRule.Reach.WINDOW, HideRule.Reach.WRAPPERS), rules.map { it.reach })
        assertEquals(listOf(0L, 500L, 0L), rules.map { it.holdMs })
        // A window always has a time after which it shows
        assertEquals(listOf(HideRule.MAX_HOLD_MS, 0L), HideRule.parse(listOf(mapOf("n" to "w", "r" to "window"), mapOf("n" to "v", "r" to "wrappers", "h" to 0.0))).map { it.holdMs })
        assertTrue(rules[1].pattern.matches("a.c.anything"))
        assertFalse(rules[1].pattern.matches("a.b"))
        assertEquals(emptyList(), HideRule.parse("no list"))
        assertEquals(HideRule.MAX_RULES, HideRule.parse(List(500) { mapOf("n" to "name.$it") }).size)
    }
}
