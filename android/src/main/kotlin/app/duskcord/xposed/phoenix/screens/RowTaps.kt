// That a list tells a double tap once its prop `on` names it, and that the same event opens the menu of the message as
// a long press, comes from Sunbird (https://github.com/sunbird-tools/sunbird,
// crates/runtime-mobile/src/patches/double_tap.rs), Copyright (C) 2026 Sunbird contributors, licensed under the
// EUPL-1.2. Duskcord distributes it under the GPL-3.0, as the compatibility clause of the EUPL-1.2 allows.

package app.duskcord.xposed.phoenix.screens

import app.duskcord.xposed.phoenix.ui.Prop
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.wire.WireValue

/**
 * Lets the lists of messages tell double taps while a script asks for them.
 *
 * Phoenix's Java side only tells the events that a view names in its prop `on`. Phoenix's core names the double tap
 * there if the user lets Discord react to one. Otherwise Duskcord adds it, in the same batch that brings the first
 * message of a list. When the core sets the events of such a list again, Duskcord's goes on top again. When no script
 * asks anymore, the list gets back what the core gave it last.
 *
 * Nothing here is safe for threads. `PhoenixScreens` holds one lock around every use.
 */
internal class RowTaps(private val tree: CoreTree, table: PropTable) {
    private val onKey = table.keyOrNull("on")

    /** The lists of messages that were looked at. */
    private val lists = HashSet<Int>()

    /** Whether a script asks for double taps, so the tree has to tell every name. */
    var wanted = false
        private set

    /** Whether the tree has to tell when the core sets the events of the view [id]. */
    fun tracks(id: Int): Boolean = id in lists

    /** A script asks for double taps from now on, or none does anymore. Returns the ops for the lists on screen. */
    fun want(next: Boolean): List<UiOp> {
        if (onKey == null || next == wanted) return emptyList()
        if (!next) return clear()

        wanted = true
        val out = ArrayList<UiOp>()
        for ((part, _) in tree.named { PhoenixScreens.messageId(it) != null }) add(part, out)
        return out
    }

    /** Looks at what a batch of the core changed. Returns the ops that go behind the batch. */
    fun settle(changes: TreeChanges): List<UiOp> {
        if (!wanted) return emptyList()

        val out = ArrayList<UiOp>()
        changes.deleted.forEach(lists::remove)
        // The core's own events are on the list now
        for (list in changes.events) {
            if (list in lists) write(list)?.let { out += it }
        }
        for (change in changes.named) {
            if (change.after?.let(PhoenixScreens::messageId) != null) add(change.id, out)
        }
        return out
    }

    /** Phoenix dropped every view. The lists that come are looked at anew. */
    fun reset() = lists.clear()

    /** Every list gets back what the core gave it. No list tells more after it. */
    fun clear(): List<UiOp> {
        val out = ArrayList<UiOp>()
        for (list in lists) {
            val events = tree[list]?.events ?: continue
            if (DOUBLE_TAP in events) continue
            out += UiOp.Update(list, listOf(Prop(onKey!!, if (events.isEmpty()) WireValue.Null else WireValue.Arr(events))))
        }
        lists.clear()
        wanted = false
        return out
    }

    /** The view [part] shows something of a message, so the list around it is one of messages. */
    private fun add(part: Int, out: MutableList<UiOp>) {
        val list = tree.findUp(part, MAX_STEPS) { it.kind == CoreTree.LIST } ?: return
        if (lists.add(list)) write(list)?.let { out += it }
    }

    private fun write(list: Int): UiOp? {
        val events = tree[list]?.events ?: return null
        if (DOUBLE_TAP in events) return null
        return UiOp.Update(list, listOf(Prop(onKey!!, WireValue.Arr(events + DOUBLE_TAP))))
    }

    companion object {
        /** Phoenix's name of the event, and of a long press on a row. Both tell the same of the row. */
        const val TAP = "rowDoubleTap"
        const val HOLD = "rowLongPress"

        private val DOUBLE_TAP = WireValue.Str(TAP)

        /** How far above a part of a message its list is looked for. */
        private const val MAX_STEPS = 16
    }
}
