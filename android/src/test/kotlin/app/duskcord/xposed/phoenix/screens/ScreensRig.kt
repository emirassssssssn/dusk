package app.duskcord.xposed.phoenix.screens

import app.duskcord.xposed.phoenix.HiddenViews
import app.duskcord.xposed.phoenix.js.FakePhoenix
import app.duskcord.xposed.phoenix.js.JsBatch
import app.duskcord.xposed.phoenix.js.JsLink
import app.duskcord.xposed.phoenix.js.JsViews
import app.duskcord.xposed.phoenix.ui.BackEntry
import app.duskcord.xposed.phoenix.ui.ChildEdit
import app.duskcord.xposed.phoenix.ui.Prop
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.ViewEvent
import app.duskcord.xposed.phoenix.wire.WireValue
import app.duskcord.xposed.phoenix.wire.WireWriter

/**
 * Stands in for Phoenix's core in the tests of the screens. It writes batches as the core does, and keeps the
 * children that it gave every view, so it changes them with an edit of the list it knows, as the core does.
 */
internal class FakeCore(private val table: PropTable) {
    private val lists = HashMap<Int, IntArray>()

    fun batch(build: Batch.() -> Unit): ByteArray = Batch().apply(build).bytes()

    /** The children that the core thinks the view [id] has. */
    fun list(id: Int): List<Int> = lists[id]?.toList().orEmpty()

    inner class Batch {
        private val writer = WireWriter().apply { u8(UiOps.VERSION) }

        private fun props(props: Array<out Pair<String, WireValue>>) = props.map { (name, value) -> Prop(table.key(name), value) }

        fun create(id: Int, kind: String = "view", vararg props: Pair<String, WireValue>) =
            UiOps.write(writer, UiOp.Create(id, kind, props(props)))

        /** A view with the name [name], as Discord's code gives some of its views. */
        fun named(id: Int, name: String, kind: String = "view", vararg props: Pair<String, WireValue>) =
            create(id, kind, "accessibilityId" to WireValue.Str(name), *props)

        fun update(id: Int, vararg props: Pair<String, WireValue>) = UiOps.write(writer, UiOp.Update(id, props(props)))

        /** Moves a prop of the view in an animation, whose program only makes sense in this batch. Duskcord's ops carry none. */
        fun animate(id: Int, name: String) {
            writer.u8(2)
            writer.i32(id)
            writer.u16(1)
            writer.u16(table.key(name))
            writer.value(WireValue.Words(intArrayOf(1, 2)))
        }

        /** Gives the view another name, or takes its name off with null. */
        fun rename(id: Int, name: String?) = update(id, "accessibilityId" to (name?.let { WireValue.Str(it) } ?: WireValue.Null))

        /** Gives the view all its children as one list. */
        fun children(id: Int, vararg ids: Int) {
            lists[id] = ids
            UiOps.write(writer, UiOp.Children(id, ids))
        }

        /** Changes the children of the view to [ids] with an edit of the list that the core knows. */
        fun edit(id: Int, vararg ids: Int) {
            val old = lists[id] ?: IntArray(0)
            var same = 0
            while (same < old.size && same < ids.size && old[same] == ids[same]) same++
            var tail = 0
            while (tail < old.size - same && tail < ids.size - same && old[old.size - 1 - tail] == ids[ids.size - 1 - tail]) tail++
            val edit = ChildEdit(same, old.size - same - tail, ids.copyOfRange(same, ids.size - tail))
            lists[id] = ids
            UiOps.write(writer, UiOp.ChildEdits(id, listOf(edit)))
        }

        /** An edit as the core would never send it, for a Phoenix whose list differs from the core's. */
        fun rawEdit(id: Int, keep: Int, del: Int, vararg ins: Int) = UiOps.write(writer, UiOp.ChildEdits(id, listOf(ChildEdit(keep, del, ins))))

        /** Takes a view away, with the views inside it: the first id is the view, the others are inside it. */
        fun delete(vararg ids: Int) {
            ids.forEach(lists::remove)
            UiOps.write(writer, UiOp.Delete(ids))
        }

        /** The op `root`. With 0, the core starts all its views anew. */
        fun root(id: Int) {
            writer.u8(5)
            writer.i32(id)
            if (id == 0) lists.clear()
        }

        /** The core takes a view back that it took away. */
        fun revive(id: Int) {
            writer.u8(11)
            writer.i32(id)
        }

        /** The op that asks Phoenix for a frame, which carries nothing. */
        fun frame() = writer.u8(8)

        /**
         * One of each op that the screens only read past: focus on a view and on none, a scroll, motion, a list that
         * hands rows on, and a plan for the back button.
         */
        fun others() {
            writer.u8(6); writer.u8(1); writer.i32(7)
            writer.u8(6); writer.u8(0)
            writer.u8(7); writer.i32(1); writer.value(WireValue.F64(3.0))
            writer.u8(9); writer.ints(intArrayOf(5, 6, 7))
            writer.u8(12); writer.i32(4); writer.ints(intArrayOf(1, 2))
            writer.u8(13); writer.i32(4); writer.i32(1); writer.bytes(ByteArray(9)); writer.shortText("back")
        }

        /** What the back button closes from now on, the one on top first. */
        fun back(version: Int, vararg entries: BackEntry) = UiOps.write(writer, UiOp.BackEntries(version, entries.toList()))

        /** An op that no Phoenix knows. */
        fun unknown() = writer.u8(99)

        fun bytes(): ByteArray = writer.toByteArray()
    }
}

/**
 * The screens with everything around them: the core that sends batches, Phoenix's Java side that keeps the views,
 * the thread of the core as a list of work, and the JS engine as lists of what it heard. It does what
 * `PhoenixBridge` does in the app, on the thread of the test.
 */
internal class ScreensRig(
    val table: PropTable = FakePhoenix.phoenixTable(),
    guard: ScreensGuard? = null,
    off: Boolean = false,
    start: Boolean = true,
) {
    val java = FakeJava(table)
    val core = FakeCore(table)
    val infos = ArrayList<String>()
    val warnings = ArrayList<String>()
    var now = 1_000_000L
    val hidden = HiddenViews()
    val screens = PhoenixScreens(infos::add, warnings::add, hidden) { now }
    val ids = JsViews()

    /** Views of the core whose children another part of Duskcord keeps. */
    val reserved = HashSet<Int>()

    /** The items of the `views` messages that JS got, in order. */
    val heard = ArrayList<List<Any?>>()

    /** The surfaces that JS was told to end. */
    val gone = ArrayList<Int>()

    /** The events on views of grafts that JS got: the view of JS, the event and its payload as JSON. */
    val events = ArrayList<Triple<Int, String, String?>>()

    /** The events that Duskcord handed to Phoenix's core. */
    val injected = ArrayList<ViewEvent>()

    /** Whether Phoenix takes an event that Duskcord hands it. */
    var injects = true

    /** How many batches of the core went to Phoenix with other bytes than the core wrote. */
    var rewritten = 0
        private set

    /** Work that waits for the thread of the core, with the time it is due. */
    private val work = ArrayList<Pair<Long, () -> Unit>>()

    val link = object : JsLink {
        override val failed = false

        override fun event(view: Int, name: String, payload: String?) {
            events += Triple(view, name, payload)
        }

        override fun back(surfaces: List<Int>) = Unit

        override fun gone(surfaces: List<Int>) {
            gone += surfaces
        }

        override fun theme(light: Boolean) = Unit

        override fun broke(reason: String) = Unit

        @Suppress("UNCHECKED_CAST")
        override fun views(items: List<Any?>) {
            for (item in items) heard += item as List<Any?>
        }
    }

    init {
        screens.js = link
        screens.host = object : PhoenixScreens.Host {
            override fun send(ops: List<UiOp>) {
                if (ops.isNotEmpty()) java.apply(UiOps.encode(ops))
            }

            override fun later(delayMs: Long, work: () -> Unit) {
                this@ScreensRig.work += (now + delayMs) to work
            }

            override fun inject(body: ByteArray): Boolean {
                if (!injects) return false
                injected += ViewEvent.decode(body) ?: error("Duskcord handed Phoenix an event that can't be read")
                return true
            }

            override fun reserved(view: Int) = view in reserved
        }
        if (start) screens.start(table, ids, guard, off)
    }

    fun key(name: String) = table.key(name)

    /** A batch of Phoenix's core on its way to Phoenix's Java side. */
    fun core(build: FakeCore.Batch.() -> Unit) = give(core.batch(build))

    /** The bytes of a batch of Phoenix's core on their way to Phoenix's Java side, as the hook of `applyOps` passes them. */
    fun give(bytes: ByteArray) {
        val rewrite = screens.read(bytes, bytes.size)
        rewrite?.before?.let { java.apply(it) }
        if (rewrite?.batch != null) rewritten++
        var batch = rewrite?.batch ?: bytes
        rewrite?.after?.let { batch += it }
        java.apply(batch)
    }

    /** What JS drew for a graft, as the engine sends it. */
    fun js(json: String) {
        val ops = screens.jsBatch(JsBatch.parse(json))
        if (ops.isNotEmpty()) java.apply(UiOps.encode(ops))
    }

    /** Which time of the core's views it is, as JS learns it. */
    val epoch: Int get() = screens.status()["epoch"] as Int

    /**
     * A batch for the graft [surface], as the layer writes it: [ops] are its ops and [place] the fields of its place,
     * both as JSON without the brackets around them.
     */
    fun graft(surface: Int, ops: String = "", place: String? = null, epoch: Int = this.epoch, closed: Boolean = false) {
        val fields = ArrayList<String>()
        fields += "\"s\":$surface"
        fields += "\"k\":\"graft\""
        fields += "\"e\":$epoch"
        if (place != null) fields += place
        if (closed) fields += "\"x\":true"
        fields += "\"o\":[$ops]"
        js("{${fields.joinToString(",")}}")
    }

    /** The fields of a place for [graft]: in [parent], at [side], beside or tied to [anchor], with the names that JS saw. */
    fun place(parent: Int, side: String? = null, anchor: Int? = null, parentName: String? = null, anchorName: String? = null): String {
        val fields = ArrayList<String>()
        fields += "\"p\":$parent"
        if (anchor != null) fields += "\"a\":$anchor"
        if (side != null) fields += "\"w\":\"$side\""
        if (parentName != null) fields += "\"pn\":\"$parentName\""
        if (anchorName != null) fields += "\"an\":\"$anchorName\""
        return fields.joinToString(",")
    }

    /** The ops of a graft that shows one text: the view [view] of JS with [text], on top. */
    fun label(text: String, view: Int = 1) = "[\"c\",$view,\"text\",{\"text\":\"$text\"}],[\"r\",[$view]]"

    /**
     * The screen of a chat, as far as the tests need it: a list of messages, and a bar with the message box and the
     * buttons around it.
     */
    fun chat() = core {
        create(ROOT)
        create(MESSAGES, "list", "first" to WireValue.I32(0))
        create(BAR)
        named(PLUS, "composer.plus")
        named(BOX, "composer", "input")
        named(GIFT, "composer.gift")
        named(SEND, "composer.send")
        children(BAR, PLUS, BOX, GIFT, SEND)
        children(ROOT, MESSAGES, BAR)
        root(ROOT)
    }

    /** Lets [ms] pass, and runs the work for the thread of the core that is due by then. */
    fun advance(ms: Long = 0) {
        now += ms
        while (true) {
            val due = work.filter { it.first <= now }.minByOrNull { it.first } ?: return
            work.remove(due)
            due.second()
        }
    }

    /** How much work waits for the thread of the core. */
    val waiting: Int get() = work.size

    /** An event of a view, as Phoenix's Java side sends it on its main thread. Returns whether Duskcord kept it from the core. */
    fun event(node: Int, name: String, payload: WireValue = WireValue.Obj(emptyList())): Boolean =
        screens.take(ViewEvent(node, key(name), payload))

    /** A payload with one field. */
    fun field(name: String, value: WireValue) = WireValue.Obj(listOf(key(name) to value))

    /** The view of Duskcord's that shows the text [text], by the id that Phoenix knows it by. */
    fun own(text: String): Int = java.own.single { java.text(it.id) == text }.id

    /** The items that JS heard of one kind: `+`, `-`, `e`, `r` or `x`. */
    fun heard(kind: String): List<List<Any?>> = heard.filter { it[0] == kind }

    companion object {
        const val ROOT = 1
        const val MESSAGES = 10
        const val BAR = 20
        const val PLUS = 21
        const val BOX = 22
        const val GIFT = 23
        const val SEND = 24
    }
}
