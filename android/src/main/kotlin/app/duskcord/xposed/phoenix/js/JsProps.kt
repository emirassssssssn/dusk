package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.phoenix.ui.Prop
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.wire.WireValue

/**
 * Turns the props that JS gives its views into the ones that Phoenix reads.
 *
 * JS only knows numbers, texts, booleans, lists and objects. Phoenix's core sends each prop with a type of its own:
 * colors and counts as whole numbers, sizes as decimal numbers, insets as four floats. Phoenix's Java side reads a
 * number of either type, so the types here follow what the core sends, by the name of the prop.
 *
 * A prop that Phoenix's table lacks is left out, as an older Phoenix has fewer props. A picture that JS carries inside
 * its address is written in the one form that Phoenix reads.
 */
internal class JsProps(private val table: PropTable) {
    /** Names that Phoenix's prop table lacks. Their props stay out. */
    val missing = LinkedHashSet<String>()

    /** Small pictures in Phoenix's form, by the address that JS gave. Many rows show the same picture. */
    private val pictures = object : LinkedHashMap<String, String>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, String>?) = size > KEPT_PICTURES
    }

    /** The kind of view that Phoenix makes for [kind]. A kind it doesn't know becomes a plain view. */
    fun kind(kind: String): String = if (kind in KINDS) kind else "view"

    /** The props of a new view. */
    fun create(kind: String, props: Map<String, Any?>): List<Prop> = encode(kind, props, removals = false)

    /** Changed props of a view. A null takes the prop off. */
    fun update(kind: String, props: Map<String, Any?>): List<Prop> = encode(kind, props, removals = true)

    /** An object that is no prop of a view, such as where to scroll. */
    fun record(fields: Map<String, Any?>): WireValue = record("", fields, 0)

    private fun encode(kind: String, props: Map<String, Any?>, removals: Boolean): List<Prop> {
        val out = ArrayList<Prop>(props.size)
        for ((name, value) in props) {
            if (value == null && !removals) continue
            val key = table.keyOrNull(name)
            if (key == null) {
                missing += name
                continue
            }
            out += Prop(key, value(kind, name, value, 0) ?: continue)
        }
        return out
    }

    private fun value(kind: String, name: String, value: Any?, depth: Int): WireValue? {
        if (depth > MAX_DEPTH) return null
        return when (value) {
            null -> WireValue.Null
            is Boolean -> WireValue.Bool(value)
            is String -> text(name, value)
            is Number -> number(kind, name, value.toDouble())
            is List<*> -> list(kind, name, value, depth)
            is Map<*, *> -> record(kind, value, depth)
            else -> null
        }
    }

    private fun text(name: String, value: String): WireValue? {
        if (name != "uri" || !value.startsWith("data:", ignoreCase = true)) return WireValue.Str(value)
        return picture(value)?.let(WireValue::Str)
    }

    /**
     * A picture that JS carries inside its address, in the form that Phoenix reads. Null for an address that holds
     * no picture or one that is too large, which leaves the prop out.
     */
    private fun picture(uri: String): String? = synchronized(pictures) {
        if (uri.length > MAX_PICTURE_CHARS) return null
        pictures[uri]?.let { return it }
        val picture = DataUri.parse(uri)?.takeIf { it.bytes.isNotEmpty() } ?: return null
        picture.forPhoenix().also { if (uri.length <= KEPT_PICTURE_CHARS) pictures[uri] = it }
    }

    private fun number(kind: String, name: String, value: Double): WireValue {
        if (name in TEXTS) return WireValue.Str(if (value == Math.rint(value)) value.toLong().toString() else value.toString())
        if (!value.isFinite()) return WireValue.F64(0.0)
        val whole = value == Math.rint(value) && (isWhole(name) || (kind == "slider" && name == "value"))
        return when {
            !whole -> WireValue.F64(value)
            value >= Int.MIN_VALUE && value <= Int.MAX_VALUE -> WireValue.I32(value.toInt())
            else -> WireValue.I64(value.toLong())
        }
    }

    private fun list(kind: String, name: String, items: List<*>, depth: Int): WireValue {
        if (isInsets(name) && items.size == 4 && items.all { it is Number }) {
            val (left, top, right, bottom) = items.map { (it as Number).toFloat() }
            return WireValue.Rect(left, top, right, bottom)
        }
        return WireValue.Arr(items.map { value(kind, name, it, depth + 1) ?: WireValue.Null })
    }

    /** An object of JS is a record whose fields are props of the table, such as a shadow. */
    private fun record(kind: String, fields: Map<*, *>, depth: Int): WireValue {
        val out = ArrayList<Pair<Int, WireValue>>(fields.size)
        for ((name, field) in fields) {
            if (name !is String || field == null) continue
            val key = table.keyOrNull(name)
            if (key == null) {
                missing += name
                continue
            }
            out += key to (value(kind, name, field, depth + 1) ?: continue)
        }
        return WireValue.Obj(out)
    }

    companion object {
        private const val MAX_DEPTH = 16

        /** About 3 MB of picture. A larger one would make every batch that carries it slow. */
        private const val MAX_PICTURE_CHARS = 4 * 1024 * 1024

        /** How many pictures are kept in Phoenix's form, and how long the address of one may be. */
        private const val KEPT_PICTURES = 16
        private const val KEPT_PICTURE_CHARS = 64 * 1024

        /** The kinds of view that Phoenix has. */
        val KINDS = setOf(
            "swipeFill", "canvas", "view", "text", "stack", "image", "list", "scroll", "hscroll", "flow", "navigator",
            "input", "sheet", "modal", "banner", "popover", "systemOverlay", "player", "lottie", "rive", "video",
            "webframe", "zoom", "ring", "spinner", "datePicker", "markup", "slider", "vector_anim",
        )

        /** Props that the core sends as whole numbers, besides the colors with a name that tells. */
        private val WHOLE = setOf(
            "fontWeight", "weight", "maxLines", "maxLength", "index", "steps", "seq", "start", "end", "eventCount", "bg",
        )

        /** Props that hold a text, for which JS may give a number. */
        private val TEXTS = setOf("text", "placeholder", "accessibilityLabel", "paneTitle")

        /**
         * Colors are the 32 bits of an ARGB value: `color`, `tint`, `background`, and every name that ends like them.
         * A gradient is a list of colors.
         */
        private fun isWhole(name: String) = name in WHOLE || name == "color" || name == "tint" || name == "background" ||
            name.endsWith("Color") || name.endsWith("Tint") || name.endsWith("Background") || name.endsWith("Gradient")

        /** Insets go as left, top, right and bottom. */
        private fun isInsets(name: String) = name == "padding" || name == "margin" || name.endsWith("Padding") || name.endsWith("Margin")
    }
}

/** What Phoenix tells about an event of a view, as JSON for JS. Fields of a record get their names from [table]. */
internal fun eventPayload(value: WireValue, table: PropTable): String? {
    if (value == WireValue.Null) return null
    return PlainJson.write(plain(value, table, 0))
}

private fun plain(value: WireValue, table: PropTable, depth: Int): Any? = when {
    depth > 32 -> null
    else -> when (value) {
        WireValue.Null -> null
        is WireValue.Bool -> value.value
        is WireValue.I32 -> value.value
        is WireValue.I64 -> value.value
        is WireValue.F64 -> value.value
        is WireValue.Str -> value.value
        is WireValue.Arr -> value.items.map { plain(it, table, depth + 1) }
        is WireValue.Obj -> value.fields.associate { (key, field) -> (table.name(key) ?: key.toString()) to plain(field, table, depth + 1) }
        is WireValue.Rect -> listOf(value.left, value.top, value.right, value.bottom)
        is WireValue.Dict -> value.entries.associate { (key, entry) -> key to plain(entry, table, depth + 1) }
        is WireValue.Words, is WireValue.WordPatch -> null
    }
}
