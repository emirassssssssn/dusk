// How this file puts views among the children of Phoenix's own views comes from Sunbird
// (https://github.com/sunbird-tools/sunbird, crates/runtime-mobile/src/patches), Copyright (C) 2026 Sunbird
// contributors, licensed under the EUPL-1.2. Duskcord distributes it under the GPL-3.0, as the compatibility clause
// of the EUPL-1.2 allows.

package app.duskcord.xposed.phoenix.screens

import app.duskcord.xposed.phoenix.HiddenViews
import app.duskcord.xposed.phoenix.js.GraftPlace
import app.duskcord.xposed.phoenix.js.JsBatch
import app.duskcord.xposed.phoenix.js.JsOp
import app.duskcord.xposed.phoenix.js.JsProps
import app.duskcord.xposed.phoenix.js.JsSurface
import app.duskcord.xposed.phoenix.js.JsView
import app.duskcord.xposed.phoenix.js.JsViews
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.ui.UiOp

/** Views that JS drew for a spot among the views of one of Phoenix's own screens. */
internal class Graft(val surface: JsSurface) {
    /** Where JS wants the views. Null until JS said. */
    var place: GraftPlace? = null

    /** Which time of the core's views JS meant with [place], see `PhoenixScreens`. */
    var epoch = 0

    /** The names that the parent and the view beside the graft had when it was placed. Another name is another view. */
    var parentName: String? = null
    var anchorName: String? = null

    /** The id that Phoenix knows each view of the surface by. Empty while Phoenix has none of them. */
    val shown = HashMap<Int, Int>()

    /** The views of JS that are windows, such as a sheet. */
    val windows = HashSet<Int>()

    /** Whether Phoenix has the views, with the ones on top among the children of the parent. */
    var placed = false

    /** Phoenix can't show the graft where it was. JS was told, and ends the surface when it gets to it. */
    var retired = false

    /** The views on top, by the ids that Phoenix knows them by. */
    fun roots(): IntArray {
        val roots = surface.roots
        val out = IntArray(roots.size)
        var count = 0
        for (root in roots) shown[root]?.let { out[count++] = it }
        return if (count == out.size) out else out.copyOf(count)
    }
}

/**
 * The grafts: views of Duskcord's scripts among the children of Phoenix's own views.
 *
 * Phoenix's Java side keeps the children of every view, and the core changes them with small edits of that list. A
 * view that has a graft has other children than the core thinks. So every op of the core that changes the children of
 * such a view is replaced by one that names all children, the core's and the graft's, see [merged].
 *
 * A graft leaves when the view it hangs in is taken away or gets another name, and when the view it stands beside
 * goes. Phoenix deletes only the views it is told about, so the views of a graft are deleted here.
 *
 * Phoenix takes a delete as one view with everything inside it: only the first view that the op names leaves its
 * place on screen. So the views of a graft leave as one op for each view on top, see [groups].
 *
 * Nothing here is safe for threads. `PhoenixScreens` holds one lock around every use.
 */
internal class Grafts(
    private val tree: CoreTree,
    private val ids: JsViews,
    table: PropTable,
    /** Whether something else of Duskcord keeps the children of this view, so no graft may hang in it. */
    private val reserved: (Int) -> Boolean,
) {
    private val jsProps = JsProps(table)
    private val grafts = LinkedHashMap<Int, Graft>()

    /** The grafts that are placed, by their parent, in the order they were placed. */
    private val byParent = HashMap<Int, ArrayList<Graft>>()

    /** The grafts that are placed, by the view they stand beside or are tied to. */
    private val byAnchor = HashMap<Int, ArrayList<Graft>>()

    /** The view of JS behind each id that Phoenix has. */
    private val jsViewOf = HashMap<Int, Int>()

    /** Prop names that Phoenix lacks, so the views of scripts go without them. */
    val missingProps: Set<String> get() = jsProps.missing

    /** How many grafts Phoenix shows. */
    val placed: Int get() = byParent.values.sumOf { it.size }

    /** How many views of grafts Phoenix has. */
    val views: Int get() = jsViewOf.size

    val isEmpty: Boolean get() = grafts.isEmpty()

    /** The view of JS that Phoenix knows as [id], if it is one of a graft. */
    fun jsView(id: Int): Int? = jsViewOf[id]

    /** Whether the view [id] of the core has a graft among its children. */
    fun isParent(id: Int): Boolean = byParent.containsKey(id)

    /** Whether a graft hangs in the view [id] of the core or is tied to it, so the tree has to tell what becomes of it. */
    fun tracks(id: Int): Boolean = byParent.containsKey(id) || byAnchor.containsKey(id)

    /** The children that the core gave each view with a graft, as they are now. */
    fun parentLists(): Map<Int, IntArray> = byParent.keys.associateWith { tree[it]?.children ?: CoreTree.EMPTY }

    // region What JS draws

    /**
     * Views that JS drew or changed in a graft. Returns the ops that show the change. [gone] gets the surface if
     * Phoenix can't show it. [epoch] counts the times that Phoenix's core started its views anew: a place that JS
     * chose at an earlier time means nothing now.
     */
    fun batch(batch: JsBatch, epoch: Int, gone: (Int) -> Unit): List<UiOp> {
        val graft = grafts.getOrPut(batch.surface) { Graft(JsSurface(batch.surface, page = false)) }
        val surface = graft.surface
        val out = ArrayList<UiOp>()
        val deleted = ArrayList<Int>()
        val shown = graft.shown.takeIf { graft.placed }
        var newRoots = false

        for (op in batch.ops) {
            // Before the op, as it may take away the view that it names
            val kind = (op as? JsOp.Update)?.let { surface.views[it.id]?.kind }
            ids.apply(surface, op)
            if (op is JsOp.Roots) newRoots = true
            if (op is JsOp.Create && op.kind in HiddenViews.WINDOW_KINDS) graft.windows += op.id
            if (op is JsOp.Delete) graft.windows -= op.id
            if (shown == null) continue
            when (op) {
                is JsOp.Create -> {
                    // JS never makes a view twice. If it did, Phoenix would keep the first one forever.
                    shown[op.id]?.let { old ->
                        jsViewOf -= old
                        deleted += old
                    }
                    out += UiOp.Create(show(graft, op.id), jsProps.kind(op.kind), jsProps.create(op.kind, op.props))
                }

                is JsOp.Update -> {
                    val id = shown[op.id]
                    if (id != null && kind != null) out += UiOp.Update(id, jsProps.update(kind, op.props))
                }

                is JsOp.Children -> shown[op.id]?.let { id -> out += UiOp.Children(id, known(shown, op.ids)) }
                is JsOp.Delete -> shown.remove(op.id)?.let { id ->
                    jsViewOf -= id
                    deleted += id
                    // JS names the views on top anew when one goes. If it doesn't, the parent still gets its list.
                    if (op.id in surface.roots) newRoots = true
                }

                is JsOp.Roots -> Unit
                is JsOp.Scroll -> shown[op.id]?.let { id -> out += UiOp.Scroll(id, jsProps.record(op.target)) }
                is JsOp.Focus -> {
                    // Only from and to a view of the graft. What has the focus on Phoenix's screen is not its business.
                    val id = op.id?.let(shown::get)
                    if (op.id == null || id != null) out += UiOp.Focus(id)
                }
            }
        }

        if (graft.retired) {
            // Nothing of it shows anymore. JS goes on drawing until it hears that the graft left.
            if (batch.closed) grafts.remove(surface.id)
            return emptyList()
        }
        if (batch.closed) {
            // First out of the parent, then away
            out += close(graft)
            deleted.mapTo(out) { UiOp.Delete(intArrayOf(it)) }
            return out
        }

        val wanted = batch.place ?: graft.place
        if (batch.place != null) graft.epoch = batch.epoch
        when {
            wanted == null -> Unit
            !surface.hasRoots -> {
                // Nothing to show yet, or nothing anymore
                if (graft.placed) out += unplace(graft)
                graft.place = wanted
            }

            !graft.placed || wanted != graft.place -> {
                if (graft.epoch != epoch || !place(graft, wanted, out)) {
                    // Phoenix has no such place, or not anymore. What it has of the graft leaves.
                    out += unplace(graft)
                    graft.retired = true
                    gone(surface.id)
                }
            }

            newRoots -> out += UiOp.Children(wanted.parent, merged(wanted.parent))
        }
        // Each in an op of its own: Phoenix takes only the first view of a delete out of the view that shows it
        deleted.mapTo(out) { UiOp.Delete(intArrayOf(it)) }
        return out
    }

    /**
     * Puts [graft] at [place]. Adds the ops to [out] and returns true, or returns false if the place is none that
     * Phoenix has.
     */
    private fun place(graft: Graft, place: GraftPlace, out: MutableList<UiOp>): Boolean {
        if (!fits(place)) return false
        val from = graft.place?.parent?.takeIf { graft.placed }
        if (graft.placed) unregister(graft) else out += draw(graft)

        graft.place = place
        graft.parentName = tree[place.parent]?.name
        graft.anchorName = if (tied(place)) tree[place.anchor]?.name else null
        graft.placed = true
        byParent.getOrPut(place.parent) { ArrayList() } += graft
        if (tied(place)) byAnchor.getOrPut(place.anchor) { ArrayList() } += graft

        // The parent it left gets its children without the graft first
        if (from != null && from != place.parent && tree[from] != null) out += UiOp.Children(from, merged(from))
        out += UiOp.Children(place.parent, merged(place.parent))
        return true
    }

    /** Whether the place names a child of the parent that the graft depends on. */
    private fun tied(place: GraftPlace) = place.anchor != NO_ANCHOR

    private fun beside(place: GraftPlace) = place.side == GraftPlace.Side.BEFORE || place.side == GraftPlace.Side.AFTER

    /**
     * Whether Phoenix has the place: a view of its core to hang in, with the name that JS saw, and the child that the
     * place names in it.
     */
    private fun fits(place: GraftPlace): Boolean {
        val parent = tree[place.parent] ?: return false
        if (!hosts(place.parent, parent)) return false
        if (place.parentName != null && parent.name != place.parentName) return false
        if (!tied(place)) return !beside(place)
        val anchor = tree[place.anchor] ?: return false
        if (place.anchorName != null && anchor.name != place.anchorName) return false
        return anchor.parent == place.parent && tree.holds(place.parent, place.anchor)
    }

    /**
     * Whether a graft can hang in this view of the core. Only in a view that can hold others: one of [CONTAINERS], or
     * one in which the core has some. Not in a navigator or in what Duskcord's own section keeps, and not in a list
     * that only holds the rows on screen, as the core counts its children.
     */
    private fun hosts(id: Int, view: CoreView) =
        (view.kind in CONTAINERS || view.children.isNotEmpty()) && view.kind != NAVIGATOR && !view.windowed && !reserved(id)

    /** Gives the view [view] of JS an id for Phoenix. */
    private fun show(graft: Graft, view: Int): Int {
        val id = ids.takeId()
        graft.shown[view] = id
        jsViewOf[id] = view
        return id
    }

    /** The ids that Phoenix knows [views] by, without the ones it doesn't have. */
    private fun known(shown: Map<Int, Int>, views: IntArray): IntArray {
        val out = IntArray(views.size)
        var count = 0
        for (view in views) shown[view]?.let { out[count++] = it }
        return if (count == views.size) out else out.copyOf(count)
    }

    /** The ops that create the views of [graft], each after the views inside it. */
    private fun draw(graft: Graft): List<UiOp> {
        val surface = graft.surface
        val ops = ArrayList<UiOp>()
        val reached = surface.inOrder()
        val reachedIds = reached.mapTo(HashSet()) { it.id }
        // Views that hang nowhere yet. JS may still name them, so Phoenix has to know them.
        val loose = surface.views.values.filter { it.id !in reachedIds }
        for (view in loose) show(graft, view.id)
        for (view in reached) show(graft, view.id)

        fun create(view: JsView) {
            ops += UiOp.Create(graft.shown.getValue(view.id), jsProps.kind(view.kind), jsProps.create(view.kind, view.props))
        }

        fun children(view: JsView) {
            if (view.children.isNotEmpty()) ops += UiOp.Children(graft.shown.getValue(view.id), known(graft.shown, view.children))
        }
        loose.forEach(::create)
        for (view in reached) {
            create(view)
            children(view)
        }
        loose.forEach(::children)
        return ops
    }

    /** Takes [graft] out of its parent, if it is in one, and its views out of Phoenix. */
    private fun unplace(graft: Graft): List<UiOp> {
        val parent = graft.place?.parent?.takeIf { graft.placed }
        val left = forgetViews(graft)
        if (graft.placed) unregister(graft)
        graft.placed = false
        val ops = ArrayList<UiOp>()
        if (parent != null && tree[parent] != null) ops += UiOp.Children(parent, merged(parent))
        left.mapTo(ops) { UiOp.Delete(it) }
        return ops
    }

    /** JS ended the surface. It deleted its views before, so only what it left goes here. */
    private fun close(graft: Graft): List<UiOp> {
        val ops = unplace(graft)
        grafts.remove(graft.surface.id)
        return ops
    }

    private fun unregister(graft: Graft) {
        val place = graft.place ?: return
        byParent[place.parent]?.let { list ->
            list.remove(graft)
            if (list.isEmpty()) byParent.remove(place.parent)
        }
        byAnchor[place.anchor]?.let { list ->
            list.remove(graft)
            if (list.isEmpty()) byAnchor.remove(place.anchor)
        }
    }

    /**
     * Phoenix has the views of [graft] no more, or is about to lose them. Returns the ids it knew them by, as
     * [groups].
     */
    private fun forgetViews(graft: Graft): List<IntArray> {
        val left = groups(graft)
        graft.shown.values.forEach(jsViewOf::remove)
        graft.shown.clear()
        return left
    }

    /**
     * The views that Phoenix has of [graft], as it wants them deleted: one list for each view on top, which starts
     * with that view and goes on with every view inside it, and one list of the views that hang nowhere.
     */
    private fun groups(graft: Graft): List<IntArray> {
        val shown = graft.shown
        if (shown.isEmpty()) return emptyList()
        val surface = graft.surface
        val out = ArrayList<IntArray>()
        val seen = HashSet<Int>()

        fun collect(view: Int, into: ArrayList<Int>, depth: Int) {
            val id = shown[view] ?: return
            if (depth > MAX_DEPTH || !seen.add(view)) return
            into += id
            surface.views[view]?.children?.forEach { collect(it, into, depth + 1) }
        }
        for (root in surface.roots) {
            val group = ArrayList<Int>()
            collect(root, group, 0)
            if (group.isNotEmpty()) out += group.toIntArray()
        }
        val loose = shown.filterKeys { it !in seen }.values
        if (loose.isNotEmpty()) out += loose.toIntArray()
        return out
    }

    /** [graft] can't show where it was. Returns the views that have to leave Phoenix, as [groups]. */
    private fun retire(graft: Graft): List<IntArray> {
        val left = forgetViews(graft)
        unregister(graft)
        graft.placed = false
        graft.retired = true
        return left
    }

    // endregion

    // region What the core changes

    /**
     * The children of the view [parent] as Phoenix gets them: the ones of the core, which are [core], with the views
     * of the grafts at their places. A graft whose neighbor isn't in the list goes to the end.
     */
    fun merged(parent: Int, core: IntArray = tree[parent]?.children ?: CoreTree.EMPTY): IntArray {
        val list = byParent[parent]
        if (list.isNullOrEmpty()) return core

        val start = ArrayList<Int>()
        val end = ArrayList<Int>()
        // The views that go in front of the child at each place
        var before: HashMap<Int, ArrayList<Int>>? = null
        for (graft in list) {
            val place = graft.place ?: continue
            val roots = graft.roots()
            if (roots.isEmpty()) continue
            val at = when (place.side) {
                GraftPlace.Side.START -> -1
                GraftPlace.Side.END -> core.size
                GraftPlace.Side.BEFORE -> core.indexOf(place.anchor).let { if (it < 0) core.size else it }
                GraftPlace.Side.AFTER -> core.indexOf(place.anchor).let { if (it < 0) core.size else it + 1 }
            }
            val into = when {
                at < 0 -> start
                at >= core.size -> end
                else -> (before ?: HashMap<Int, ArrayList<Int>>().also { before = it }).getOrPut(at) { ArrayList() }
            }
            for (root in roots) into += root
        }

        val out = ArrayList<Int>(core.size + start.size + end.size + 8)
        out += start
        for ((index, child) in core.withIndex()) {
            before?.get(index)?.let { out += it }
            out += child
        }
        out += end
        return out.toIntArray()
    }

    /** What a batch of the core did to the grafts. The views to delete come as [groups]. */
    class Settled(
        /** Views of grafts that leave while their parent stays. */
        val deleteNow: List<IntArray>,
        /** Views of grafts whose parent the core took away. They go a little later, as the parent may still fade out. */
        val deleteLater: List<IntArray>,
        /** Views of the core that lost a graft and still are there. Phoenix has to get their children anew. */
        val parents: Set<Int>,
        /** The surfaces that left. JS has to end them. */
        val gone: List<Int>,
    )

    /** Phoenix's core started its views anew, and Phoenix dropped every view. Returns the surfaces that JS has to end. */
    fun reset(): List<Int> {
        val gone = grafts.values.filter { !it.retired }.map { it.surface.id }
        for (graft in grafts.values) {
            graft.shown.clear()
            graft.placed = false
            graft.retired = true
        }
        byParent.clear()
        byAnchor.clear()
        jsViewOf.clear()
        return gone
    }

    /** Looks at what a batch of the core changed, and takes away the grafts that lost their place. */
    fun settle(changes: TreeChanges): Settled {
        if (byParent.isEmpty()) return NOTHING

        val touched = LinkedHashSet<Graft>()
        fun touch(id: Int) {
            byParent[id]?.let(touched::addAll)
            byAnchor[id]?.let(touched::addAll)
        }
        changes.deleted.forEach(::touch)
        for (change in changes.named) touch(change.id)
        for (op in changes.childOps) touch(op.parent)
        if (touched.isEmpty()) return NOTHING

        val now = ArrayList<IntArray>()
        val later = ArrayList<IntArray>()
        val parents = LinkedHashSet<Int>()
        val gone = ArrayList<Int>()
        for (graft in touched) {
            val place = graft.place ?: continue
            val parent = tree[place.parent]
            if (parent != null && parent.name == graft.parentName && hosts(place.parent, parent) && anchorStays(graft, place)) continue

            val left = retire(graft)
            gone += graft.surface.id
            if (parent == null) {
                later += left
            } else {
                now += left
                parents += place.parent
            }
        }
        return Settled(now, later, parents, gone)
    }

    /** Whether the child that [graft] is tied to is still there, under the same name, in the same parent. */
    private fun anchorStays(graft: Graft, place: GraftPlace): Boolean {
        if (!tied(place)) return true
        val anchor = tree[place.anchor] ?: return false
        return anchor.name == graft.anchorName && anchor.parent == place.parent && tree.holds(place.parent, place.anchor)
    }

    // endregion

    // region Leaving

    /** JS stopped. Every graft leaves Phoenix. */
    fun clear(): List<UiOp> {
        val ops = retreat(parentLists())
        grafts.clear()
        return ops
    }

    /**
     * The ops that take every graft out of Phoenix: each parent gets the children that the core gave it, which are
     * [lists], and the views of the grafts are deleted. The grafts count as gone, and JS isn't told.
     */
    fun retreat(lists: Map<Int, IntArray>): List<UiOp> {
        val ops = ArrayList<UiOp>()
        for ((parent, list) in lists) ops += UiOp.Children(parent, list)
        for (graft in grafts.values) {
            groups(graft).mapTo(ops) { UiOp.Delete(it) }
            graft.shown.clear()
            graft.placed = false
            graft.retired = true
        }
        byParent.clear()
        byAnchor.clear()
        jsViewOf.clear()
        return ops
    }

    /** The surfaces that JS still draws into. */
    fun surfaces(): List<Int> = grafts.keys.toList()

    /** The windows that are open in grafts, the one on top last. */
    fun windows(): List<BackTarget> {
        if (grafts.values.none { it.placed && it.windows.isNotEmpty() }) return emptyList()

        val out = ArrayList<BackTarget>()
        for (graft in grafts.values) {
            if (!graft.placed || graft.windows.isEmpty()) continue
            for (view in graft.surface.inOrder()) {
                if (view.id in graft.windows) graft.shown[view.id]?.let { out += BackTarget(it, view.kind) }
            }
        }
        // A window comes after the ones that were open before it
        out.sortBy { it.id }
        return out
    }

    // endregion

    companion object {
        private const val NAVIGATOR = "navigator"

        /** The kinds of views that hold others. A text or a picture holds none. */
        private val CONTAINERS = setOf("view", "stack", "scroll", "hscroll", "flow", "list", "sheet", "modal", "popover")

        /** The id that stands for no view in a place. No view of the core has it: the core names it to start anew. */
        const val NO_ANCHOR = 0

        /** Deeper than any tree of views that a script draws. */
        private const val MAX_DEPTH = 400

        private val NOTHING = Settled(emptyList(), emptyList(), emptySet(), emptyList())
    }
}
