// Which view carries the hiding for a named one, [Hides.rootOf], comes from Sunbird
// (https://github.com/sunbird-tools/sunbird, crates/runtime-mobile/src/patches/hidden.rs and delete_confirm.rs),
// Copyright (C) 2026 Sunbird contributors, licensed under the EUPL-1.2. Duskcord distributes it under the GPL-3.0,
// as the compatibility clause of the EUPL-1.2 allows.

package app.duskcord.xposed.phoenix.screens

import app.duskcord.xposed.phoenix.HiddenViews
import app.duskcord.xposed.phoenix.ui.Prop
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.wire.WireValue

/**
 * Hides views of Phoenix's own screens for Duskcord's scripts, such as a button that a plugin takes out of the
 * message box.
 *
 * A rule names the views. The view that gets hidden can be one around the named one, see [HideRule.Reach]. The
 * hiding comes in the same batch that brings the view, so the user never sees it. When the core sets the hiding of
 * such a view itself, Duskcord's goes on top again. When no rule holds for a view anymore, it gets back what the
 * core gave it last, or what a style sheet makes of it, see [HiddenViews].
 *
 * A window never stays hidden without an end, whatever rule it is hidden for. Nobody sees a hidden window, but it
 * still takes every touch.
 *
 * Nothing here is safe for threads. `PhoenixScreens` holds one lock around every use.
 */
internal class Hides(private val tree: CoreTree, table: PropTable, private val shared: HiddenViews, private val clock: () -> Long) {
    private val hiddenKey = table.keyOrNull("hidden")
    private val opacityKey = table.keyOrNull("opacity")
    private val scrimKey = table.keyOrNull("scrimOpacity")

    /** A view that a rule names, and the view that is hidden for it. [until] is when it shows by itself, or 0. */
    private class Target(val rule: HideRule, var root: Int?, var until: Long) {
        /** A script said that the view stays hidden for as long as the rule stands. */
        var kept = false
    }

    private var rules: List<HideRule> = emptyList()
    private val targets = HashMap<Int, Target>()

    /** The hidden views, each with how many named views it is hidden for. */
    private val roots = HashMap<Int, Int>()

    /** The hidden views that are whole windows, which also need to be see-through. */
    private val windows = HashSet<Int>()

    /** Named views that showed after a script let them, or after their time ran out. No rule hides them again. */
    private val let = HashSet<Int>()

    /** Whether Phoenix has the prop that hides a view. */
    val works: Boolean get() = hiddenKey != null

    /** Whether a rule stands, so the tree has to tell every name. */
    val hasRules: Boolean get() = rules.isNotEmpty()

    /** How many views are hidden. */
    val hidden: Int get() = roots.size

    /** Whether the tree has to tell when the core sets the hiding of the view [id]. */
    fun tracks(id: Int): Boolean = roots.containsKey(id)

    /** The earliest time at which a hidden view shows by itself, or null. */
    val nextExpiry: Long?
        get() = targets.values.filter { it.until != 0L && !it.kept }.minOfOrNull { it.until }

    /** The scripts gave other rules. Returns the ops that bring the views on screen up to them. */
    fun setRules(next: List<HideRule>): List<UiOp> {
        if (hiddenKey == null) return emptyList()
        rules = next
        val out = ArrayList<UiOp>()
        val before = HashMap(roots)

        val matched = HashMap<Int, HideRule>()
        if (next.isNotEmpty()) {
            for ((id, name) in tree.named { name -> next.any { it.pattern.matches(name) } }) {
                matched[id] = next.first { it.pattern.matches(name) }
            }
        }
        // A view under a rule that is gone shows now
        targets.entries.retainAll { (id, target) -> matched[id] == target.rule }
        let.retainAll(matched.keys)
        for ((id, rule) in matched) {
            if (id in targets || id in let) continue
            // A view that waits for a script comes hidden, and so does a window. One that is on screen already was
            // seen, so it stays.
            val seen = rule.holdMs > 0 || rootOf(id, rule.reach)?.let(::isWindow) == true
            if (seen) let += id else targets[id] = Target(rule, null, 0)
        }
        reroot()
        diff(before, out)
        return out
    }

    private fun until(rule: HideRule) = if (rule.holdMs > 0) clock() + rule.holdMs else 0L

    /** Phoenix's core started its views anew, and Phoenix dropped every view. The rules stay for the views that come. */
    fun reset() {
        targets.clear()
        roots.clear()
        shared.byScripts.clear()
        windows.clear()
        let.clear()
    }

    /** Looks at what a batch of the core changed. Returns the ops that go behind the batch. */
    fun settle(changes: TreeChanges): List<UiOp> {
        if (hiddenKey == null) return emptyList()
        if (rules.isEmpty() && targets.isEmpty()) return emptyList()

        val out = ArrayList<UiOp>()
        val before = HashMap(roots)
        var changed = false
        for (change in changes.named) {
            if (change.before != null) {
                changed = targets.remove(change.id) != null || changed
                let -= change.id
            }
            val name = change.after ?: continue
            val rule = rules.firstOrNull { it.pattern.matches(name) } ?: continue
            targets[change.id] = Target(rule, null, until(rule))
            changed = true
        }
        if (changed || (changes.structure && targets.isNotEmpty())) reroot()
        diff(before, out)

        // The core's own value is on the view now, so Duskcord's goes on top again
        for (id in changes.hidden) {
            if (id in roots && id in before && tree[id] != null) out += hide(id)
        }
        return out
    }

    /** The views whose time ran out show. Returns the ops for it. */
    fun expire(now: Long = clock()): List<UiOp> {
        val due = targets.filter { (_, target) -> target.until != 0L && !target.kept && target.until <= now }.keys
        if (due.isEmpty()) return emptyList()
        return release(due)
    }

    /**
     * A script decided about the named view [id] that waited hidden for it: with [show] it shows now, else it stays
     * hidden for as long as its rule stands.
     *
     * A window is the exception. A script keeps one hidden after it pressed a button of it, and Phoenix takes the
     * window away then. A window that is still there after [KEPT_WINDOW_MS] shows, so the user is never left behind a
     * window that can't be seen.
     */
    fun decide(id: Int, show: Boolean): List<UiOp> {
        val target = targets[id] ?: return emptyList()
        if (!show) {
            if (target.root?.let(::isWindow) == true) target.until = clock() + KEPT_WINDOW_MS else target.kept = true
            return emptyList()
        }
        return release(listOf(id))
    }

    private fun release(ids: Collection<Int>): List<UiOp> {
        val before = HashMap(roots)
        for (id in ids.toList()) {
            if (targets.remove(id) != null) let += id
        }
        reroot()
        return ArrayList<UiOp>().also { diff(before, it) }
    }

    /** Every hidden view gets back what the core gave it. Nothing is hidden for scripts after it. */
    fun clear(): List<UiOp> {
        val before = HashMap(roots)
        rules = emptyList()
        targets.clear()
        let.clear()
        reroot()
        return ArrayList<UiOp>().also { diff(before, it) }
    }

    /** Works out anew which view is hidden for each named one. */
    private fun reroot() {
        roots.clear()
        val gone = ArrayList<Int>()
        val stillWindows = HashSet<Int>()
        for ((id, target) in targets) {
            if (tree[id] == null) {
                gone += id
                continue
            }
            val root = rootOf(id, target.rule.reach)
            target.root = root
            if (root == null) continue
            roots[root] = (roots[root] ?: 0) + 1
            if (!isWindow(root)) continue
            stillWindows += root
            if (target.until == 0L || target.kept) {
                target.kept = false
                target.until = clock() + HideRule.MAX_HOLD_MS
            }
        }
        gone.forEach(targets::remove)
        shared.byScripts.retainAll(roots.keys)
        shared.byScripts += roots.keys
        // A window that was hidden stays known as one until it shows again, see [diff]
        windows += stillWindows
    }

    private fun isWindow(id: Int) = tree[id]?.kind in HiddenViews.WINDOW_KINDS

    /** Writes the ops that bring Phoenix from the hidden views of [before] to the ones of now. */
    private fun diff(before: Map<Int, Int>, out: MutableList<UiOp>) {
        for (id in roots.keys) {
            if (id !in before) out += hide(id)
        }
        for (id in before.keys) {
            if (id in roots) continue
            val view = tree[id]
            val window = windows.remove(id)
            if (view == null) continue
            val props = ArrayList<Prop>(2)
            props += Prop(hiddenKey ?: continue, WireValue.Bool(shared.byStyles[id] ?: view.hidden))
            if (window && opacityKey != null) props += Prop(opacityKey, shared.opacities[id] ?: view.opacity ?: WireValue.F64(1.0))
            if (window && scrimKey != null && view.kind == SHEET) props += Prop(scrimKey, view.scrim ?: WireValue.Null)
            out += UiOp.Update(id, props)
        }
    }

    private fun hide(id: Int): UiOp {
        val props = ArrayList<Prop>(2)
        props += Prop(hiddenKey!!, WireValue.Bool(true))
        if (id in windows && opacityKey != null) props += Prop(opacityKey, WireValue.F64(0.0))
        // A sheet makes the screen behind it darker by itself
        if (id in windows && scrimKey != null && tree[id]?.kind == SHEET) props += Prop(scrimKey, WireValue.F64(0.0))
        return UiOp.Update(id, props)
    }

    /**
     * The view that is hidden for the named view [id]. Null if a window is asked for and the view is in none. A window
     * is never hidden by a view around it, as only a hidden window gets an end.
     */
    private fun rootOf(id: Int, reach: HideRule.Reach): Int? = when (reach) {
        HideRule.Reach.VIEW -> id
        HideRule.Reach.WRAPPERS -> {
            var root = id
            for (step in 0 until if (isWindow(id)) 0 else MAX_WRAPPERS) {
                val parent = tree[root]?.parent ?: break
                val above = tree[parent] ?: break
                if (above.name != null || above.children.size != 1 || isWindow(parent)) break
                root = parent
            }
            root
        }

        // The view itself can be the window, or it sits in one
        HideRule.Reach.WINDOW ->
            if (isWindow(id)) id else tree.findUp(id, MAX_WINDOW_STEPS) { it.kind in HiddenViews.WINDOW_KINDS }
    }

    companion object {
        /** How many nameless views around a named one are hidden with it. */
        private const val MAX_WRAPPERS = 4

        /** How far up the window of a view is looked for. */
        private const val MAX_WINDOW_STEPS = 40

        private const val SHEET = "sheet"

        /**
         * How long a window stays hidden after a script kept it so. Phoenix takes a question away as soon as one of
         * its buttons was pressed, so this only passes when the press didn't do that.
         */
        const val KEPT_WINDOW_MS = 4000L
    }
}
