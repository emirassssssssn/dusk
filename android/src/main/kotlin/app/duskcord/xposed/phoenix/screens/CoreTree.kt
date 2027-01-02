// What this file keeps of Phoenix's views, and how it finds the navigator of the whole app, comes from Sunbird's crate
// phoenix_ui_mobile
// (https://github.com/sunbird-tools/sunbird, crates/ui-mobile/src/mirror.rs), Copyright (C) 2026 Sunbird
// contributors, licensed under the EUPL-1.2. Duskcord distributes it under the GPL-3.0, as the compatibility clause
// of the EUPL-1.2 allows.

package app.duskcord.xposed.phoenix.screens

import app.duskcord.xposed.phoenix.HiddenViews
import app.duskcord.xposed.phoenix.ui.NodeIds
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.WireException
import app.duskcord.xposed.phoenix.wire.WireReader
import app.duskcord.xposed.phoenix.wire.WireValue

/**
 * A view of Phoenix's core, as far as Duskcord keeps it for the screens: what kind of view it is, where it hangs and
 * the name that Discord's code gave it. Never a text that it shows.
 */
internal class CoreView(val kind: String) {
    var parent = CoreTree.NONE
    var children = CoreTree.EMPTY

    /** The name that Discord's code gave the view, such as `composer.gift` or `message.content:` with an id. */
    var name: String? = null

    /** For a list that only has the rows on screen: the place in the list of the first row it has. */
    var first = 0

    /** Whether the view is such a list. Its children are rows that the core counts, so nothing else may stand among them. */
    var windowed = false

    /** Whether the core hides the view. */
    var hidden = false

    /** Whether the view is a navigator that lays its pages over each other. None of them can go back. */
    var layered = false

    /** For a navigator: the place of the page that the core turned it to. */
    var index = 0

    /** For a list: the events that the core wants to hear of. */
    var events: List<WireValue> = emptyList()

    /** For a window: how dark the core makes the screen behind it. Null if the core leaves that to Phoenix. */
    var scrim: WireValue? = null

    /** For a window: how see-through the core makes it, as a plain number. */
    var opacity: WireValue? = null
}

/** A view has another name than before. Null stands for no name: a new view had none, a deleted one has none. */
internal class NameChange(val id: Int, val before: String?, val after: String?)

/** An op of the batch that gave the view [parent] other children, from [start] to [end], and the children it has then. */
internal class ChildOp(val parent: Int, val start: Int, val end: Int, val list: IntArray)

/**
 * The navigator of the whole app, [navigator], and the [pages] that the core counts on it, the lowest first. The core
 * took the ones in [gone] away and didn't send the list again yet. [index] is the place of the page that shows.
 */
internal class AppPages(val navigator: Int, val pages: IntArray, val gone: Set<Int>, val index: Int)

/** What one batch changed, as far as the screens follow it. */
internal class TreeChanges {
    /** The core started its views anew in this batch. Everything from before is gone, Duskcord's own views too. */
    var reset = false

    /** Whether a view came, left or got other children. */
    var structure = false

    val named = ArrayList<NameChange>()

    /** The followed views that the core took away. */
    val deleted = ArrayList<Int>()

    /** The followed views whose hiding the core set, or how see-through they are. */
    val hidden = LinkedHashSet<Int>()

    /** The followed lists whose events the core set. */
    val events = LinkedHashSet<Int>()

    /** The ops that gave followed views other children, in the order of the batch. */
    val childOps = ArrayList<ChildOp>()

    /** The message boxes that got another text from the core, with the text. */
    val texts = ArrayList<Pair<Int, String>>()

    /** The message boxes for which the core told a text that more can follow. See [CoreTree.settle]. */
    val doubts = ArrayList<Pair<Int, BoxTexts.Doubt>>()

    /** What the back button closes from this batch on, if the core said. */
    var back: UiOp.BackEntries? = null

    /** Views that the core took back after it had taken them away. The tree doesn't know them anymore. */
    var revived = 0

    fun clear() {
        reset = false
        structure = false
        named.clear()
        deleted.clear()
        hidden.clear()
        events.clear()
        childOps.clear()
        texts.clear()
        doubts.clear()
        back = null
        revived = 0
    }
}

/**
 * The views of Phoenix's core, as its batches describe them.
 *
 * The tree follows the same rules as Phoenix's Java side, which were read from Discord's own code:
 *
 * - The children of a view only change by an op that names that view. A view that is deleted stays in the list of
 *   its parent until the core sends that list again.
 * - The core names every view that it takes away.
 * - The op `root` with the id 0 starts everything anew. Phoenix drops every view then, also the ones of Duskcord.
 * - A view that the core takes back after it deleted it (`revive`) is not known here anymore, so Duskcord leaves it
 *   alone. Phoenix forgot the lists of its views by then, so no list with a view of Duskcord comes back with it.
 *
 * Nothing here is safe for threads. `PhoenixScreens` holds one lock around every use.
 */
internal class CoreTree(table: PropTable) {
    private val views = HashMap<Int, CoreView>()
    private val kinds = HashMap<String, String>()

    /** Views that a parent named before they came, with that parent. */
    private val awaited = HashMap<Int, Int>()

    private val texts = BoxTexts()

    private val nameKey = table.keyOrNull("accessibilityId")
    private val firstKey = table.keyOrNull("first")
    private val hiddenKey = table.keyOrNull("hidden")
    private val opacityKey = table.keyOrNull("opacity")
    private val scrimKey = table.keyOrNull("scrimOpacity")
    private val onKey = table.keyOrNull("on")
    private val transitionKey = table.keyOrNull("transition")
    private val indexKey = table.keyOrNull("index")
    private val valueKey = table.keyOrNull("value")
    private val forceValueKey = table.keyOrNull("forceValue")
    private val textKey = table.keyOrNull("text")
    private val countKey = table.keyOrNull("eventCount")

    /** Whether Phoenix names its views at all. Without names nothing can be found again. */
    val hasNames: Boolean get() = nameKey != null

    /**
     * Tells which views the owner follows. [TreeChanges] tells when one of them is deleted, gets another name, other
     * children or is hidden by the core.
     */
    var tracked: (Int) -> Boolean = { false }

    /** Whether [TreeChanges.named] gets every change of a name, and not only the ones of [tracked] views. */
    var wantNames = false

    /** The view on top of all others, or [NONE]. */
    var root = NONE
        private set

    val size: Int get() = views.size

    operator fun get(id: Int): CoreView? = views[id]

    /** The text of the message box [id], as far as the core's batches and the user's typing told. */
    fun textOf(id: Int): String? = texts[id]

    /** The user typed into the message box [id]. [count] is how often its text changed by then, if Phoenix told. */
    fun typed(id: Int, text: String, count: Long? = null) {
        if (views[id]?.name == COMPOSER) texts.typed(id, text, count)
    }

    /** Some time went by since [doubt]. Returns the text that the message box [id] holds since, if it is another one. */
    fun settle(id: Int, doubt: BoxTexts.Doubt): String? = if (texts.settle(id, doubt)) doubt.text else null

    /** Phoenix's Java side turned the navigator [id] to the page at [index] by itself, which comes with no batch. */
    fun turned(id: Int, index: Int) {
        views[id]?.takeIf { it.kind == NAVIGATOR }?.index = index
    }

    /** Forgets every view, as when a new core starts. */
    fun clear() {
        views.clear()
        awaited.clear()
        texts.clear()
        root = NONE
    }

    // region Reading a batch

    /**
     * Reads a batch of Phoenix's core, the first [length] bytes, and tells [changes] what it did. Throws
     * [WireException] for a batch that Duskcord can't read. The tree may hold a part of the batch then.
     */
    fun scan(bytes: ByteArray, length: Int, changes: TreeChanges) {
        val reader = WireReader(bytes, 0, length)
        val version = reader.u8()
        if (version != VERSION) throw WireException("UI batch version $version")

        while (!reader.atEnd) {
            val at = reader.pos
            when (val code = reader.u8()) {
                1 -> create(reader, changes)
                2 -> update(reader, changes)
                3 -> {
                    val id = reader.i32()
                    val ids = reader.ints()
                    children(id, ids, at, reader.pos, changes)
                }

                4 -> for (id in reader.ints()) delete(id, changes)
                5 -> {
                    val id = reader.i32()
                    if (id == 0) {
                        clear()
                        changes.clear()
                        changes.reset = true
                    } else {
                        root = id
                    }
                }

                6 -> if (reader.u8() != 0) reader.i32()
                7 -> {
                    reader.i32()
                    reader.skip()
                }

                8 -> Unit
                9 -> reader.take(reader.count(4) * 4)
                10 -> edits(reader, at, changes)
                11 -> {
                    reader.i32()
                    changes.revived++
                }

                12 -> {
                    reader.i32()
                    reader.take(reader.count(4) * 4)
                }

                13 -> changes.back = UiOps.backEntries(reader)
                else -> throw WireException("Unknown op $code at $at")
            }
        }
    }

    private fun create(reader: WireReader, changes: TreeChanges) {
        val id = reader.i32()
        val kind = reader.text(reader.u16()).let { name -> kinds.getOrPut(name) { name } }
        if (NodeIds.isOurs(id)) {
            skipProps(reader)
            return
        }
        if (views.size >= MAX_VIEWS) sweep()

        val view = CoreView(kind)
        val old = views[id]
        if (old != null) {
            // The core never makes a view twice. If it ever does, the new one hangs where the old one did.
            view.parent = old.parent
            forget(id, old, changes)
        } else {
            awaited.remove(id)?.let { view.parent = it }
        }
        views[id] = view
        changes.structure = true
        props(reader, id, view, changes)
    }

    private fun update(reader: WireReader, changes: TreeChanges) {
        val id = reader.i32()
        val view = views[id]
        if (view == null) skipProps(reader) else props(reader, id, view, changes)
    }

    /** The next value if it is a number. An animation, for one, only makes sense in its own batch, so it can't come back. */
    private fun number(reader: WireReader): WireValue? = reader.value().takeIf { it is WireValue.F64 || it is WireValue.I32 }

    /** Reads the props of a view: its name, and the few others that the screens need. Every other prop is passed over. */
    private fun props(reader: WireReader, id: Int, view: CoreView, changes: TreeChanges) {
        val before = view.name
        var text: String? = null
        var forced: WireValue? = null
        repeat(reader.u16()) {
            val key = reader.u16()
            when {
                key == nameKey -> view.name = (reader.value() as? WireValue.Str)?.value
                key == firstKey -> {
                    view.windowed = true
                    (reader.value() as? WireValue.I32)?.let { view.first = it.value }
                }

                key == hiddenKey -> {
                    view.hidden = (reader.value() as? WireValue.Bool)?.value == true
                    if (tracked(id)) changes.hidden += id
                }

                // A window that Duskcord hides is see-through too, so the owner hears when the core sets that
                key == opacityKey -> {
                    if (view.kind in HiddenViews.WINDOW_KINDS) view.opacity = number(reader) else reader.skip()
                    if (tracked(id)) changes.hidden += id
                }

                key == scrimKey && view.kind in HiddenViews.WINDOW_KINDS -> {
                    view.scrim = number(reader)
                    if (tracked(id)) changes.hidden += id
                }

                key == onKey && view.kind == LIST -> {
                    view.events = (reader.value() as? WireValue.Arr)?.items.orEmpty()
                    if (tracked(id)) changes.events += id
                }

                key == transitionKey -> view.layered = (reader.value() as? WireValue.Str)?.value == LAYERS
                key == indexKey && view.kind == NAVIGATOR -> (reader.value() as? WireValue.I32)?.let { view.index = it.value }

                key == valueKey -> (reader.value() as? WireValue.Str)?.let { text = it.value }
                key == forceValueKey -> forced = reader.value()

                else -> reader.skip()
            }
        }

        val after = view.name
        if (before != after && (wantNames || tracked(id))) changes.named += NameChange(id, before, after)
        // Only the message box. A text of any other view is dropped right here.
        if (after == COMPOSER) boxText(id, text, forced, changes) else if (before == COMPOSER) texts.remove(id)
    }

    /** The core set the text of the message box [id] with the prop `value`, or with `forceValue`, which goes before. */
    private fun boxText(id: Int, value: String?, forced: WireValue?, changes: TreeChanges) {
        val force = textKey?.let { (forced?.field(it) as? WireValue.Str)?.value }
        // Phoenix takes a count that is no number for 0
        val count = countKey?.let { forced?.field(it) }?.let { it.whole() ?: 0 }
        val isNew = when {
            force != null -> texts.force(id, force, count)
            value != null -> texts.tell(id, value)
            else -> return
        }
        if (isNew) changes.texts += id to (force ?: value.orEmpty())
        texts.doubt(id)?.let { changes.doubts += id to it }
    }

    private fun skipProps(reader: WireReader) = repeat(reader.u16()) {
        reader.take(2)
        reader.skip()
    }

    private fun children(id: Int, ids: IntArray, start: Int, end: Int, changes: TreeChanges) {
        val view = views[id] ?: return
        setChildren(id, view, ids)
        changes.structure = true
        if (tracked(id)) changes.childOps += ChildOp(id, start, end, ids)
    }

    /** As Phoenix does: keep some children, drop some, put new ones in, and keep the rest. */
    private fun edits(reader: WireReader, start: Int, changes: TreeChanges) {
        val id = reader.i32()
        val view = views[id]
        val old = view?.children ?: EMPTY
        var out = IntArray(old.size + 8)
        var size = 0
        fun add(child: Int) {
            if (size == out.size) out = out.copyOf(size * 2)
            out[size++] = child
        }

        var cursor = 0L
        repeat(reader.count(12)) {
            val keep = reader.i32().coerceAtLeast(0)
            val drop = reader.i32().coerceAtLeast(0)
            for (i in cursor until minOf(cursor + keep, old.size.toLong())) add(old[i.toInt()])
            cursor += keep.toLong() + drop
            for (child in reader.ints()) add(child)
        }
        for (i in cursor until old.size.toLong()) add(old[i.toInt()])
        if (view == null) return

        val ids = out.copyOf(size)
        setChildren(id, view, ids)
        changes.structure = true
        if (tracked(id)) changes.childOps += ChildOp(id, start, reader.pos, ids)
    }

    private fun setChildren(id: Int, view: CoreView, ids: IntArray) {
        val old = view.children
        view.children = ids
        for (child in ids) {
            val below = views[child]
            if (below == null) {
                // The core can name a view before it makes it
                if (!NodeIds.isOurs(child) && awaited.size < MAX_AWAITED) awaited[child] = id
                continue
            }
            below.parent = id
        }
        if (old.isEmpty()) return

        // A view that left the list hangs nowhere, until another list names it
        val kept: Set<Int>? = if (ids.size > SMALL_LIST) ids.toHashSet() else null
        for (child in old) {
            val below = views[child] ?: continue
            if (below.parent != id) continue
            val stays = kept?.contains(child) ?: ids.contains(child)
            if (!stays) below.parent = NONE
        }
    }

    private fun delete(id: Int, changes: TreeChanges) {
        awaited.remove(id)
        val view = views.remove(id) ?: return
        changes.structure = true
        forget(id, view, changes)
        if (tracked(id)) changes.deleted += id
    }

    private fun forget(id: Int, view: CoreView, changes: TreeChanges) {
        val name = view.name
        if (name != null && (wantNames || tracked(id))) changes.named += NameChange(id, name, null)
        texts.remove(id)
    }

    /**
     * Too many views for any screen. The core names every view it takes away, so this should never run. If the core
     * ever stops naming the views below one it takes away, they are the ones whose parent is gone, and they go here.
     */
    private fun sweep() {
        var again = true
        while (again) {
            val before = views.size
            views.entries.removeAll { (_, view) -> view.parent != NONE && view.parent !in views }
            again = views.size < before
        }
        if (views.size >= MAX_VIEWS) throw WireException("More views than Duskcord keeps")
    }

    // endregion

    // region Questions

    /** Every view with a name that [test] takes, with that name. Looks at all views, so only for what is asked rarely. */
    fun named(test: (String) -> Boolean): List<Pair<Int, String>> {
        val out = ArrayList<Pair<Int, String>>()
        for ((id, view) in views) {
            val name = view.name ?: continue
            if (test(name)) out += id to name
        }
        out.sortBy { it.first }
        return out
    }

    /** Whether [child] is among the children of [parent]. */
    fun holds(parent: Int, child: Int): Boolean = views[parent]?.children?.contains(child) == true

    /** The row of the list [list] at the place [index] of the whole list, if the list has it on screen. */
    fun rowAt(list: Int, index: Int): Int? {
        val view = views[list] ?: return null
        return view.children.getOrNull(index - view.first)?.takeIf { it in views }
    }

    /**
     * The first view at or below [id] whose name [test] takes, looking into the first children first, at most
     * [depth] levels down and at [budget] views at most.
     */
    fun findDown(id: Int, depth: Int, budget: Int = MAX_SEARCH, test: (String) -> Boolean): Int? {
        var left = budget
        fun visit(at: Int, levels: Int): Int? {
            if (left-- <= 0) return null
            val view = views[at] ?: return null
            if (view.name?.let(test) == true) return at
            if (levels == 0) return null
            for (child in view.children) {
                // A list names a view that was deleted until the core sends the list again
                if (views[child]?.parent != at) continue
                visit(child, levels - 1)?.let { return it }
            }
            return null
        }
        return visit(id, depth)
    }

    /** The first view above [id], at most [levels] up, that [test] takes. */
    fun findUp(id: Int, levels: Int, test: (CoreView) -> Boolean): Int? {
        var at = views[id]?.parent ?: return null
        repeat(levels) {
            val view = views[at] ?: return null
            if (test(view)) return at
            at = view.parent
        }
        return null
    }

    /**
     * The navigator of the whole app, with the core's pages on it. It holds the chat with everything around it, and
     * Phoenix opens its settings on it. That is the outermost navigator that is in no window and has a page. Null
     * while there is none, as before the app drew itself.
     */
    fun appPages(): AppPages? {
        var level = listOf(root)
        repeat(MAX_APP_DEPTH) {
            val below = ArrayList<Int>()
            for (id in level) {
                val view = views[id] ?: continue
                if (view.kind in HiddenViews.WINDOW_KINDS) continue
                // A list names a view that was deleted until the core sends the list again
                val children = view.children.filter { views[it]?.parent == id }
                if (view.kind == NAVIGATOR && !view.layered && children.isNotEmpty()) {
                    return AppPages(id, view.children, view.children.toHashSet() - children.toHashSet(), view.index)
                }
                below += children
            }
            if (below.isEmpty()) return null
            level = below
        }
        return null
    }

    // endregion

    companion object {
        const val NONE = -1
        val EMPTY = IntArray(0)

        /** The name of the box that the user writes messages in. */
        const val COMPOSER = "composer"

        /** The kind of view that holds rows, such as the messages of a chat. */
        const val LIST = "list"

        private const val VERSION = 1

        private const val NAVIGATOR = "navigator"

        /** The transition of a navigator whose pages lie over each other. */
        private const val LAYERS = "layers"

        /** How far below the top the navigator of the app is looked for. */
        private const val MAX_APP_DEPTH = 24

        /** More views than any screen has. */
        private const val MAX_VIEWS = 200_000

        /** Views that are named before they come. Past it, the tree takes the next ones as they come. */
        private const val MAX_AWAITED = 50_000

        /** Up to this many children, looking through the list is faster than a set. */
        private const val SMALL_LIST = 24

        private const val MAX_SEARCH = 4096
    }
}
