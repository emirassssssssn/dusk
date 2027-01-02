package app.duskcord.xposed.phoenix.screens

import app.duskcord.xposed.phoenix.ui.BackEntry
import app.duskcord.xposed.phoenix.ui.ChildEdit
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.WireException
import app.duskcord.xposed.phoenix.wire.WireValue

/** A view as Phoenix's Java side keeps it. */
internal class JavaView(val id: Int, val kind: String) {
    val props = HashMap<Int, WireValue>()

    /** The view that shows this one among its children, or null while it hangs nowhere. */
    var parent: Int? = null

    /** The views that show inside this one, in order. */
    val shown = ArrayList<Int>()
}

/**
 * Stands in for the Java side of Phoenix, as far as Duskcord's screens meet it: the views that it keeps, the list of
 * children that it keeps for each view, and what it does with a batch.
 *
 * The rules are the ones of Discord's own code, as read from Discord 361.11:
 *
 * - A batch is read whole before anything of it applies. If it can't be read, nothing of it applies, Phoenix asks its
 *   core to draw everything anew, and takes no batch until one starts with that.
 * - An edit of the children of a view is worked out while the batch is read, on the list that the batch gave the
 *   view before, else on the list that Phoenix keeps. An edit that reaches past that list makes the batch one that
 *   can't be read.
 * - A list of children can name views that don't exist. They are left out of what shows, and stay in the list.
 * - A delete names a view and everything inside it. Only the first view leaves its place on screen. The list of its
 *   parent stays as it is.
 * - The op `root` with the id 0 drops every view and every list, and what the back button closes.
 * - The back button closes the first thing in the list that the last batch with such a list named, and that exists. A
 *   window closes by itself and tells it with the event `dismiss`. A navigator goes back to the page below and tells it
 *   with the event `navigate`, if it has one and wants that event. An entry without a view is for the core to close.
 *
 * [problems] collects what would show wrong on a phone without an error: a view that stays on screen after it was
 * deleted, a view that was made twice, and children of a view that shows a text or a picture.
 */
internal class FakeJava(private val table: PropTable) {
    val views = HashMap<Int, JavaView>()

    /** The children that Phoenix keeps for each view, with the ones that don't exist. */
    private val lists = HashMap<Int, IntArray>()

    var root = 0
        private set

    /** What the back button closes, the one on top first. */
    var back: List<BackEntry> = emptyList()
        private set

    /** The view that got the focus last, if none took it away. */
    var focused: Int? = null
        private set

    /** Every time that a view was told to scroll: its id, and where to. */
    val scrolls = ArrayList<Pair<Int, WireValue>>()

    /** Batches that Phoenix couldn't read, each with the reason. */
    val rejected = ArrayList<String>()

    /** Batches that came while Phoenix waited for its core to draw everything anew. */
    var ignored = 0
        private set

    /** Whether Phoenix asked its core to draw everything anew and waits for that. */
    var waitsForRedraw = false
        private set

    val problems = ArrayList<String>()

    /** How many batches applied. */
    var applied = 0
        private set

    /** Takes a batch as `GuestHost.applyOps` does. */
    fun apply(bytes: ByteArray, length: Int = bytes.size) {
        val ops = try {
            UiOps.decode(bytes, length)
        } catch (e: WireException) {
            reject("unreadable: ${e.message}")
            return
        }
        if (waitsForRedraw) {
            if (!startsAnew(bytes, length)) {
                ignored++
                return
            }
            waitsForRedraw = false
        }

        // Reading: every edit becomes a whole list
        val staged = HashMap<Int, IntArray>()
        var reset = false
        val resolved = HashMap<Int, IntArray>()
        for ((index, op) in ops.withIndex()) {
            when (val o = op.op) {
                is UiOp.Children -> staged[o.id] = o.ids
                is UiOp.ChildEdits -> {
                    val old = staged[o.id] ?: lists[o.id]?.takeIf { !reset } ?: IntArray(0)
                    val list = edited(old, o.edits)
                    if (list == null) {
                        reject("childEdits past view ${o.id}")
                        return
                    }
                    staged[o.id] = list
                    resolved[index] = list
                }

                is UiOp.Other -> if (o.code == ROOT && rootId(bytes, op.start) == 0) {
                    staged.clear()
                    reset = true
                }

                else -> Unit
            }
        }

        // Applying, in the order of the batch
        for ((index, op) in ops.withIndex()) {
            when (val o = op.op) {
                is UiOp.Create -> {
                    if (o.id in views) problems += "View ${o.id} was made twice"
                    val view = JavaView(o.id, o.kind)
                    for (prop in o.props) view.props[prop.key] = prop.value
                    views[o.id] = view
                }

                is UiOp.Update -> views[o.id]?.let { view ->
                    for (prop in o.props) if (prop.value == WireValue.Null) view.props.remove(prop.key) else view.props[prop.key] = prop.value
                }

                is UiOp.Children -> setChildren(o.id, o.ids)
                is UiOp.ChildEdits -> setChildren(o.id, resolved.getValue(index))
                is UiOp.BackEntries -> back = o.entries
                is UiOp.Focus -> {
                    if (o.id != null && o.id !in views) problems += "View ${o.id} gets the focus, but doesn't exist"
                    focused = o.id
                }

                is UiOp.Scroll -> {
                    if (o.id !in views) problems += "View ${o.id} is told to scroll, but doesn't exist"
                    scrolls += o.id to o.target
                }

                is UiOp.Delete -> delete(o.ids)
                is UiOp.Other -> if (o.code == ROOT) {
                    val id = rootId(bytes, op.start)
                    if (id == 0) {
                        views.clear()
                        lists.clear()
                        back = emptyList()
                    }
                    root = id
                }
            }
        }
        applied++
    }

    private fun reject(reason: String) {
        rejected += reason
        waitsForRedraw = true
    }

    private fun startsAnew(bytes: ByteArray, length: Int): Boolean {
        if (length < START_ANEW.size) return false
        return START_ANEW.indices.all { bytes[it] == START_ANEW[it] }
    }

    private fun rootId(bytes: ByteArray, start: Int): Int =
        (bytes[start + 1].toInt() and 0xFF) or
            ((bytes[start + 2].toInt() and 0xFF) shl 8) or
            ((bytes[start + 3].toInt() and 0xFF) shl 16) or
            ((bytes[start + 4].toInt() and 0xFF) shl 24)

    /** The list after the edits, or null if an edit reaches past the list. */
    private fun edited(old: IntArray, edits: List<ChildEdit>): IntArray? {
        val out = ArrayList<Int>()
        var at = 0
        for (edit in edits) {
            val rest = old.size - at
            if (edit.keep < 0 || edit.del < 0 || edit.keep > rest || edit.del > rest - edit.keep) return null
            for (i in at until at + edit.keep) out += old[i]
            at += edit.keep + edit.del
            edit.ins.forEach { out += it }
        }
        for (i in at until old.size) out += old[i]
        return out.toIntArray()
    }

    private fun setChildren(id: Int, list: IntArray) {
        lists[id] = list
        val view = views[id] ?: return
        if (view.kind in LEAVES && list.isNotEmpty()) problems += "View $id is a ${view.kind} and got children"
        val next = ArrayList<Int>()
        for (child in list) if (child in views && child !in next) next += child
        for (child in view.shown) if (child !in next) views[child]?.let { if (it.parent == id) it.parent = null }
        for (child in next) {
            val below = views.getValue(child)
            val from = below.parent
            if (from != null && from != id) views[from]?.shown?.remove(child)
            below.parent = id
        }
        view.shown.clear()
        view.shown += next
    }

    private fun delete(ids: IntArray) {
        if (ids.isEmpty()) return
        // Only the first view leaves the view that shows it
        views[ids[0]]?.let { top ->
            top.parent?.let { views[it]?.shown?.remove(top.id) }
            top.parent = null
        }
        val gone = ArrayList<JavaView>()
        for (id in ids) {
            views.remove(id)?.let { gone += it }
            lists.remove(id)
        }
        for (view in gone) {
            val parent = view.parent?.let(views::get) ?: continue
            if (view.id in parent.shown) problems += "View ${view.id} stays on screen in ${parent.id} after it was deleted"
        }
    }

    /** What closes when the user presses the phone's back button: a window, a page, or something that the core closes. */
    fun pressBack(): BackEntry? = back.firstOrNull { it.flags and BackEntry.BACK != 0 && closes(it.view) }

    private fun closes(id: Int): Boolean {
        if (id == 0) return true
        val view = views[id] ?: return false
        if (view.kind != "navigator") return true
        val index = index(id)
        return index > 0 && view.shown.size > 1 && index - 1 in view.shown.indices && wants(id, "navigate") &&
            prop(id, "transition") != WireValue.Str("layers")
    }

    /** The place of the page that the navigator [id] shows. */
    fun index(id: Int): Int = (prop(id, "index") as? WireValue.I32)?.value ?: 0

    /** Whether the view [id] tells the core of the event [name]. */
    fun wants(id: Int, name: String): Boolean = (prop(id, "on") as? WireValue.Arr)?.items?.contains(WireValue.Str(name)) == true

    // region What shows

    fun has(id: Int) = id in views

    /** The views that show inside [id], in order. */
    fun children(id: Int): List<Int> = views[id]?.shown?.toList() ?: error("Phoenix has no view $id")

    /** The children that Phoenix keeps for [id], with the ones that don't exist. */
    fun list(id: Int): List<Int> = lists[id]?.toList().orEmpty()

    fun prop(id: Int, name: String): WireValue? = views[id]?.props?.get(table.key(name))

    fun name(id: Int): String? = (prop(id, "accessibilityId") as? WireValue.Str)?.value

    fun hidden(id: Int): Boolean = prop(id, "hidden") == WireValue.Bool(true)

    fun text(id: Int): String? = (prop(id, "text") as? WireValue.Str)?.value

    /** All views below [id], with it, the outer ones first. */
    fun tree(id: Int): List<JavaView> {
        val out = ArrayList<JavaView>()
        fun visit(at: Int) {
            val view = views[at] ?: return
            out += view
            view.shown.forEach(::visit)
        }
        visit(id)
        return out
    }

    /** The views that Duskcord made, which Phoenix's core doesn't know. */
    val own: List<JavaView> get() = views.values.filter { it.id >= 0x5000_0000 }

    // endregion

    companion object {
        private const val ROOT = 5
        private val LEAVES = setOf("text", "markup", "image", "input", "spinner", "ring", "slider", "lottie", "canvas")
        private val START_ANEW = byteArrayOf(1, 5, 0, 0, 0, 0)
    }
}
