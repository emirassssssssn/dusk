package app.duskcord.xposed.phoenix.screens

/**
 * Which names of Phoenix's views a script means: one name, or every name that starts with a text, written with a
 * `*` at its end, such as `message.content:*`.
 */
internal class NamePattern private constructor(val text: String, val prefix: Boolean) {
    fun matches(name: String): Boolean = if (prefix) name.startsWith(text) else name == text

    override fun equals(other: Any?) = other is NamePattern && other.text == text && other.prefix == prefix
    override fun hashCode() = text.hashCode() * 31 + prefix.hashCode()
    override fun toString() = if (prefix) "$text*" else text

    companion object {
        /** The longest name that a pattern may ask for. Phoenix's names are much shorter. */
        const val MAX_LENGTH = 120

        /** Reads a pattern. Null for what is none: no text, or a `*` alone, which would mean every view. */
        fun parse(spec: Any?): NamePattern? {
            val text = spec as? String ?: return null
            if (text.isEmpty() || text.length > MAX_LENGTH) return null
            if (!text.endsWith("*")) return NamePattern(text, prefix = false)
            val start = text.dropLast(1)
            if (start.isEmpty() || start.contains('*')) return null
            return NamePattern(start, prefix = true)
        }
    }
}

/** A set of patterns, with the single names apart, as most views have one of those. */
internal class NamePatterns(patterns: Collection<NamePattern>) {
    private val exact = patterns.filterNot { it.prefix }.mapTo(HashSet()) { it.text }
    private val prefixes = patterns.filter { it.prefix }.map { it.text }.distinct()

    val isEmpty: Boolean get() = exact.isEmpty() && prefixes.isEmpty()
    val size: Int get() = exact.size + prefixes.size

    fun matches(name: String): Boolean = name in exact || prefixes.any(name::startsWith)

    companion object {
        val NONE = NamePatterns(emptyList())

        /** Reads a list of patterns, at most [max] of them. What is no pattern is left out. */
        fun parse(specs: Any?, max: Int = MAX_PATTERNS): NamePatterns {
            val list = specs as? List<*> ?: return NONE
            return NamePatterns(list.asSequence().mapNotNull { NamePattern.parse(it) }.take(max).toList())
        }

        const val MAX_PATTERNS = 200

        /** Every name that one of [sets] takes. */
        fun join(sets: List<NamePatterns>): NamePatterns {
            if (sets.size == 1) return sets[0]
            val all = ArrayList<NamePattern>()
            for (set in sets) {
                set.exact.mapNotNullTo(all) { NamePattern.parse(it) }
                set.prefixes.mapNotNullTo(all) { NamePattern.parse("$it*") }
            }
            return NamePatterns(all.take(MAX_PATTERNS))
        }
    }
}

/**
 * What a script wants hidden of Phoenix's own screens: the views with a name, and how much of what is around them.
 *
 * [holdMs] is for a view that a script has to look at before the user sees it, such as a question that a plugin may
 * answer itself: the view comes hidden, and shows by itself after that time unless the script said what to do with
 * it. 0 hides it for as long as the rule stands.
 *
 * A window always has such a time, as a window that nobody sees still takes every touch of the user. See also
 * [Hides.decide].
 */
internal class HideRule(val pattern: NamePattern, val reach: Reach, val holdMs: Long) {
    enum class Reach {
        /** The named view alone. */
        VIEW,

        /** The view with the nameless views around it that hold nothing else, so no gap stays where it was. */
        WRAPPERS,

        /** The window that the view is in, such as the one of a question. */
        WINDOW,
    }

    override fun equals(other: Any?) = other is HideRule && other.pattern == pattern && other.reach == reach && other.holdMs == holdMs
    override fun hashCode() = pattern.hashCode() * 31 + reach.hashCode()

    companion object {
        const val MAX_RULES = 100

        /** The longest that a view may wait hidden for a script. */
        const val MAX_HOLD_MS = 3000L

        /** Reads the rules that a script sent: a list of `{n, r, h}`. What is no rule is left out. */
        fun parse(specs: Any?): List<HideRule> {
            val list = specs as? List<*> ?: return emptyList()
            val out = ArrayList<HideRule>()
            for (spec in list) {
                if (out.size >= MAX_RULES) break
                val fields = spec as? Map<*, *> ?: continue
                val pattern = NamePattern.parse(fields["n"]) ?: continue
                val reach = when (fields["r"]) {
                    "view" -> Reach.VIEW
                    "window" -> Reach.WINDOW
                    else -> Reach.WRAPPERS
                }
                var hold = (fields["h"] as? Number)?.toLong()?.coerceIn(0, MAX_HOLD_MS) ?: 0
                if (reach == Reach.WINDOW && hold == 0L) hold = MAX_HOLD_MS
                val rule = HideRule(pattern, reach, hold)
                if (rule !in out) out += rule
            }
            return out
        }
    }
}

/**
 * The events of Phoenix's own views that a script wants to hear of: the kind of event, and for most kinds the names
 * of the views.
 *
 * Only the kinds of [KINDS] can be heard. What the user types, and where, is only told for the message box, never for
 * another field.
 */
internal class ListenRule(val event: String, val names: NamePatterns) {
    companion object {
        /** Presses and the like, which are told with the name of their view. */
        val NAMED = setOf("press", "longPress", "dismiss", "submit", "focus", "blur", "layout")

        /**
         * Events of a row in a list, which are told with what the row shows: the id of its message. A double tap on a
         * message goes to the scripts instead of Phoenix's core, see [PhoenixScreens.passTap].
         */
        val ROWS = setOf("rowPress", RowTaps.HOLD, RowTaps.TAP)

        /** The text of the message box. */
        const val TEXT = "changeText"

        /** Where the caret is in the message box, or what is marked there. */
        const val CARET = "selectionChange"

        val KINDS = NAMED + ROWS + TEXT + CARET

        /** Reads what a script sent: a list of `{e, n}`. What is no rule is left out. */
        fun parse(specs: Any?): List<ListenRule> {
            val list = specs as? List<*> ?: return emptyList()
            val out = ArrayList<ListenRule>()
            for (spec in list) {
                if (out.size >= KINDS.size * 4) break
                val fields = spec as? Map<*, *> ?: continue
                val event = fields["e"] as? String ?: continue
                if (event !in KINDS) continue
                out += ListenRule(event, NamePatterns.parse(fields["n"]))
            }
            return out
        }
    }
}
