package app.duskcord.xposed.phoenix.js

/** A text that is no JSON. */
internal class JsonException(message: String) : Exception(message)

/**
 * JSON as plain values, for what Duskcord's JS engine and its Kotlin side tell each other.
 *
 * Reading gives the values that React Native gives the bridge methods in the other client: a map for an object, a
 * list for an array, and a Double for every number. So a bridge method reads its arguments the same way in both
 * clients.
 */
internal object PlainJson {
    /** Deeper than any value Duskcord sends. A text that nests deeper is refused, so it can't use up the stack. */
    private const val MAX_DEPTH = 200

    fun parse(text: String): Any? {
        val reader = Reader(text)
        val value = reader.value(0)
        reader.skipSpace()
        if (reader.at < text.length) throw JsonException("More text after the value, at ${reader.at}")
        return value
    }

    fun write(value: Any?): String = StringBuilder().also { write(it, value, 0) }.toString()

    fun write(out: StringBuilder, value: Any?, depth: Int = 0) {
        if (depth > MAX_DEPTH) throw JsonException("The value nests too deep")
        when (value) {
            null, Unit -> out.append("null")
            is String -> text(out, value)
            is Boolean -> out.append(if (value) "true" else "false")
            is Double -> number(out, value)
            is Float -> number(out, value.toDouble())
            is Number -> out.append(value.toLong())
            is Char -> text(out, value.toString())
            is Enum<*> -> text(out, value.name)
            is Map<*, *> -> {
                out.append('{')
                var first = true
                for ((key, item) in value) {
                    if (!first) out.append(',')
                    first = false
                    text(out, key.toString())
                    out.append(':')
                    write(out, item, depth + 1)
                }
                out.append('}')
            }

            is Iterable<*> -> list(out, value.iterator(), depth)
            is Array<*> -> list(out, value.iterator(), depth)
            is IntArray -> list(out, value.iterator(), depth)
            is LongArray -> list(out, value.iterator(), depth)
            is DoubleArray -> list(out, value.iterator(), depth)
            is FloatArray -> list(out, value.iterator(), depth)
            is BooleanArray -> list(out, value.iterator(), depth)
            else -> text(out, value.toString())
        }
    }

    private fun list(out: StringBuilder, items: Iterator<*>, depth: Int) {
        out.append('[')
        var first = true
        for (item in items) {
            if (!first) out.append(',')
            first = false
            write(out, item, depth + 1)
        }
        out.append(']')
    }

    /** JSON has no infinity and no "not a number". A whole number goes without its `.0`, as JS writes it. */
    private fun number(out: StringBuilder, value: Double) {
        when {
            value.isNaN() || value.isInfinite() -> out.append("null")
            value == Math.rint(value) && Math.abs(value) < 1e15 -> out.append(value.toLong())
            else -> out.append(value)
        }
    }

    fun text(out: StringBuilder, value: String) {
        out.append('"')
        for (char in value) {
            when (char) {
                '"' -> out.append("\\\"")
                '\\' -> out.append("\\\\")
                '\n' -> out.append("\\n")
                '\r' -> out.append("\\r")
                '\t' -> out.append("\\t")
                // The two line breaks that JS takes for the end of a line inside a script
                '\u2028' -> out.append("\\u2028")
                '\u2029' -> out.append("\\u2029")
                else -> if (char < ' ') out.append("\\u").append(char.code.toString(16).padStart(4, '0')) else out.append(char)
            }
        }
        out.append('"')
    }

    private class Reader(private val text: String) {
        var at = 0

        fun skipSpace() {
            while (at < text.length && (text[at] == ' ' || text[at] == '\n' || text[at] == '\r' || text[at] == '\t')) at++
        }

        fun value(depth: Int): Any? {
            if (depth > MAX_DEPTH) throw JsonException("The text nests too deep")
            skipSpace()
            if (at >= text.length) throw JsonException("The text ends where a value should be")
            return when (val char = text[at]) {
                '{' -> obj(depth)
                '[' -> list(depth)
                '"' -> string()
                't' -> word("true", true)
                'f' -> word("false", false)
                'n' -> word("null", null)
                else -> if (char == '-' || char in '0'..'9') number() else throw JsonException("Unexpected '$char' at $at")
            }
        }

        private fun word(word: String, value: Any?): Any? {
            if (!text.startsWith(word, at)) throw JsonException("Unexpected text at $at")
            at += word.length
            return value
        }

        private fun number(): Double {
            val start = at
            if (text[at] == '-') at++
            while (at < text.length && (text[at] in '0'..'9' || text[at] == '.' || text[at] == 'e' || text[at] == 'E' || text[at] == '+' || text[at] == '-')) at++
            return text.substring(start, at).toDoubleOrNull() ?: throw JsonException("No number at $start")
        }

        private fun string(): String {
            at++
            val start = at
            // Most texts have no escapes, so they are cut out in one piece
            while (at < text.length && text[at] != '"' && text[at] != '\\') at++
            if (at >= text.length) throw JsonException("A text doesn't end")
            if (text[at] == '"') return text.substring(start, at++)

            val out = StringBuilder(text.substring(start, at))
            while (true) {
                if (at >= text.length) throw JsonException("A text doesn't end")
                val char = text[at++]
                when (char) {
                    '"' -> return out.toString()
                    '\\' -> {
                        if (at >= text.length) throw JsonException("A text doesn't end")
                        when (val escaped = text[at++]) {
                            '"', '\\', '/' -> out.append(escaped)
                            'n' -> out.append('\n')
                            'r' -> out.append('\r')
                            't' -> out.append('\t')
                            'b' -> out.append('\b')
                            'f' -> out.append('\u000c')
                            'u' -> {
                                if (at + 4 > text.length) throw JsonException("A text doesn't end")
                                val code = text.substring(at, at + 4).toIntOrNull(16) ?: throw JsonException("No character at $at")
                                out.append(code.toChar())
                                at += 4
                            }

                            else -> throw JsonException("Unexpected escape at ${at - 1}")
                        }
                    }

                    else -> out.append(char)
                }
            }
        }

        private fun obj(depth: Int): HashMap<String, Any?> {
            at++
            val out = LinkedHashMap<String, Any?>()
            skipSpace()
            if (at < text.length && text[at] == '}') {
                at++
                return out
            }
            while (true) {
                skipSpace()
                if (at >= text.length || text[at] != '"') throw JsonException("No name at $at")
                val name = string()
                skipSpace()
                if (at >= text.length || text[at] != ':') throw JsonException("No ':' at $at")
                at++
                out[name] = value(depth + 1)
                skipSpace()
                if (at >= text.length) throw JsonException("An object doesn't end")
                when (text[at++]) {
                    ',' -> continue
                    '}' -> return out
                    else -> throw JsonException("Unexpected text at ${at - 1}")
                }
            }
        }

        private fun list(depth: Int): ArrayList<Any?> {
            at++
            val out = ArrayList<Any?>()
            skipSpace()
            if (at < text.length && text[at] == ']') {
                at++
                return out
            }
            while (true) {
                out += value(depth + 1)
                skipSpace()
                if (at >= text.length) throw JsonException("A list doesn't end")
                when (text[at++]) {
                    ',' -> continue
                    ']' -> return out
                    else -> throw JsonException("Unexpected text at ${at - 1}")
                }
            }
        }
    }
}
