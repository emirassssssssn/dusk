package app.duskcord.xposed.phoenix.discord

import java.nio.charset.StandardCharsets

/** Bytes that are no JSON, or JSON of another shape than expected. Whoever reads them leaves them as they are. */
internal class JsonShapeException(message: String) : Exception(message)

/**
 * Walks JSON in bytes without building it: the caller reads the members it needs and passes the rest. So a message
 * of megabytes, as Discord's gateway sends at the start, costs no memory beyond what the caller keeps.
 */
internal class JsonScan(private val bytes: ByteArray, start: Int = 0, private val end: Int = bytes.size) {
    var pos = start
        private set

    private fun fail(what: String): Nothing = throw JsonShapeException("$what at $pos")

    /** The next byte that is no space, which stays unread, or -1 at the end. */
    fun peek(): Int {
        while (pos < end) {
            when (bytes[pos].toInt()) {
                ' '.code, '\n'.code, '\r'.code, '\t'.code -> pos++
                else -> return bytes[pos].toInt() and 0xFF
            }
        }
        return -1
    }

    private fun expect(char: Char) {
        if (peek() != char.code) fail("No $char")
        pos++
    }

    /** Whether the next value is a text. */
    val atString get() = peek() == '"'.code

    /** Whether the next value is an object. */
    val atObject get() = peek() == '{'.code

    /** Whether the next value is a list. */
    val atArray get() = peek() == '['.code

    /** Reads a text. */
    fun string(): String {
        expect('"')
        val from = pos
        var plain = true
        while (true) {
            if (pos >= end) fail("A text doesn't end")
            when (bytes[pos].toInt()) {
                '"'.code -> break
                '\\'.code -> {
                    plain = false
                    pos++
                }
            }
            pos++
        }
        if (pos > end) fail("A text doesn't end")
        val raw = String(bytes, from, pos - from, StandardCharsets.UTF_8)
        pos++
        return if (plain) raw else unescape(raw)
    }

    private fun unescape(raw: String): String {
        val out = StringBuilder(raw.length)
        var i = 0
        while (i < raw.length) {
            val c = raw[i++]
            if (c != '\\') {
                out.append(c)
                continue
            }
            if (i >= raw.length) fail("A text ends in an escape")
            when (val e = raw[i++]) {
                '"', '\\', '/' -> out.append(e)
                'b' -> out.append('\b')
                'f' -> out.append('\u000C')
                'n' -> out.append('\n')
                'r' -> out.append('\r')
                't' -> out.append('\t')
                'u' -> {
                    if (i + 4 > raw.length) fail("A short escape")
                    out.append((raw.substring(i, i + 4).toIntOrNull(16) ?: fail("A wrong escape")).toChar())
                    i += 4
                }

                else -> fail("An unknown escape")
            }
        }
        return out.toString()
    }

    /** Passes one value of any kind. Returns where it started, after the space before it. */
    fun skip(): Int {
        val first = peek()
        val from = pos
        when (first) {
            '"'.code -> skipString()
            '{'.code, '['.code -> skipNested()
            -1 -> fail("No value")
            else -> {
                // A number, true, false or null
                while (pos < end) {
                    when (bytes[pos].toInt()) {
                        ','.code, '}'.code, ']'.code, ' '.code, '\n'.code, '\r'.code, '\t'.code -> break
                        else -> pos++
                    }
                }
                if (pos == from) fail("No value")
            }
        }
        return from
    }

    private fun skipString() {
        pos++
        while (true) {
            if (pos >= end) fail("A text doesn't end")
            when (bytes[pos].toInt()) {
                '"'.code -> {
                    pos++
                    return
                }

                '\\'.code -> pos += 2
                else -> pos++
            }
        }
    }

    /** Passes an object or a list, however deep, without recursion. */
    private fun skipNested() {
        var depth = 0
        while (true) {
            if (pos >= end) fail("A value doesn't end")
            when (bytes[pos].toInt()) {
                '"'.code -> {
                    skipString()
                    continue
                }

                '{'.code, '['.code -> depth++
                '}'.code, ']'.code -> {
                    depth--
                    if (depth == 0) {
                        pos++
                        return
                    }
                }
            }
            pos++
        }
    }

    /** The bytes of the value that [skip] passed from [from] on, as text. */
    fun textFrom(from: Int): String = String(bytes, from, pos - from, StandardCharsets.UTF_8)

    /** Reads a number, true, false or null as its text. */
    fun plain(): String = textFrom(skip())

    /** Reads a text, or passes another value and gives null. */
    fun stringOrNull(): String? = if (atString) {
        string()
    } else {
        skip()
        null
    }

    /** Calls [member] for every member of an object. It has to read or pass the value. */
    inline fun members(member: (name: String) -> Unit) {
        open('{')
        if (!closes('}')) {
            do {
                val name = string()
                colon()
                member(name)
            } while (more('}'))
        }
    }

    /** Calls [item] for every item of a list. It has to read or pass the item. */
    inline fun items(item: () -> Unit) {
        open('[')
        if (!closes(']')) {
            do item() while (more(']'))
        }
    }

    fun open(char: Char) = expect(char)

    fun colon() = expect(':')

    /** Whether an object or a list ends here. Takes its end. */
    fun closes(char: Char): Boolean {
        if (peek() != char.code) return false
        pos++
        return true
    }

    /** Whether another member or item follows. Takes the comma, or the end. */
    fun more(close: Char): Boolean = when (peek()) {
        ','.code -> {
            pos++
            true
        }

        close.code -> {
            pos++
            false
        }

        else -> fail("No comma")
    }

    companion object {
        /** [text] as a JSON text, with its quotes. */
        fun quote(text: String): String {
            val out = StringBuilder(text.length + 2).append('"')
            for (c in text) {
                when {
                    c == '"' -> out.append("\\\"")
                    c == '\\' -> out.append("\\\\")
                    c == '\n' -> out.append("\\n")
                    c == '\r' -> out.append("\\r")
                    c == '\t' -> out.append("\\t")
                    c < ' ' || c == '\u2028' || c == '\u2029' -> out.append("\\u").append(c.code.toString(16).padStart(4, '0'))
                    else -> out.append(c)
                }
            }
            return out.append('"').toString()
        }
    }
}
