// The format of UI batches comes from Sunbird's crates phoenix_wire and phoenix_ui_mobile
// (https://github.com/sunbird-tools/sunbird), Copyright (C) 2026 Sunbird contributors, licensed under the EUPL-1.2.
// Duskcord distributes it under the GPL-3.0, as the compatibility clause of the EUPL-1.2 allows.

package app.duskcord.xposed.phoenix.theme

import app.duskcord.xposed.phoenix.wire.WireException

/**
 * Finds the colors of a UI batch without building its ops, as every batch of Phoenix goes through here.
 *
 * A color is a number in a prop that [ColorProps] knows. Its place is a site. The scan also keeps what the batch does
 * with the views that hold colors, in the order of the batch: [CREATED], [DELETED], and [PROP] for a prop that can hold
 * colors, also when it holds none now.
 *
 * One scan is used again for every batch, so it only makes new arrays when a batch has more colors than any before.
 */
internal class BatchScan {
    var sites = 0
        private set

    /** Where the number of a site starts, at its tag. */
    var siteAt = IntArray(128)
        private set

    /** The color of a site, as ARGB. */
    var siteColor = IntArray(128)
        private set

    /** The [ColorUse] of a site, by its place in the enum. */
    var siteUse = ByteArray(128)
        private set

    var events = 0
        private set
    var eventKind = ByteArray(64)
        private set

    /** The view of an event. */
    var eventNode = IntArray(64)
        private set

    /** For [PROP]: the key of the prop, where its value starts and ends, its first site and how many it has. */
    var eventKey = IntArray(64)
        private set
    var eventStart = IntArray(64)
        private set
    var eventEnd = IntArray(64)
        private set
    var eventSite = IntArray(64)
        private set
    var eventSites = IntArray(64)
        private set

    private var bytes = ByteArray(0)
    private var end = 0
    private var pos = 0
    private lateinit var rules: ColorProps

    /** Whether the value that is read now holds a word list. */
    private var hasWords = false

    /**
     * Reads the batch in the first [length] bytes. Throws [WireException] if they are not a batch Duskcord knows, and
     * then holds nothing.
     */
    fun scan(bytes: ByteArray, length: Int, props: ColorProps) {
        sites = 0
        events = 0
        if (length < 0 || length > bytes.size) throw WireException("No such range")
        this.bytes = bytes
        this.end = length
        this.pos = 0
        this.rules = props

        try {
            ops()
        } catch (e: WireException) {
            sites = 0
            events = 0
            throw e
        } finally {
            // The scan must not keep Phoenix's batch alive
            this.bytes = EMPTY
        }
    }

    private fun ops() {
        val version = u8()
        if (version != VERSION) throw WireException("UI batch version $version")

        while (pos < end) {
            val at = pos
            when (val code = u8()) {
                1 -> {
                    val node = i32()
                    take(u16())
                    event(CREATED, node)
                    props(node)
                }

                2 -> props(i32())
                3 -> {
                    i32()
                    ints()
                }

                4 -> repeat(count(4)) { event(DELETED, i32()) }
                5 -> i32()
                6 -> if (u8() != 0) i32()
                7 -> {
                    i32()
                    skipValue(0)
                }

                8 -> Unit
                9 -> ints()
                10 -> {
                    i32()
                    repeat(count(12)) {
                        take(8)
                        ints()
                    }
                }

                // Each starts with a number. Op 11 ends there.
                11, 12, 13 -> {
                    i32()
                    // A list of ids
                    if (code == 12) take(count(4) * 4)
                    // Back handlers, each with an id, a view, a kind and a name
                    if (code == 13) repeat(count(11)) {
                        take(9)
                        take(u16())
                    }
                }

                else -> throw WireException("Unknown op $code at $at")
            }
        }
    }

    private fun props(node: Int) {
        var text = false
        var spans = false
        var value = false
        var valueSpans = false

        repeat(u16()) {
            val key = u16()
            when (key) {
                rules.textKey -> text = true
                rules.spansKey -> spans = true
                rules.valueKey -> value = true
                rules.valueSpansKey -> valueSpans = true
            }
            val rule = rules.rule(key)
            if (rule == null) {
                skipValue(0)
                return@repeat
            }

            val start = pos
            val first = sites
            hasWords = false
            when (rule.shape) {
                ColorShape.COLOR -> color(rule.use)
                ColorShape.GRADIENT -> gradient(rule.use)
                ColorShape.SHADOW -> records(rules.colorField, rule.use, -1, rule.use)
                ColorShape.BLUR -> records(rules.tintField, rule.use, rules.fallbackField, rule.use)
                ColorShape.SPANS -> records(rules.colorField, ColorUse.TEXT, rules.bgField, ColorUse.BACKGROUND)
            }
            // A word list counts within its batch, so a value with one can't be sent again. It stays as it came.
            if (hasWords) sites = first
            event(PROP, node, key, start, pos, first, sites - first)
        }

        // The text is new and its pieces are not, so the pieces from before show a text that is gone
        if (text && !spans && rules.spansKey >= 0) event(PROP, node, rules.spansKey, pos, pos, sites, 0)
        if (value && !valueSpans && rules.valueSpansKey >= 0) event(PROP, node, rules.valueSpansKey, pos, pos, sites, 0)
    }

    /** A value that is a color if it is a number of 32 bits. Anything else is passed over. */
    private fun color(use: ColorUse) {
        val at = pos
        when (peek()) {
            TAG_I32 -> {
                pos++
                site(at, i32(), use)
            }

            TAG_I64 -> {
                pos++
                val low = i32()
                // A color never has more than 32 bits
                if (i32() == 0) site(at, low, use)
            }

            else -> skipValue(0)
        }
    }

    private fun gradient(use: ColorUse) {
        when (peek()) {
            TAG_ARR -> colors(use)
            TAG_OBJ -> {
                pos++
                repeat(count(3)) { if (u16() == rules.colorsField && peek() == TAG_ARR) colors(use) else skipValue(1) }
            }

            else -> skipValue(0)
        }
    }

    private fun colors(use: ColorUse) {
        pos++
        repeat(count()) { color(use) }
    }

    /** A record with colors in two of its fields, or a list of such records. A field of -1 is none. */
    private fun records(first: Int, firstUse: ColorUse, second: Int, secondUse: ColorUse) {
        when (peek()) {
            TAG_OBJ -> record(first, firstUse, second, secondUse)
            TAG_ARR -> {
                pos++
                repeat(count()) { if (peek() == TAG_OBJ) record(first, firstUse, second, secondUse) else skipValue(1) }
            }

            else -> skipValue(0)
        }
    }

    private fun record(first: Int, firstUse: ColorUse, second: Int, secondUse: ColorUse) {
        pos++
        repeat(count(3)) {
            when (u16()) {
                first -> color(firstUse)
                second -> color(secondUse)
                else -> skipValue(2)
            }
        }
    }

    private fun site(at: Int, color: Int, use: ColorUse) {
        if (sites == siteAt.size) {
            siteAt = siteAt.copyOf(sites * 2)
            siteColor = siteColor.copyOf(sites * 2)
            siteUse = siteUse.copyOf(sites * 2)
        }
        siteAt[sites] = at
        siteColor[sites] = color
        siteUse[sites] = use.ordinal.toByte()
        sites++
    }

    private fun event(kind: Byte, node: Int, key: Int = 0, start: Int = 0, end: Int = 0, site: Int = 0, count: Int = 0) {
        if (events == eventKind.size) {
            val size = events * 2
            eventKind = eventKind.copyOf(size)
            eventNode = eventNode.copyOf(size)
            eventKey = eventKey.copyOf(size)
            eventStart = eventStart.copyOf(size)
            eventEnd = eventEnd.copyOf(size)
            eventSite = eventSite.copyOf(size)
            eventSites = eventSites.copyOf(size)
        }
        eventKind[events] = kind
        eventNode[events] = node
        eventKey[events] = key
        eventStart[events] = start
        eventEnd[events] = end
        eventSite[events] = site
        eventSites[events] = count
        events++
    }

    // region Reading

    private fun take(length: Int): Int {
        if (length < 0 || length > end - pos) throw WireException("The bytes end at $pos")
        val at = pos
        pos += length
        return at
    }

    private fun peek(): Int {
        if (pos >= end) throw WireException("The bytes end at $pos")
        return bytes[pos].toInt() and 0xFF
    }

    private fun u8(): Int = bytes[take(1)].toInt() and 0xFF

    private fun u16(): Int {
        val at = take(2)
        return (bytes[at].toInt() and 0xFF) or ((bytes[at + 1].toInt() and 0xFF) shl 8)
    }

    private fun i32(): Int {
        val at = take(4)
        return (bytes[at].toInt() and 0xFF) or
            ((bytes[at + 1].toInt() and 0xFF) shl 8) or
            ((bytes[at + 2].toInt() and 0xFF) shl 16) or
            ((bytes[at + 3].toInt() and 0xFF) shl 24)
    }

    /** A count, which must not be negative. Each counted item takes at least [itemSize] bytes. */
    private fun count(itemSize: Int = 1): Int {
        val at = pos
        val count = i32()
        if (count < 0) throw WireException("Negative count at $at")
        if (count > (end - pos) / itemSize) throw WireException("The count at $at is longer than the bytes")
        return count
    }

    private fun ints() {
        take(count(4) * 4)
    }

    private fun skipValue(depth: Int) {
        val at = pos
        if (depth > MAX_DEPTH) throw WireException("Nesting deeper than $MAX_DEPTH at $at")
        when (val tag = u8()) {
            0, 1, 2 -> Unit
            TAG_I32 -> take(4)
            TAG_I64, 5 -> take(8)
            6 -> take(count())
            TAG_ARR -> repeat(count()) { skipValue(depth + 1) }
            TAG_OBJ -> repeat(count(3)) {
                take(2)
                skipValue(depth + 1)
            }

            9 -> take(16)
            10 -> repeat(count(5)) {
                take(count())
                skipValue(depth + 1)
            }

            11 -> {
                hasWords = true
                ints()
            }

            12 -> {
                hasWords = true
                take(4)
                val changes = u16()
                if (changes > (end - pos) / 6) throw WireException("The word changes at $at are longer than the bytes")
                take(changes * 6)
            }

            else -> throw WireException("Unknown tag $tag at $at")
        }
    }

    // endregion

    companion object {
        const val CREATED: Byte = 1
        const val DELETED: Byte = 2
        const val PROP: Byte = 3

        const val TAG_I32 = 3
        const val TAG_I64 = 4
        private const val TAG_ARR = 7
        private const val TAG_OBJ = 8

        private const val VERSION = 1
        private const val MAX_DEPTH = 128
        private val EMPTY = ByteArray(0)
    }
}
