package app.duskcord.xposed.phoenix.screens

import app.duskcord.xposed.phoenix.ui.BackEntry
import app.duskcord.xposed.phoenix.ui.UiOp

/**
 * Something of Duskcord that the phone's back button has to close and that Phoenix's core doesn't know: an open
 * window, such as a sheet, or a page on a navigator. [id] is a view of Duskcord, so no entry of the core has its
 * number. [view] is what Phoenix closes: the window itself, or the navigator, on which it goes back.
 */
internal data class BackTarget(val id: Int, val kind: String, val view: Int = id)

/**
 * What the phone's back button closes while something of Duskcord is open.
 *
 * Phoenix's core gives its Java side a list of what the button can close, the one on top first. Nothing of Duskcord is
 * in it, so the button would close what is below, such as the chat. This puts what is open of Duskcord on top of the
 * core's list for as long as it is open. Phoenix then closes a window itself and tells it with the event `dismiss`,
 * as after a swipe. On a navigator it goes back to the page below and tells that with the event `navigate`.
 *
 * Nothing here is safe for threads. `PhoenixScreens` holds one lock around every use.
 */
internal class BackStack {
    /** The list as the core wants it. */
    private var core = NOTHING

    /** What Phoenix has of Duskcord in its list. */
    private var told: List<BackTarget> = emptyList()

    /** The core gave Phoenix another list, which has nothing of Duskcord. */
    fun changed(list: UiOp.BackEntries) {
        core = list
        told = emptyList()
    }

    /** Returns the list for Phoenix if what is open of Duskcord, [open], the lowest first, differs from what it has. */
    fun settle(open: List<BackTarget>): UiOp? {
        // On the navigator that the core lists first, the button goes back to the page below anyway
        val first = core.entries.firstOrNull()?.view
        val wanted = open.filterNot { it.view != it.id && it.view == first }
        if (wanted == told) return null

        told = wanted
        return list()
    }

    /** Everything of Duskcord leaves. Returns the core's own list if Phoenix has another one. */
    fun clear(): UiOp? = settle(emptyList())

    /** Phoenix started its views anew, and closed everything. */
    fun reset() {
        core = NOTHING
        told = emptyList()
    }

    private fun list(): UiOp {
        // The number of a view of Duskcord is none that the core gives to an entry
        val own = told.asReversed().map { BackEntry(it.id, it.view, BackEntry.BACK or BackEntry.ESCAPE, it.kind) }
        return UiOp.BackEntries(core.version, own + core.entries)
    }

    private companion object {
        val NOTHING = UiOp.BackEntries(0, emptyList())
    }
}
