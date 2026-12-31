package app.duskcord.xposed.phoenix.style

import app.duskcord.xposed.phoenix.js.JsProps
import app.duskcord.xposed.phoenix.ui.NodeIds
import app.duskcord.xposed.phoenix.ui.Prop
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.WireException
import app.duskcord.xposed.phoenix.wire.WireReader
import app.duskcord.xposed.phoenix.wire.WireValue
import app.duskcord.xposed.phoenix.wire.WireWriter

/**
 * Gives the views of Phoenix's own screens what the style sheets say.
 *
 * Phoenix's core sends its screens as batches of ops. The styler reads every batch and keeps a small copy of each
 * view: its kind, its name, its parent and children, and what the core gave the props that a style may set. Where a
 * rule holds for a view, the styler makes an op that sets the rule's props. It goes behind the core's ops, which stay
 * as they came.
 *
 * - When the core sets a prop that a style holds, the style goes on top again in the same batch.
 * - When a rule no longer holds, the view gets back what the core gave it last, or loses the prop.
 * - A rule can only set the props of [StyleProp], and each only with the kind of value that Phoenix reads there.
 * - Duskcord's own views are left alone. The bundle styles them as in the other client.
 *
 * Everything here runs on the thread of Phoenix's core. Nothing of a view leaves this class, and nothing of it goes
 * to scripts or to the log.
 */
internal class PhoenixStyler(table: PropTable, private val rules: () -> StyleSet) {
    private class View(val kind: String) {
        var parent = NONE
        var children = EMPTY
        var name: String? = null

        /** What the core gave the props that a style may set, by their keys. */
        var core: HashMap<Int, WireValue>? = null

        /** What the styles give the view now, by the keys of the props. */
        var styled: Map<Int, WireValue> = emptyMap()
    }

    /** A rule with its place among the rules, and its props as Phoenix reads them, which differ by the kind of view. */
    private class Ready(val rule: StyleRule, val place: Int) {
        val byKind = HashMap<String, List<Prop>>()

        /** The name that a view must have for the rule, if the rule asks for exactly one. */
        val name: String? = rule.compounds.last().names.firstOrNull { it.operator == "=" && !it.ignoreCase }?.value
    }

    private val views = HashMap<Int, View>()
    private val nameKey = table.keyOrNull("accessibilityId")
    private val kept: Map<Int, StyleProp> = StyleProp.ALL.entries.mapNotNull { (name, kind) -> table.keyOrNull(name)?.let { it to kind } }.toMap()
    private val box = keys(table, StyleProp.BOX)
    private val text = keys(table, StyleProp.TEXT)
    private val image = keys(table, StyleProp.IMAGE)
    private val encoder = JsProps(table)
    private val kinds = HashMap<String, String>()

    /** The rules that the views on screen follow. */
    private var source: StyleSet? = null

    /** The rules that ask for a view of one name, by that name, and all the others. Both in the order of the rules. */
    private var named: Map<String, List<Ready>> = emptyMap()
    private var unnamed: List<Ready> = emptyList()

    /** Whether a rule looks at the views above the one it changes. */
    private var looksUp = false

    /** The views that the styles have to look at again, and the ones among them that are new. */
    private val touched = LinkedHashSet<Int>()
    private val created = HashSet<Int>()

    /** Views that a parent named before they came, with that parent. */
    private val awaited = HashMap<Int, Int>()

    /** Steps that a rule has left to look for the views above one. */
    private var budget = 0

    /** How many views the styler keeps. */
    val size: Int get() = views.size

    /** How many views have a prop from a style. */
    val styledViews: Int get() = views.values.count { it.styled.isNotEmpty() }

    /** How many props of Phoenix a style can set here. */
    val props: Int get() = kept.size

    /**
     * Reads a batch of Phoenix's core, the first [length] bytes, without changing a view. For the batches that came
     * before Duskcord could read them. The next [restyle] or [refresh] gives their views what the rules say.
     */
    fun learn(bytes: ByteArray, length: Int) = scan(bytes, length)

    /**
     * Reads a batch of Phoenix's core, the first [length] bytes. Returns the ops that go behind the batch, or null
     * if it stays as it came. Throws [WireException] for a batch that Duskcord can't read.
     */
    fun restyle(bytes: ByteArray, length: Int): ByteArray? {
        val changed = follow()
        scan(bytes, length)
        return ops(changed, WireWriter()).takeIf { it.isNotEmpty() }
    }

    /**
     * A batch that brings the views on screen up to the rules, for when no batch of the core is at hand. Null if no
     * view changes.
     */
    fun refresh(): ByteArray? {
        val writer = WireWriter()
        writer.u8(VERSION)
        return ops(follow(), writer).takeIf { it.size > 1 }
    }

    /** A new core starts with no views. */
    fun reset() {
        views.clear()
        touched.clear()
        created.clear()
        awaited.clear()
    }

    private fun ops(changed: Boolean, writer: WireWriter): ByteArray {
        if (changed) {
            for ((id, view) in views) apply(id, view, writer)
        } else {
            for (id in touched) views[id]?.let { apply(id, it, writer) }
        }
        touched.clear()
        created.clear()
        return writer.toByteArray()
    }

    /** Takes the newest rules. Returns whether they are other rules than before. */
    private fun follow(): Boolean {
        val next = rules()
        if (next === source) return false
        source = next
        val ready = next.rules.mapIndexed { place, rule -> Ready(rule, place) }
        named = ready.filter { it.name != null }.groupBy { it.name!! }
        unnamed = ready.filter { it.name == null }
        looksUp = next.rules.any { !it.alone }
        return true
    }

    // region Reading a batch

    private fun scan(bytes: ByteArray, length: Int) {
        val reader = WireReader(bytes, 0, length)
        val version = reader.u8()
        if (version != VERSION) throw WireException("UI batch version $version")

        while (!reader.atEnd) {
            val at = reader.pos
            when (val code = reader.u8()) {
                1 -> {
                    val id = reader.i32()
                    val kind = kind(reader.text(reader.u16()))
                    if (NodeIds.isOurs(id)) {
                        skipProps(reader)
                    } else {
                        if (views.size >= MAX_VIEWS) sweep()
                        val view = View(kind)
                        awaited.remove(id)?.let { view.parent = it }
                        views[id] = view
                        created += id
                        touched += id
                        props(reader, view)
                    }
                }

                2 -> {
                    val id = reader.i32()
                    val view = views[id]
                    if (view == null) {
                        skipProps(reader)
                    } else {
                        when (props(reader, view)) {
                            RENAMED -> touch(id)
                            RESET -> touched += id
                        }
                    }
                }

                3 -> {
                    val id = reader.i32()
                    val ids = reader.ints()
                    views[id]?.let { children(id, it, ids) }
                }

                // The core names every view that it takes away
                4 -> for (id in reader.ints()) {
                    views.remove(id)
                    awaited.remove(id)
                }
                5 -> reader.i32()
                6 -> if (reader.u8() != 0) reader.i32()
                7 -> {
                    reader.i32()
                    skip(reader, 0)
                }

                8 -> Unit
                9 -> reader.take(reader.count(4) * 4)
                10 -> {
                    val id = reader.i32()
                    val view = views[id]
                    val old = view?.children ?: EMPTY
                    // As Phoenix does: keep some children, drop some, put new ones in, and keep the rest
                    val out = ArrayList<Int>()
                    var cursor = 0L
                    repeat(reader.count(12)) {
                        val keep = reader.i32().coerceAtLeast(0)
                        val drop = reader.i32().coerceAtLeast(0)
                        for (i in cursor until minOf(cursor + keep, old.size.toLong())) out += old[i.toInt()]
                        cursor += keep.toLong() + drop
                        for (child in reader.ints()) out += child
                    }
                    for (i in cursor until old.size.toLong()) out += old[i.toInt()]
                    if (view != null) children(id, view, out.toIntArray())
                }

                // Each starts with a number. Op 11 ends there.
                11, 12, 13 -> {
                    reader.i32()
                    if (code == 12) reader.take(reader.count(4) * 4)
                    if (code == 13) repeat(reader.count(11)) {
                        reader.take(9)
                        reader.take(reader.u16())
                    }
                }

                else -> throw WireException("Unknown op $code at $at")
            }
        }
    }

    /** Phoenix has a few kinds, and every view names its own. One text per kind is enough. */
    private fun kind(name: String): String = kinds.getOrPut(name) { name }

    /**
     * Reads the props of a view of the core. Keeps its name and what the core gives the props that a style may set.
     * Returns [RENAMED] if the view has another name now, [RESET] if the core set a prop that a style holds, or 0.
     */
    private fun props(reader: WireReader, view: View): Int {
        var again = 0
        repeat(reader.u16()) {
            val key = reader.u16()
            when {
                key == nameKey -> {
                    val name = (reader.value() as? WireValue.Str)?.value
                    if (name != view.name) {
                        view.name = name
                        again = RENAMED
                    }
                }

                key in kept -> {
                    val value = reader.value()
                    val core = view.core ?: HashMap<Int, WireValue>().also { view.core = it }
                    // A value with a word list can't be sent again, so the styler doesn't keep it
                    if (value is WireValue.Null || holdsWords(value, 0)) core.remove(key) else core[key] = value
                    if (key in view.styled) {
                        // The core's value is on the view now. The style goes on top of it again.
                        view.styled = view.styled - key
                        if (again == 0) again = RESET
                    }
                }

                else -> skip(reader, 0)
            }
        }
        return again
    }

    private fun skipProps(reader: WireReader) = repeat(reader.u16()) {
        reader.take(2)
        skip(reader, 0)
    }

    /** Passes over a value without making anything of it. */
    private fun skip(reader: WireReader, depth: Int) {
        val at = reader.pos
        if (depth > WireValue.MAX_DEPTH) throw WireException("Nesting deeper than ${WireValue.MAX_DEPTH} at $at")
        when (val tag = reader.u8()) {
            0, 1, 2 -> Unit
            3 -> reader.take(4)
            4, 5 -> reader.take(8)
            6 -> reader.take(reader.count())
            7 -> repeat(reader.count()) { skip(reader, depth + 1) }
            8 -> repeat(reader.count(3)) {
                reader.take(2)
                skip(reader, depth + 1)
            }

            9 -> reader.take(16)
            10 -> repeat(reader.count(5)) {
                reader.take(reader.count())
                skip(reader, depth + 1)
            }

            11 -> reader.take(reader.count(4) * 4)
            12 -> {
                reader.take(4)
                val changes = reader.u16()
                if (changes > reader.remaining / 6) throw WireException("The word changes at $at are longer than the bytes")
                reader.take(changes * 6)
            }

            else -> throw WireException("Unknown tag $tag at $at")
        }
    }

    private fun holdsWords(value: WireValue, depth: Int): Boolean = when (value) {
        is WireValue.Words, is WireValue.WordPatch -> true
        is WireValue.Arr -> depth > WireValue.MAX_DEPTH || value.items.any { holdsWords(it, depth + 1) }
        is WireValue.Obj -> depth > WireValue.MAX_DEPTH || value.fields.any { holdsWords(it.second, depth + 1) }
        is WireValue.Dict -> depth > WireValue.MAX_DEPTH || value.entries.any { holdsWords(it.second, depth + 1) }
        else -> false
    }

    private fun children(id: Int, view: View, ids: IntArray) {
        view.children = ids
        for (child in ids) {
            val below = views[child]
            if (below == null) {
                // The core can name a view before it makes it
                if (!NodeIds.isOurs(child) && awaited.size < MAX_AWAITED) awaited[child] = id
                continue
            }
            if (below.parent == id) continue
            below.parent = id
            touch(child)
        }
    }

    /**
     * The styles look at a view again, as it has another parent or another name. So do the views below it where a
     * rule looks at the views above its own. What is new is looked at anyway.
     */
    private fun touch(id: Int) {
        touched += id
        if (!looksUp || id in created) return

        val waiting = ArrayDeque<Int>()
        waiting += id
        var left = MAX_VIEWS
        while (waiting.isNotEmpty() && left-- > 0) {
            val next = waiting.removeLast()
            for (child in (views[next] ?: continue).children) {
                // A view that moved to another parent since is not below this one anymore
                if (views[child]?.parent != next) continue
                if (touched.add(child)) waiting += child
            }
        }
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

    // region Rules

    /** Writes the op that brings [view] from the props it has from styles to the ones the rules give it now. */
    private fun apply(id: Int, view: View, writer: WireWriter) {
        val wanted = wanted(view)
        val had = view.styled
        if (wanted.isEmpty() && had.isEmpty()) return

        val props = ArrayList<Prop>()
        for ((key, value) in wanted) if (had[key] != value) props += Prop(key, value)
        for (key in had.keys) if (key !in wanted) props += Prop(key, view.core?.get(key) ?: WireValue.Null)
        view.styled = wanted
        if (props.isNotEmpty()) UiOps.write(writer, UiOp.Update(id, props))
    }

    /** The props that the rules give [view], by key. A later rule wins, as the bundle puts the rules in order. */
    private fun wanted(view: View): Map<Int, WireValue> {
        val byName = view.name?.let(named::get) ?: emptyList()
        if (byName.isEmpty() && unnamed.isEmpty()) return emptyMap()

        var out: LinkedHashMap<Int, WireValue>? = null
        // Both lists are in the order of the rules, so they go together like two sorted piles
        var a = 0
        var b = 0
        while (a < byName.size || b < unnamed.size) {
            val entry = if (b >= unnamed.size || (a < byName.size && byName[a].place < unnamed[b].place)) byName[a++] else unnamed[b++]
            if (!holds(entry.rule, view)) continue
            val props = entry.byKind.getOrPut(view.kind) { encode(entry.rule, view.kind) }
            if (props.isEmpty()) continue
            val into = out ?: LinkedHashMap<Int, WireValue>().also { out = it }
            for (prop in props) {
                val value = prop.value
                // Sides that the rule leaves alone stay as an earlier rule or the core has them
                into[prop.key] = if (value is WireValue.Arr) sides(value, into[prop.key] ?: view.core?.get(prop.key)) else value
            }
        }
        return out ?: emptyMap()
    }

    /** The four sides of [partial], with [below] where it names none. */
    private fun sides(partial: WireValue.Arr, below: WireValue?): WireValue.Rect {
        fun side(index: Int, from: (WireValue.Rect) -> Float): Float = when (val item = partial.items[index]) {
            is WireValue.I32 -> item.value.toFloat()
            is WireValue.F64 -> item.value.toFloat()
            else -> when (below) {
                is WireValue.Rect -> from(below)
                // One number for all four sides
                is WireValue.I32 -> below.value.toFloat()
                is WireValue.F64 -> below.value.toFloat()
                else -> 0f
            }
        }
        return WireValue.Rect(side(0) { it.left }, side(1) { it.top }, side(2) { it.right }, side(3) { it.bottom })
    }

    /** The props of a rule as Phoenix reads them, for a kind of view. Only what a style may set there. */
    private fun encode(rule: StyleRule, kind: String): List<Prop> {
        val out = ArrayList<Prop>()
        fun add(props: Map<String, Any?>, allowed: Map<Int, StyleProp>) {
            if (props.isEmpty()) return
            for (prop in encoder.update(kind, props)) {
                if (allowed[prop.key]?.takes(prop.value) == true) out += prop
            }
        }
        add(rule.box, box)
        if (kind in StyleProp.TEXT_KINDS) add(rule.text, text)
        if (kind == StyleProp.IMAGE_KIND) add(rule.image, image)
        return out
    }

    private fun holds(rule: StyleRule, view: View): Boolean {
        val compounds = rule.compounds
        val last = compounds.size - 1
        if (!compounds[last].holds(view.kind, view.name)) return false
        budget = MAX_STEPS
        return holdsAbove(compounds, last, view)
    }

    /** Whether the steps before [at] hold on the views above [view]. */
    private fun holdsAbove(compounds: List<StyleCompound>, at: Int, view: View): Boolean {
        if (at == 0) return true
        val child = compounds[at].child
        var above = views[view.parent]
        var steps = 0
        while (above != null && steps++ < MAX_DEPTH) {
            // A rule that needs more steps than any real one holds for no view
            if (budget-- <= 0) return false
            if (compounds[at - 1].holds(above.kind, above.name) && holdsAbove(compounds, at - 1, above)) return true
            if (child) return false
            above = views[above.parent]
        }
        return false
    }

    // endregion

    companion object {
        private const val VERSION = 1
        private const val NONE = -1
        private val EMPTY = IntArray(0)

        /** What [props] found: the view has another name, or the core set a prop that a style holds. */
        private const val RENAMED = 2
        private const val RESET = 1

        /** More views than any screen has. */
        private const val MAX_VIEWS = 200_000

        /** How far up a rule looks. Phoenix's screens are much flatter. */
        private const val MAX_DEPTH = 256

        /** Views above one that a rule looks at, over all of its steps. */
        private const val MAX_STEPS = 4096

        /** Views that are named before they come. Past it, the styler takes the next ones as they come. */
        private const val MAX_AWAITED = 50_000

        private fun keys(table: PropTable, props: Map<String, StyleProp>): Map<Int, StyleProp> =
            props.entries.mapNotNull { (name, kind) -> table.keyOrNull(name)?.let { it to kind } }.toMap()
    }
}
