package app.duskcord.xposed.phoenix.style

import java.security.MessageDigest

/**
 * A rule of a style sheet in the form that fits Phoenix's own views.
 *
 * Phoenix draws its screens without React, so a view has no component behind it. It has its kind, such as `view`
 * or `text`, the views around it, and for a part of the views a name that Discord's code gave it for screen readers
 * and tests, such as `composer.gift`. A rule finds its views by these three. Duskcord's bundle compiles the sheet
 * and hands the rules over, in the order in which they win, see `bundle/src/styles/phoenix.ts`.
 */
internal class StyleRule(
    /** From the outermost view to the one that the rule changes. */
    val compounds: List<StyleCompound>,
    /** Props of Phoenix by name, with the values as JS gives them. For every kind of view. */
    val box: Map<String, Any?>,
    /** More props for the kinds that show text. */
    val text: Map<String, Any?>,
    /** More props for pictures. */
    val image: Map<String, Any?>,
) {
    /** Whether a view only has to look at itself to know that the rule holds. */
    val alone: Boolean get() = compounds.size == 1
}

/**
 * One step of a selector: the kinds a view may have, tests on its name, what it must not be, and whether the step
 * before must be the parent itself.
 */
internal class StyleCompound(
    val kinds: Set<String>?,
    val names: List<NameTest>,
    val not: List<StyleCompound>,
    val child: Boolean,
) {
    fun holds(kind: String, name: String?): Boolean =
        (kinds == null || kind in kinds) && names.all { it.holds(name) } && not.none { it.holds(kind, name) }
}

/** A test on the name of a view, as CSS tests an attribute. Without an operator, the view only needs a name. */
internal class NameTest(val operator: String?, val value: String, val ignoreCase: Boolean) {
    fun holds(name: String?): Boolean {
        if (name == null) return false
        return when (operator) {
            null -> true
            "=" -> name.equals(value, ignoreCase)
            // As in CSS, an empty text finds nothing with these
            "^=" -> value.isNotEmpty() && name.startsWith(value, ignoreCase)
            "$=" -> value.isNotEmpty() && name.endsWith(value, ignoreCase)
            "*=" -> value.isNotEmpty() && name.contains(value, ignoreCase)
            "~=" -> value.isNotEmpty() && name.split(' ').any { it.equals(value, ignoreCase) }
            else -> false
        }
    }
}

/** The rules that should show, with a short text that tells one set of rules from another. */
internal class StyleSet(val rules: List<StyleRule>, val signature: String) {
    companion object {
        val NONE = StyleSet(emptyList(), "")
    }
}

internal object StyleRules {
    const val MAX_RULES = 2000
    const val MAX_COMPOUNDS = 12
    private const val MAX_TESTS = 8
    private const val MAX_PROPS = 64
    private const val MAX_TEXT = 200
    private const val MAX_DEPTH = 12

    private val OPERATORS = setOf("=", "^=", "$=", "*=", "~=")

    /**
     * Reads what the bundle hands over: `{ rules: [{ compounds: [{ kinds, names: [{ operator, value, ignoreCase }],
     * not, child }], box, text, image }] }`. A rule that isn't in this form is left out, and so is everything past
     * the limits.
     */
    fun read(value: Any?): StyleSet {
        val rules = (value as? Map<*, *>)?.get("rules") as? List<*> ?: return StyleSet.NONE
        val out = ArrayList<StyleRule>()
        val kept = ArrayList<Any?>()
        for (rule in rules) {
            if (out.size >= MAX_RULES) break
            out += rule(rule) ?: continue
            kept += rule
        }
        if (out.isEmpty()) return StyleSet.NONE
        return StyleSet(out, signature(kept))
    }

    private fun rule(value: Any?): StyleRule? {
        val rule = value as? Map<*, *> ?: return null
        val compounds = (rule["compounds"] as? List<*>)?.takeIf { it.size in 1..MAX_COMPOUNDS } ?: return null
        val steps = compounds.map { compound(it, 0) ?: return null }

        val box = props(rule["box"]) ?: return null
        val text = props(rule["text"]) ?: return null
        val image = props(rule["image"]) ?: return null
        if (box.isEmpty() && text.isEmpty() && image.isEmpty()) return null
        return StyleRule(steps, box, text, image)
    }

    private fun props(value: Any?): Map<String, Any?>? {
        if (value == null) return emptyMap()
        val props = (value as? Map<*, *>)?.takeIf { it.size <= MAX_PROPS } ?: return null
        val named = LinkedHashMap<String, Any?>()
        for ((name, prop) in props) {
            if (name !is String || prop == null) continue
            // No number that isn't one. JS has them, and Phoenix has no use for them.
            if (prop is Number && !prop.toDouble().isFinite()) continue
            named[name] = prop
        }
        return named
    }

    private fun compound(value: Any?, depth: Int): StyleCompound? {
        if (depth > MAX_DEPTH) return null
        val compound = value as? Map<*, *> ?: return null

        val kinds = when (val kinds = compound["kinds"]) {
            null -> null
            is List<*> -> {
                if (kinds.size > MAX_TESTS * 2) return null
                kinds.map { kind -> (kind as? String)?.takeIf { it.isNotEmpty() && it.length <= MAX_TEXT } ?: return null }.toSet()
            }

            else -> return null
        }
        val names = compound["names"] as? List<*> ?: emptyList<Any?>()
        val not = compound["not"] as? List<*> ?: emptyList<Any?>()
        if (names.size > MAX_TESTS || not.size > MAX_COMPOUNDS) return null
        return StyleCompound(
            kinds,
            names.map { test(it) ?: return null },
            not.map { compound(it, depth + 1) ?: return null },
            compound["child"] == true,
        )
    }

    private fun test(value: Any?): NameTest? {
        val test = value as? Map<*, *> ?: return null
        val operator = test["operator"]
        if (operator != null && operator !in OPERATORS) return null
        val text = test["value"] ?: ""
        if (text !is String || text.length > MAX_TEXT) return null
        return NameTest(operator as String?, text, test["ignoreCase"] == true)
    }

    /** The same rules give the same text, on every start. */
    private fun signature(rules: List<Any?>): String {
        val text = StringBuilder()
        plain(rules, text, 0)
        val digest = MessageDigest.getInstance("SHA-256").digest(text.toString().toByteArray(Charsets.UTF_8))
        return digest.take(8).joinToString("") { "%02x".format(it) }
    }

    private fun plain(value: Any?, out: StringBuilder, depth: Int) {
        when {
            depth > 32 -> out.append('?')
            value is Map<*, *> -> {
                out.append('{')
                for (key in value.keys.filterIsInstance<String>().sorted()) {
                    out.append(key).append(':')
                    plain(value[key], out, depth + 1)
                    out.append(',')
                }
                out.append('}')
            }

            value is List<*> -> {
                out.append('[')
                for (item in value) {
                    plain(item, out, depth + 1)
                    out.append(',')
                }
                out.append(']')
            }

            value is String -> out.append('"').append(value).append('"')
            // A whole number is the same number, however JS handed it over
            value is Number -> value.toDouble().let { if (it == Math.rint(it) && Math.abs(it) < 1e15) out.append(it.toLong()) else out.append(it) }
            else -> out.append(value)
        }
    }
}
