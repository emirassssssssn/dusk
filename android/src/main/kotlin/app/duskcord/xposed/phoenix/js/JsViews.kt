package app.duskcord.xposed.phoenix.js

/** One change of the views that JS draws. See `bundle/phoenix/render/nodes.ts`, which sends them. */
internal sealed interface JsOp {
    class Create(val id: Int, val kind: String, val props: Map<String, Any?>) : JsOp

    /** New values of props. A null takes the prop off the view. */
    class Update(val id: Int, val props: Map<String, Any?>) : JsOp

    class Children(val id: Int, val ids: IntArray) : JsOp

    class Delete(val id: Int) : JsOp

    /** The views at the top of the surface. */
    class Roots(val ids: IntArray) : JsOp

    /** Scrolls a row that scrolls sideways, once. [target] has the fields that Phoenix reads, see `UiOp.Scroll`. */
    class Scroll(val id: Int, val target: Map<String, Any?>) : JsOp

    /** Gives a view the focus, once. Without one, no view has it anymore. */
    class Focus(val id: Int?) : JsOp
}

/**
 * Where the views of a graft go among the views of Phoenix's own screens: into the children of [parent], at its
 * start or end, or right before or after [anchor], which is one of those children. Both are ids of Phoenix's core.
 *
 * A place at the start or the end can name an [anchor] too, or none with 0. The graft then only stays while that
 * child is there, so a script can tie it to the view that it found the place by.
 *
 * [parentName] and [anchorName] are the names that JS saw on the two views. With one of them, the place only counts
 * while the view has that name, as Phoenix can use a view again for something else before JS hears of it.
 */
internal data class GraftPlace(
    val parent: Int,
    val anchor: Int,
    val side: Side,
    val parentName: String? = null,
    val anchorName: String? = null,
) {
    enum class Side { START, BEFORE, AFTER, END }
}

/**
 * What JS sends when the views of a surface change. A surface is a place that the app gives to a tree of views:
 * Duskcord's section in Phoenix's settings, one page on Phoenix's navigator, or a graft, which is a spot among the
 * views of one of Phoenix's own screens.
 *
 * The ids are the ones that JS counts. Phoenix never sees them: the app gives every view that it hands to Phoenix
 * an id of its own, see [JsViews.takeId].
 *
 * [closed] ends the surface. Its views were deleted by the ops before. [place] is where a graft goes. JS sends it
 * with the first batch of a graft, and again when the place changes. [epoch] counts the times that Phoenix's core
 * started its views anew, as JS knew it when it chose the place: the ids of an earlier time mean nothing now.
 */
internal class JsBatch(
    val surface: Int,
    val page: Boolean,
    val ops: List<JsOp>,
    val closed: Boolean,
    val graft: Boolean = false,
    val place: GraftPlace? = null,
    val epoch: Int = 0,
) {
    companion object {
        /** Reads a batch. Throws [JsonException] for anything else. */
        fun parse(text: String): JsBatch {
            val batch = PlainJson.parse(text) as? Map<*, *> ?: throw JsonException("A batch is no object")
            val surface = int(batch["s"])
            if (surface <= 0) throw JsonException("No surface $surface")
            val kind = batch["k"]
            val page = when (kind) {
                "page" -> true
                "entry", "graft" -> false
                else -> throw JsonException("Unknown kind of surface")
            }
            val ops = (batch["o"] as? List<*>).orEmpty().map(::op)
            val graft = kind == "graft"
            val epoch = if (graft && batch["e"] != null) int(batch["e"]) else 0
            return JsBatch(surface, page, ops, batch["x"] == true, graft, if (graft) place(batch) else null, epoch)
        }

        /** The place of a graft, if the batch names one. */
        private fun place(batch: Map<*, *>): GraftPlace? {
            if (batch["p"] == null) return null
            val side = when (batch["w"]) {
                "start" -> GraftPlace.Side.START
                "before" -> GraftPlace.Side.BEFORE
                "after" -> GraftPlace.Side.AFTER
                "end", null -> GraftPlace.Side.END
                else -> throw JsonException("Unknown side of a graft")
            }
            val anchor = if (batch["a"] == null) 0 else int(batch["a"])
            return GraftPlace(int(batch["p"]), anchor, side, name(batch["pn"]), name(batch["an"]))
        }

        private fun name(value: Any?): String? = when (value) {
            null -> null
            is String -> value
            else -> throw JsonException("A name is no text")
        }

        private fun op(value: Any?): JsOp {
            val op = value as? List<*> ?: throw JsonException("An op is no list")
            return when (op.getOrNull(0)) {
                "c" -> JsOp.Create(view(op.getOrNull(1)), op.getOrNull(2) as? String ?: throw JsonException("A view has no kind"), props(op.getOrNull(3)))
                "u" -> JsOp.Update(view(op.getOrNull(1)), props(op.getOrNull(2)))
                "k" -> JsOp.Children(view(op.getOrNull(1)), views(op.getOrNull(2)))
                "d" -> JsOp.Delete(view(op.getOrNull(1)))
                "r" -> JsOp.Roots(views(op.getOrNull(1)))
                "s" -> JsOp.Scroll(view(op.getOrNull(1)), props(op.getOrNull(2)))
                "f" -> JsOp.Focus(op.getOrNull(1)?.let(::view))
                else -> throw JsonException("Unknown op")
            }
        }

        private fun int(value: Any?): Int {
            val number = value as? Double ?: throw JsonException("No number")
            if (number != Math.rint(number) || number < Int.MIN_VALUE || number > Int.MAX_VALUE) throw JsonException("No whole number")
            return number.toInt()
        }

        private fun view(value: Any?): Int = int(value)

        private fun views(value: Any?): IntArray {
            val list = value as? List<*> ?: throw JsonException("No list of views")
            return IntArray(list.size) { view(list[it]) }
        }

        @Suppress("UNCHECKED_CAST")
        private fun props(value: Any?): Map<String, Any?> = value as? Map<String, Any?> ?: throw JsonException("No props")
    }
}

/** A view that JS drew, as JS described it. */
internal class JsView(val id: Int, val kind: String) {
    val props = HashMap<String, Any?>()
    var children = IntArray(0)
}

internal class JsSurface(val id: Int, val page: Boolean) {
    val views = HashMap<Int, JsView>()
    var roots = IntArray(0)

    /** The app told JS to close this page, as Phoenix can't show it anymore. JS ends the surface when it gets to it. */
    var leaving = false

    /** Whether the surface has something to show: a view at its top that JS made. */
    val hasRoots get() = roots.any { it in views }

    /** The views that hang on the roots, each after the views inside it, as Phoenix wants them created. */
    fun inOrder(): List<JsView> {
        val out = ArrayList<JsView>(views.size)
        val seen = HashSet<Int>()

        fun visit(id: Int, depth: Int) {
            val view = views[id] ?: return
            // A view can hang in one place only. JS never sends loops, and this makes sure that none can hold the app.
            if (depth > MAX_DEPTH || !seen.add(id)) return
            for (child in view.children) visit(child, depth + 1)
            out += view
        }
        for (root in roots) visit(root, 0)
        return out
    }

    private companion object {
        const val MAX_DEPTH = 400
    }
}

/**
 * Everything that JS drew, whether Phoenix shows it or not.
 *
 * JS draws when its data changes, also while Phoenix's settings are closed. So the app keeps the views here and gives
 * them to Phoenix when their place is on screen. Only the thread of Phoenix's core uses this, see `SettingsScreen`.
 */
internal class JsViews {
    private val surfaces = LinkedHashMap<Int, JsSurface>()
    private var nextId = FIRST_ID

    /**
     * An id for a view that Phoenix gets now. A view of JS gets a new one every time, like the views that Duskcord
     * draws itself. So nothing that Phoenix still keeps of an id it deleted can meet a new view, and an event of a view
     * that is gone finds nothing.
     */
    @Synchronized
    fun takeId(): Int {
        if (nextId == Int.MAX_VALUE) nextId = FIRST_ID
        return nextId++
    }

    /** The section in Phoenix's settings. JS makes it first and keeps it. */
    val entry: JsSurface?
        get() = surfaces.values.firstOrNull { !it.page }

    /** The pages that JS has open, in the order they were opened. */
    val pages: List<JsSurface>
        get() = surfaces.values.filter { it.page && it.hasRoots }

    val isEmpty get() = surfaces.isEmpty()

    operator fun get(surface: Int): JsSurface? = surfaces[surface]

    /** The surface of [batch], which is made when JS draws into it for the first time. */
    fun surfaceOf(batch: JsBatch): JsSurface = surfaces.getOrPut(batch.surface) { JsSurface(batch.surface, batch.page) }

    /** Takes one change into what is kept of [surface]. */
    fun apply(surface: JsSurface, op: JsOp) {
        when (op) {
            is JsOp.Create -> surface.views[op.id] = JsView(op.id, op.kind).also { view ->
                for ((name, value) in op.props) if (value != null) view.props[name] = value
            }

            is JsOp.Update -> surface.views[op.id]?.let { view ->
                for ((name, value) in op.props) if (value == null) view.props.remove(name) else view.props[name] = value
            }

            is JsOp.Children -> surface.views[op.id]?.children = op.ids
            is JsOp.Delete -> surface.views.remove(op.id)
            is JsOp.Roots -> surface.roots = op.ids
            // These happen once. Nothing of them is left for a later time.
            is JsOp.Scroll, is JsOp.Focus -> Unit
        }
    }

    fun remove(surface: Int) {
        surfaces.remove(surface)
    }

    /** Forgets everything, as when JS stopped. */
    fun clear() = surfaces.clear()

    companion object {
        /** The ids that Phoenix knows the views of JS by start here, above the ones of Duskcord's Kotlin pages. */
        const val FIRST_ID = 0x6000_0000

        /** Whether Phoenix knows a view of JS by [id]. */
        fun isShown(id: Int) = id >= FIRST_ID
    }
}
