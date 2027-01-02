package app.duskcord.xposed.phoenix.style

import app.duskcord.xposed.phoenix.HiddenViews
import app.duskcord.xposed.phoenix.ScreenSurvey
import app.duskcord.xposed.phoenix.discord.MessageFact
import app.duskcord.xposed.phoenix.discord.MessageFacts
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
import java.util.concurrent.ConcurrentHashMap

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
 * - A view that a script hides stays hidden, see [HiddenViews].
 * - Duskcord's own views are left alone. The bundle styles them as in the other client.
 *
 * A message rule asks about the message that a view shows, such as who wrote it. Phoenix names the parts of a
 * message after the message, `message.content:<id>`, and the row around them `message-row`. So the styler knows the
 * message of a view, and [facts] knows who wrote it, see [MessageFacts]. For a message that nothing told, the rows on
 * screen tell the author of most, see [MessageRows]. A view whose message is not known yet waits, and the styler
 * looks at it again when something new is known.
 *
 * Plugins can mark messages, see [MessageMark]. A mark goes on top of what the rules say for the row.
 *
 * Everything here runs on the thread of Phoenix's core. Of the views, two things leave this class, for the page of
 * the styles: how many views have a style, and the names that Discord's code gave its views, see [names]. Nothing
 * goes to the log.
 */
internal class PhoenixStyler(
    table: PropTable,
    private val facts: MessageFacts? = null,
    private val marked: () -> Map<Long, MessageMark> = { emptyMap() },
    private val hidden: HiddenViews = HiddenViews(),
    private val rules: () -> StyleSet,
) {
    /** A rule with its place among the rules, and its props as Phoenix reads them, which differ by the kind of view. */
    private class Ready(val rule: StyleRule, val place: Int) {
        val byKind = HashMap<String, List<Prop>>()

        /** The name that a view must have for the rule, if the rule asks for exactly one. */
        val name: String? = rule.compounds.last().names.firstOrNull { it.operator == "=" && !it.ignoreCase }?.value
    }

    private val views = HashMap<Int, KeptView>()
    private val rows = MessageRows(views)
    private val nameKey = table.keyOrNull("accessibilityId")
    private val addressKey = table.keyOrNull("uri")
    private val hiddenKey = table.keyOrNull("hidden")
    private val opacityKey = table.keyOrNull("opacity")
    private val kept: Map<Int, StyleProp> = StyleProp.ALL.entries.mapNotNull { (name, kind) -> table.keyOrNull(name)?.let { it to kind } }.toMap()
    private val box = keys(table, StyleProp.BOX)
    private val text = keys(table, StyleProp.TEXT)
    private val image = keys(table, StyleProp.IMAGE)
    private val borderKey = table.keyOrNull("borderWidth")
    private val borderSidesKey = table.keyOrNull("borderSides")
    private val encoder = JsProps(table)
    private val kinds = HashMap<String, String>()

    /** The rules that the views on screen follow. */
    private var source: StyleSet? = null

    /** The rules that ask for a view of one name, by that name, and all the others. Both in the order of the rules. */
    private var named: Map<String, List<Ready>> = emptyMap()
    private var unnamed: List<Ready> = emptyList()

    /** Whether a rule looks at the views above the one it changes. */
    private var looksUp = false

    /** Whether a rule asks about the message that a view shows. */
    private var asksMessages = false

    /** The marks that the rows on screen follow, and the props that each one gives the row of its message. */
    private var markSource: Map<Long, MessageMark> = emptyMap()
    private var marks: Map<Long, Map<Int, WireValue>> = emptyMap()

    /** Whether the styler has to know which message a row shows. */
    private val followsRows: Boolean get() = asksMessages || marks.isNotEmpty()

    /** The views that a rule could not decide, as nothing told their message yet. */
    private val waiting = HashSet<Int>()

    /** What [facts] knew when the views that wait were looked at last. */
    private var factsSeen = -1

    /** The views whose children changed in the batch, or whose picture shows another user now. */
    private val shifted = HashSet<Int>()

    /** The view that the rules are asked about now, and the row whose message is known, with that message. */
    private var subject = NONE
    private var rowAsked = NONE
    private var rowMessage = 0L

    /** How many views wait for their message. Read from other threads, to know whether news is worth a look. */
    @Volatile
    var waitingViews = 0
        private set

    /** The views that the styles have to look at again, and the ones among them that are new. */
    private val touched = LinkedHashSet<Int>()
    private val created = HashSet<Int>()

    /** Views that a parent named before they came, with that parent. */
    private val awaited = HashMap<Int, Int>()

    /** Steps that a rule has left to look for the views above one. */
    private var budget = 0

    /** How many views the styler keeps. */
    val size: Int get() = views.size

    /** How many views have a prop from a style. Kept as a number, so another thread can ask. */
    @Volatile
    var styledViews = 0
        private set

    /** The names that views had in this run, with a long number as `#`, each with the kind of the first such view. */
    private val seenNames = ConcurrentHashMap<String, String>()

    /**
     * The names that Discord's code gave the views of this run, in the order of the alphabet, each with the kind of
     * view. They are what a rule can find a view by, so the page of the styles offers them. A name with other letters
     * than Discord's code uses is left out, as for the log, see [ScreenSurvey.printable]. Any thread can ask.
     */
    fun names(): List<Pair<String, String>> = seenNames.entries.map { it.key to it.value }.sortedBy { it.first }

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
        followMarks()
        scan(bytes, length)
        findRows()
        return ops(changed, WireWriter()).takeIf { it.isNotEmpty() }
    }

    /**
     * A batch that brings the views on screen up to the rules, for when no batch of the core is at hand. Null if no
     * view changes.
     */
    fun refresh(): ByteArray? {
        val writer = WireWriter()
        writer.u8(VERSION)
        val changed = follow()
        followMarks()
        findRows()
        return ops(changed, writer).takeIf { it.size > 1 }
    }

    /** A new core starts with no views. */
    fun reset() {
        styledViews = 0
        hidden.byStyles.clear()
        hidden.opacities.clear()
        views.clear()
        touched.clear()
        created.clear()
        awaited.clear()
        waiting.clear()
        shifted.clear()
        waitingViews = 0
    }

    private fun ops(changed: Boolean, writer: WireWriter): ByteArray {
        if (changed) {
            for ((id, view) in views) apply(id, view, writer)
        } else {
            for (id in touched) views[id]?.let { apply(id, it, writer) }
        }
        touched.clear()
        created.clear()
        waitingViews = waiting.size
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
        asksMessages = facts != null && next.rules.any { rule -> rule.compounds.any { it.message != null } }
        // Every view is asked again, so the ones that wait are found again
        waiting.clear()
        return true
    }

    /** Takes the newest marks. The rows on screen are looked at again when they are others than before. */
    private fun followMarks() {
        val next = marked()
        if (next === markSource) return
        markSource = next
        marks = next.mapValues { (_, mark) -> props(mark) }.filterValues { it.isNotEmpty() }
        for ((id, view) in views) if (view.name == MessageRows.ROW) touched += id
    }

    /** What a mark gives the row of its message, as Phoenix reads it. */
    private fun props(mark: MessageMark): Map<Int, WireValue> {
        val wanted = HashMap<String, Any?>()
        mark.background?.let { wanted["background"] = it }
        mark.edge?.let {
            wanted["borderColor"] = it
            wanted["borderSides"] = listOf(0, 0, 0, MessageMark.EDGE_WIDTH)
        }
        return encoder.update(ROW_KIND, wanted).filter { box[it.key]?.takes(it.value) == true }.associate { it.key to it.value }
    }

    /**
     * Brings the rows of messages among the views that the styles look at again. A row shows the message of the parts
     * in it, so it has another message when a part in it came, went or got another name. And the views that waited
     * for their message are looked at again when something new is known of messages.
     */
    private fun findRows() {
        if (!followsRows) {
            shifted.clear()
            return
        }
        val version = facts?.version ?: 0
        if (version != factsSeen) {
            factsSeen = version
            touched += waiting
            waiting.clear()
        }
        if (touched.isEmpty() && shifted.isEmpty()) return

        val found = ArrayList<Int>()
        for (id in touched) rows.above(id)?.let(found::add)
        for (id in shifted) rows.above(id)?.let(found::add)
        shifted.clear()
        touched += found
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
                        val view = KeptView(kind)
                        awaited.remove(id)?.let { view.parent = it }
                        views.put(id, view)?.let { forget(id, it) }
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
                        val user = view.user
                        when (props(reader, view)) {
                            RENAMED -> touch(id)
                            RESET -> touched += id
                        }
                        if (followsRows && view.user != user) shifted += id
                    }
                }

                3 -> {
                    val id = reader.i32()
                    val ids = reader.ints()
                    views[id]?.let { children(id, it, ids) }
                }

                // The core names every view that it takes away
                4 -> {
                    val ids = reader.ints()
                    if (followsRows) {
                        // A row that loses a part of its message shows another message, or none. Looked up while
                        // the views between the part and its row are still known.
                        for (id in ids) if (views[id]?.name?.startsWith(MessageRows.PART) == true) rows.above(id)?.let(touched::add)
                    }
                    for (id in ids) {
                        views.remove(id)?.let { forget(id, it) }
                        awaited.remove(id)
                    }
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

    /** A view that is gone counts no more among the views with a style. */
    private fun forget(id: Int, view: KeptView) {
        hidden.byStyles -= id
        hidden.opacities -= id
        if (view.styled.isNotEmpty()) styledViews--
    }

    private fun noteName(kind: String, name: String) {
        if (seenNames.size >= MAX_NAMES) return
        seenNames.putIfAbsent(ScreenSurvey.printable(name) ?: return, kind)
    }

    /**
     * Reads the props of a view of the core. Keeps its name, the user that its picture shows, and what the core gives
     * the props that a style may set. Returns [RENAMED] if the view has another name now, [RESET] if the core set a
     * prop that a style holds, or 0.
     */
    private fun props(reader: WireReader, view: KeptView): Int {
        var again = 0
        repeat(reader.u16()) {
            val key = reader.u16()
            when {
                key == nameKey -> {
                    val name = (reader.value() as? WireValue.Str)?.value
                    if (name != view.name) {
                        view.name = name
                        again = RENAMED
                        if (name != null) noteName(view.kind, name)
                    }
                }

                key == addressKey && view.kind == StyleProp.IMAGE_KIND ->
                    view.user = (reader.value() as? WireValue.Str)?.value?.let(MessageRows::userIn) ?: 0

                key in kept -> {
                    val value = reader.value()
                    val core = view.core ?: HashMap<Int, WireValue>().also { view.core = it }
                    // A value with a word list can't be sent again, so the styler doesn't keep it
                    if (value is WireValue.Null || holdsWords(value, 0)) core.remove(key) else core[key] = value
                    if (key in view.styled) {
                        // The core's value is on the view now. The style goes on top of it again.
                        view.styled = view.styled - key
                        if (view.styled.isEmpty()) styledViews--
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

    private fun children(id: Int, view: KeptView, ids: IntArray) {
        view.children = ids
        if (followsRows) shifted += id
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
        styledViews = views.values.count { it.styled.isNotEmpty() }
        hidden.byStyles.keys.retainAll(views.keys)
        hidden.opacities.keys.retainAll(views.keys)
        if (views.size >= MAX_VIEWS) throw WireException("More views than Duskcord keeps")
    }

    // endregion

    // region Rules

    /** Writes the op that brings [view] from the props it has from styles to the ones the rules give it now. */
    private fun apply(id: Int, view: KeptView, writer: WireWriter) {
        val wanted = wanted(id, view)
        val had = view.styled
        val hides = (hiddenKey?.let(wanted::get) as? WireValue.Bool)?.value
        if (hides != null) hidden.byStyles[id] = hides else hidden.byStyles -= id
        val isWindow = view.kind in HiddenViews.WINDOW_KINDS
        if (isWindow) {
            val opacity = opacityKey?.let(wanted::get)
            if (opacity != null) hidden.opacities[id] = opacity else hidden.opacities -= id
        }
        if (wanted.isEmpty() && had.isEmpty()) return

        val props = ArrayList<Prop>()
        fun add(key: Int, value: WireValue) {
            val isHeld = id in hidden.byScripts
            props += Prop(
                key,
                when {
                    isHeld && key == hiddenKey -> WireValue.Bool(true)
                    isHeld && isWindow && key == opacityKey -> WireValue.F64(0.0)
                    else -> value
                },
            )
        }
        for ((key, value) in wanted) if (had[key] != value) add(key, value)
        for (key in had.keys) if (key !in wanted) add(key, view.core?.get(key) ?: WireValue.Null)
        if (had.isEmpty() != wanted.isEmpty()) styledViews += if (wanted.isEmpty()) -1 else 1
        view.styled = wanted
        if (props.isNotEmpty()) UiOps.write(writer, UiOp.Update(id, props))
    }

    /** The props that the styles give [view], by key: what the rules say, and the mark of a message on top. */
    private fun wanted(id: Int, view: KeptView): Map<Int, WireValue> {
        val ruled = ruled(id, view)
        if (marks.isEmpty() || view.name != MessageRows.ROW) return ruled
        val mark = marks[rows.message(id)] ?: return ruled
        return ruled + mark
    }

    /** The props that the rules give [view], by key. A later rule wins, as the bundle puts the rules in order. */
    private fun ruled(id: Int, view: KeptView): Map<Int, WireValue> {
        val byName = view.name?.let(named::get) ?: emptyList()
        if (byName.isEmpty() && unnamed.isEmpty()) return emptyMap()

        subject = id
        rowAsked = NONE
        var out: LinkedHashMap<Int, WireValue>? = null
        // Both lists are in the order of the rules, so they go together like two sorted piles
        var a = 0
        var b = 0
        while (a < byName.size || b < unnamed.size) {
            val entry = if (b >= unnamed.size || (a < byName.size && byName[a].place < unnamed[b].place)) byName[a++] else unnamed[b++]
            if (!holds(entry.rule, id, view)) continue
            val props = entry.byKind.getOrPut(view.kind) { encode(entry.rule, view.kind) }
            if (props.isEmpty()) continue
            val into = out ?: LinkedHashMap<Int, WireValue>().also { out = it }
            fun before(key: Int?): WireValue? = key?.let { into[it] ?: view.core?.get(it) }
            for (prop in props) {
                val value = prop.value
                // Sides that the rule leaves alone stay as an earlier rule or the core has them
                into[prop.key] = when {
                    value !is WireValue.Arr -> value
                    prop.key == borderSidesKey -> borders(value, before(borderSidesKey), before(borderKey))
                    else -> sides(value, before(prop.key))
                }
                // Phoenix draws the sides where a view has both, so the whole border takes their place
                if (prop.key == borderKey && borderSidesKey != null && before(borderSidesKey) != null) into[borderSidesKey] = WireValue.Null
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

    /** The borders of the four sides of [partial]. Where it names none, those of [below] or else the [whole] border. */
    private fun borders(partial: WireValue.Arr, below: WireValue?, whole: WireValue?): WireValue.Arr {
        val rest = when (whole) {
            is WireValue.I32, is WireValue.F64 -> whole
            else -> WireValue.I32(0)
        }
        val sides = (below as? WireValue.Arr)?.items?.takeIf { it.size == partial.items.size }
        return WireValue.Arr(partial.items.mapIndexed { side, width -> if (width is WireValue.Null) sides?.get(side) ?: rest else width })
    }

    /** The props of a rule as Phoenix reads them, for a kind of view. Only what a style may set there. */
    private fun encode(rule: StyleRule, kind: String): List<Prop> {
        val out = ArrayList<Prop>()
        val isWindow = kind in HiddenViews.WINDOW_KINDS
        fun add(props: Map<String, Any?>, allowed: Map<Int, StyleProp>) {
            if (props.isEmpty()) return
            for (prop in encoder.update(kind, props)) {
                if (isWindow && hides(prop)) continue
                if (allowed[prop.key]?.takes(prop.value) == true) out += prop
            }
        }
        add(rule.box, box)
        if (kind in StyleProp.TEXT_KINDS) add(rule.text, text)
        if (kind == StyleProp.IMAGE_KIND) add(rule.image, image)
        return out
    }

    /** Whether nobody sees a view with [prop]. A window like that would still take every touch. */
    private fun hides(prop: Prop): Boolean = when (prop.key) {
        hiddenKey -> true
        opacityKey -> when (val value = prop.value) {
            is WireValue.I32 -> value.value < MIN_WINDOW_OPACITY
            is WireValue.F64 -> value.value < MIN_WINDOW_OPACITY
            else -> false
        }

        else -> false
    }

    private fun holds(rule: StyleRule, id: Int, view: KeptView): Boolean {
        val compounds = rule.compounds
        val last = compounds.size - 1
        if (!holdsAt(compounds[last], id, view)) return false
        budget = MAX_STEPS
        return holdsAbove(compounds, last, view)
    }

    /** Whether the steps before [at] hold on the views above [view]. */
    private fun holdsAbove(compounds: List<StyleCompound>, at: Int, view: KeptView): Boolean {
        if (at == 0) return true
        val child = compounds[at].child
        var id = view.parent
        var above = views[id]
        var steps = 0
        while (above != null && steps++ < MAX_DEPTH) {
            // A rule that needs more steps than any real one holds for no view
            if (budget-- <= 0) return false
            if (holdsAt(compounds[at - 1], id, above) && holdsAbove(compounds, at - 1, above)) return true
            if (child) return false
            id = above.parent
            above = views[id]
        }
        return false
    }

    /** Whether one step of a selector holds for the view [id]: its kind, its name and the message that it shows. */
    private fun holdsAt(compound: StyleCompound, id: Int, view: KeptView): Boolean {
        if (!compound.holds(view.kind, view.name)) return false
        val test = compound.message ?: return true
        return holdsMessage(test, id, view)
    }

    /**
     * Whether the message that the view [id] shows passes [test]. A view that shows no message passes none. While
     * nothing told what the test asks, the view that the rules are asked about waits, and nothing holds for it.
     */
    private fun holdsMessage(test: MessageTest, id: Int, view: KeptView): Boolean {
        val facts = facts ?: return false
        val message = if (view.name == MessageRows.ROW) messageOfRow(id) else MessageRows.messageIn(view.name)
        if (message == 0L) return false

        val fact = facts.of(message) ?: if (test.asksMore) null else authorOnScreen(id, message, facts)
        if (fact == null || (test.asksMore && !fact.full) || (test.asksMe && facts.me == 0L) ||
            (test.asksGuild && facts.guildOf(fact.channel) == null)
        ) {
            if (waiting.size < MAX_WAITING) waiting += subject
            return false
        }
        return test.holds(fact, facts)
    }

    private fun messageOfRow(id: Int): Long {
        if (rowAsked != id) {
            rowAsked = id
            rowMessage = rows.message(id)
        }
        return rowMessage
    }

    /** What the rows on screen tell of [message], which the view [id] shows. It stays known when the rows go. */
    private fun authorOnScreen(id: Int, message: Long, facts: MessageFacts): MessageFact? {
        val row = rows.above(id) ?: return null
        val author = rows.author(row, message) { facts.of(it)?.author ?: 0 }
        if (author == 0L) return null
        return MessageFact.by(author).also { facts.put(message, it) }
    }

    // endregion

    companion object {
        private const val VERSION = 1
        private const val NONE = KeptView.NONE

        /** The kind of view that Phoenix has for the row of a message. */
        private const val ROW_KIND = "view"

        /** A style that makes a window more see-through than this leaves it as it is, as nobody would see it. */
        private const val MIN_WINDOW_OPACITY = 0.1
        private val EMPTY = KeptView.EMPTY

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

        /** Views that wait for their message at one time. A screen of messages has far fewer. */
        private const val MAX_WAITING = 2000

        /** Names that the page of the styles can offer. Phoenix's screens have a few hundred. */
        const val MAX_NAMES = 800

        private fun keys(table: PropTable, props: Map<String, StyleProp>): Map<Int, StyleProp> =
            props.entries.mapNotNull { (name, kind) -> table.keyOrNull(name)?.let { it to kind } }.toMap()
    }
}
