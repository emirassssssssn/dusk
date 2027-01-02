package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.phoenix.screens.FakeJava
import app.duskcord.xposed.phoenix.screens.JavaView
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.wire.WireValue

/**
 * Stands in for the layout of Phoenix, for the views that scripts draw: how large a view is, and where it is in the one
 * that scrolls it.
 *
 * It is a simple one. A view is as large as it says, and else as its parent or as what it holds: a text takes the room
 * of its letters, and the views in a column stand below each other. Real places come from Discord's own code, which
 * only a phone runs. What counts here is who gets told of a size, and what scripts do with it.
 */
internal class FakeLayout(private val java: FakeJava, private val table: PropTable) {
    private val sizes = HashMap<Int, Pair<Double, Double>>()
    private val reveals = HashMap<Int, WireValue>()
    private val places = HashMap<Int, Double>()

    private fun number(id: Int, name: String): Double? = when (val value = java.prop(id, name)) {
        is WireValue.F64 -> value.value
        is WireValue.I32 -> value.value.toDouble()
        else -> null
    }

    private fun insets(id: Int, name: String): WireValue.Rect =
        java.prop(id, name) as? WireValue.Rect ?: WireValue.Rect(0f, 0f, 0f, 0f)

    private fun letters(id: Int) = (number(id, "fontSize") ?: 14.0) * LETTER

    fun width(view: JavaView): Double = number(view.id, "width") ?: when {
        view.kind == "text" -> java.text(view.id).orEmpty().length * letters(view.id)
        // What a row that scrolls sideways holds can be wider than the screen
        isContent(view, "hscroll") -> view.shown.sumOf { width(java.views.getValue(it)) }
        else -> view.parent?.let(java.views::get)?.takeIf { it.id >= ScreenTest.OWN && it.kind != "hscroll" }?.let(::width) ?: WIDTH
    }

    fun height(view: JavaView): Double = number(view.id, "height") ?: when {
        view.kind == "text" -> number(view.id, "lineHeight") ?: ((number(view.id, "fontSize") ?: 14.0) * 1.25)
        number(view.id, "flex") != null || view.kind == "scroll" || view.parent !in java.views -> HEIGHT
        else -> held(view)
    }

    /** How high a view has to be for what it holds. */
    private fun held(view: JavaView): Double {
        val room = insets(view.id, "padding")
        val inside = view.shown.map(java.views::getValue).filter { java.prop(it.id, "absolute") == null }
        val isRow = java.prop(view.id, "direction") == WireValue.Str("row")
        val heights = inside.map { height(it) + insets(it.id, "margin").let { around -> around.top + around.bottom } }
        val gaps = if (isRow) 0.0 else (number(view.id, "gap") ?: 0.0) * maxOf(0, inside.size - 1)
        return room.top + room.bottom + gaps + (if (isRow) heights.maxOrNull() ?: 0.0 else heights.sum())
    }

    private fun isContent(view: JavaView, kind: String) = java.views[view.parent]?.kind == kind

    /** How far the top of a view is from the start of what the view [scroll] scrolls. */
    private fun top(view: JavaView, scroll: JavaView): Double {
        val parent = java.views.getValue(view.parent!!)
        val before = parent.shown.takeWhile { it != view.id }.map(java.views::getValue)
        val isRow = java.prop(parent.id, "direction") == WireValue.Str("row")
        val above = insets(parent.id, "padding").top + insets(view.id, "margin").top +
            (if (isRow) 0.0 else before.sumOf { height(it) + (number(parent.id, "gap") ?: 0.0) })
        return if (parent === scroll) above else above + top(parent, scroll)
    }

    private fun record(vararg fields: Pair<String, Double>): WireValue =
        WireValue.Obj(fields.map { (name, value) -> table.key(name) to WireValue.F64(value) })

    /** What Phoenix tells the views of Duskcord now: the sizes that changed, and the places that they were sent to. */
    fun news(): List<Triple<Int, String, WireValue>> {
        val out = ArrayList<Triple<Int, String, WireValue>>()
        for (view in java.own) {
            if (view.parent == null) continue
            if (java.wants(view.id, "layout")) {
                val size = width(view) to height(view)
                if (sizes.put(view.id, size) != size) {
                    out += Triple(view.id, "layout", record("width" to size.first, "height" to size.second))
                }
            } else {
                // A view that starts to listen later is told at once
                sizes.remove(view.id)
            }
            val reveal = java.prop(view.id, "reveal") as? WireValue.Obj ?: continue
            if (reveals.put(view.id, reveal) != reveal) reveal(view, reveal)?.let { out += it }
        }
        return out
    }

    /** Scrolls until the view [view] is as far from the top as it says, as far as there is room. */
    private fun reveal(view: JavaView, reveal: WireValue.Obj): Triple<Int, String, WireValue>? {
        var scroll = java.views[view.parent]
        while (scroll != null && scroll.kind != "scroll") scroll = java.views[scroll.parent]
        if (scroll == null) return null
        val from = when (val top = reveal.fields.first { it.first == table.key("top") }.second) {
            is WireValue.F64 -> top.value
            is WireValue.I32 -> top.value.toDouble()
            else -> 0.0
        }
        return scrollTo(scroll, top(view, scroll) - from)
    }

    /** Puts the view [scroll] at a place. Returns what Phoenix tells of it, or null if it was there already. */
    fun scrollTo(scroll: JavaView, place: Double): Triple<Int, String, WireValue>? {
        val viewport = height(scroll)
        val content = held(scroll)
        val offset = place.coerceIn(0.0, maxOf(0.0, content - viewport))
        if ((places.put(scroll.id, offset) ?: 0.0) == offset || !java.wants(scroll.id, "scrollOffset")) return null
        return Triple(scroll.id, "scrollOffset", record("offset" to offset, "viewport" to viewport, "content" to content))
    }

    /** Where the view [scroll] is. */
    fun placeOf(scroll: JavaView): Double = places[scroll.id] ?: 0.0

    companion object {
        const val WIDTH = 400.0
        const val HEIGHT = 700.0

        /** How wide a letter is, for each unit of its size. */
        const val LETTER = 0.6
    }
}
