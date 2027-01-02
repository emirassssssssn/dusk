package app.duskcord.xposed.phoenix.style

import app.duskcord.xposed.phoenix.discord.MessageFact
import app.duskcord.xposed.phoenix.discord.MessageFacts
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
 * before must be the parent itself. With [message], the view also has to show a message that passes that test, see
 * [MessageTest].
 */
internal class StyleCompound(
    val kinds: Set<String>?,
    val names: List<NameTest>,
    val not: List<StyleCompound>,
    val child: Boolean,
    val message: MessageTest? = null,
) {
    /** Whether the kind and the name of a view pass. The message is the styler's to ask about. */
    fun holds(kind: String, name: String?): Boolean =
        (kinds == null || kind in kinds) && names.all { it.holds(name) } && not.none { it.holds(kind, name) }
}

/**
 * What a message rule asks about a message, as `message:self`, `message[author="..."]` and `message:not(:bot)` do in
 * the other client: the [flags] `self`, `mentioned` and `bot` that must hold, tests on the ids of its author, its
 * channel and its server, and tests that must fail.
 */
internal class MessageTest(val flags: Set<String>, val attributes: List<FactTest>, val not: List<MessageTest>) {
    /** Whether the answer depends on the user who is signed in. */
    val asksMe: Boolean = SELF in flags || MENTIONED in flags || attributes.any { it.me } || not.any { it.asksMe }

    /** Whether the answer depends on more of the message than who wrote it. */
    val asksMore: Boolean =
        MENTIONED in flags || BOT in flags || attributes.any { it.key != FactTest.AUTHOR } || not.any { it.asksMore }

    /** Whether the answer depends on the server of the message's channel. */
    val asksGuild: Boolean = attributes.any { it.key == FactTest.GUILD } || not.any { it.asksGuild }

    fun holds(fact: MessageFact, facts: MessageFacts): Boolean {
        for (flag in flags) {
            val on = when (flag) {
                SELF -> facts.wrote(fact)
                MENTIONED -> facts.mentions(fact)
                BOT -> fact.bot
                else -> false
            }
            if (!on) return false
        }
        return attributes.all { it.holds(fact, facts) } && not.none { it.holds(fact, facts) }
    }

    companion object {
        const val SELF = "self"
        const val MENTIONED = "mentioned"
        const val BOT = "bot"
        val FLAGS = setOf(SELF, MENTIONED, BOT)
    }
}

/**
 * A test on an id of a message: of its author, its channel or its server, as CSS tests an attribute. Without an
 * operator the message only needs to have that id. With [me] the id of the user who is signed in is asked for.
 */
internal class FactTest(val key: String, val operator: String?, val value: String, val me: Boolean, val ignoreCase: Boolean) {
    fun holds(fact: MessageFact, facts: MessageFacts): Boolean {
        val actual = when (key) {
            AUTHOR -> fact.author.toString()
            CHANNEL -> fact.channel.toString()
            // A chat that is in no server has none
            GUILD -> facts.guildOf(fact.channel)?.takeIf { it != 0L }?.toString()
            else -> null
        }
        if (operator == null) return actual != null
        val expected = if (me) facts.me.takeIf { it != 0L }?.toString() else value
        if (actual == null || expected == null) return false
        return when (operator) {
            "=" -> actual.equals(expected, ignoreCase)
            "^=" -> expected.isNotEmpty() && actual.startsWith(expected, ignoreCase)
            "$=" -> expected.isNotEmpty() && actual.endsWith(expected, ignoreCase)
            "*=" -> expected.isNotEmpty() && actual.contains(expected, ignoreCase)
            // An id holds no space, so it is one word
            "~=" -> expected.isNotEmpty() && actual.equals(expected, ignoreCase)
            else -> false
        }
    }

    companion object {
        const val AUTHOR = "author"
        const val CHANNEL = "channel"
        const val GUILD = "guild"
        val KEYS = setOf(AUTHOR, CHANNEL, GUILD)
    }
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
    private const val MAX_MESSAGE_DEPTH = 4

    private val OPERATORS = setOf("=", "^=", "$=", "*=", "~=")

    /**
     * Reads what the bundle hands over: `{ rules: [{ compounds: [{ kinds, names: [{ operator, value, ignoreCase }],
     * not, child, message: { flags, attributes: [{ key, operator, value, me, ignoreCase }], not } }], box, text,
     * image }] }`. A rule that isn't in this form is left out, and so is everything past the limits.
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
            compound["message"]?.let { message(it, 0) ?: return null },
        )
    }

    private fun message(value: Any?, depth: Int): MessageTest? {
        if (depth > MAX_MESSAGE_DEPTH) return null
        val test = value as? Map<*, *> ?: return null
        val flags = test["flags"] as? List<*> ?: emptyList<Any?>()
        val attributes = test["attributes"] as? List<*> ?: emptyList<Any?>()
        val not = test["not"] as? List<*> ?: emptyList<Any?>()
        if (flags.size > MAX_TESTS || attributes.size > MAX_TESTS || not.size > MAX_TESTS) return null
        return MessageTest(
            flags.map { flag -> (flag as? String)?.takeIf { it in MessageTest.FLAGS } ?: return null }.toSet(),
            attributes.map { fact(it) ?: return null },
            not.map { message(it, depth + 1) ?: return null },
        )
    }

    private fun fact(value: Any?): FactTest? {
        val test = value as? Map<*, *> ?: return null
        val key = (test["key"] as? String)?.takeIf { it in FactTest.KEYS } ?: return null
        val operator = test["operator"]
        if (operator != null && operator !in OPERATORS) return null
        val text = test["value"] ?: ""
        if (text !is String || text.length > MAX_TEXT) return null
        return FactTest(key, operator as String?, text, test["me"] == true, test["ignoreCase"] == true)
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
