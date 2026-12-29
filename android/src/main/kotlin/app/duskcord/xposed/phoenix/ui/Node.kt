package app.duskcord.xposed.phoenix.ui

import app.duskcord.xposed.phoenix.wire.WireValue

/** What a press on one of Duskcord's views does. The screen that drew the view decides what it means. */
internal interface Press

/**
 * A view that Duskcord draws in Phoenix, with its props by name.
 *
 * [mark] names a place in a layout, such as the content of a page. 0 means none.
 */
internal class Node(val kind: String, val mark: Int = 0) {
    val props = LinkedHashMap<String, WireValue>()
    val kids = ArrayList<Node>()

    /** What a press on this view, or on a view inside it, does. */
    var press: Press? = null

    /** Given when the node is built, see [NodeBuilder]. */
    var id = 0
        internal set

    operator fun get(name: String): WireValue? = props[name]

    /** Sets a prop, or removes it with null. */
    operator fun set(name: String, value: WireValue?) {
        if (value == null) props.remove(name) else props[name] = value
    }

    fun find(mark: Int): Node? = if (this.mark == mark) this else kids.firstNotNullOfOrNull { it.find(mark) }

    /** The ids of this node and all nodes inside it, once built. */
    fun ids(): List<Int> = buildList { collectIds(this) }

    private fun collectIds(into: MutableList<Int>) {
        into += id
        kids.forEach { it.collectIds(into) }
    }
}

/** Gives Duskcord's views their ids, far above the ones that Phoenix's core counts up from 0. */
internal class NodeIds(first: Int = FIRST) {
    private var next = first

    fun take() = next++

    companion object {
        const val FIRST = 0x5000_0000

        fun isOurs(id: Int) = id >= FIRST
    }
}

/** Turns nodes into the ops that create them. A view's children come before it, as Phoenix's core sends them. */
internal class NodeBuilder(private val table: PropTable, private val ids: NodeIds) {
    /** The press of each built view, its own or the one of the nearest view around it. */
    val presses = HashMap<Int, Press>()

    /** Names that Phoenix's prop table lacks. Their props stay out. */
    val missing = LinkedHashSet<String>()

    fun build(node: Node, ops: MutableList<UiOp>, inherited: Press? = null): Int {
        val press = node.press ?: inherited
        val kids = node.kids.map { build(it, ops, press) }
        node.id = ids.take()
        if (press != null) presses[node.id] = press
        ops += UiOp.Create(node.id, node.kind, props(node))
        if (kids.isNotEmpty()) ops += UiOp.Children(node.id, kids.toIntArray())
        return node.id
    }

    private fun props(node: Node) = node.props.mapNotNull { (name, value) ->
        val key = table.keyOrNull(name)
        if (key == null) missing += name
        key?.let { Prop(it, value) }
    }
}
