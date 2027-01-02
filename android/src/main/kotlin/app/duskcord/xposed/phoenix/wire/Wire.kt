// The format of this file comes from Sunbird's crate phoenix_wire (https://github.com/sunbird-tools/sunbird),
// Copyright (C) 2026 Sunbird contributors, licensed under the EUPL-1.2. Duskcord distributes it under the GPL-3.0,
// as the compatibility clause of the EUPL-1.2 allows.

package app.duskcord.xposed.phoenix.wire

import java.nio.charset.StandardCharsets

/** Bytes that don't follow Phoenix's format. Whoever reads them leaves the bytes as they are. */
internal class WireException(message: String) : Exception(message)

/**
 * A value in the tagged format that Phoenix's core and its Java side share on `GuestHost`. See `docs/phoenix.md`.
 *
 * All numbers are little-endian.
 */
internal sealed interface WireValue {
    data object Null : WireValue

    data class Bool(val value: Boolean) : WireValue

    data class I32(val value: Int) : WireValue

    data class I64(val value: Long) : WireValue

    data class F64(val value: Double) : WireValue

    data class Str(val value: String) : WireValue

    data class Arr(val items: List<WireValue>) : WireValue

    /** A record with number keys. In a view's props, the keys index Phoenix's prop table. */
    data class Obj(val fields: List<Pair<Int, WireValue>>) : WireValue

    /** Insets of padding and margin, as left, top, right and bottom. */
    data class Rect(val left: Float, val top: Float, val right: Float, val bottom: Float) : WireValue

    /** A record with text keys. */
    data class Dict(val entries: List<Pair<String, WireValue>>) : WireValue

    /** A list of words, such as the program of an animation. */
    class Words(val words: IntArray) : WireValue {
        override fun equals(other: Any?) = other is Words && words.contentEquals(other.words)
        override fun hashCode() = words.contentHashCode()
        override fun toString() = "Words(${words.size})"
    }

    /** An earlier word list of the same batch with some words changed. It only makes sense inside its own batch. */
    data class WordPatch(val list: Int, val changes: List<Pair<Int, Int>>) : WireValue

    /** The field of a record, or null. */
    fun field(key: Int): WireValue? = (this as? Obj)?.fields?.firstOrNull { it.first == key }?.second

    /** The number that this is as a whole one, or null. */
    fun whole(): Long? = when (this) {
        is I32 -> value.toLong()
        is I64 -> value
        is F64 -> value.toLong()
        else -> null
    }

    companion object {
        const val MAX_DEPTH = 128

        fun of(text: String) = Str(text)
        fun of(number: Int) = I32(number)
        fun of(flag: Boolean) = Bool(flag)

        /** A color as Phoenix sends it, as the 32 bits of an ARGB value. */
        fun color(argb: Long) = I64(argb and 0xFFFF_FFFFL)
    }
}

/** Reads values from [bytes], from [start] up to [end]. */
internal class WireReader(private val bytes: ByteArray, start: Int = 0, private val end: Int = bytes.size) {
    var pos = start
        private set

    init {
        if (start < 0 || end > bytes.size || start > end) throw WireException("No such range")
    }

    val atEnd get() = pos >= end

    val remaining get() = end - pos

    /** Skips [length] bytes and gives where they start. */
    fun take(length: Int): Int {
        if (length < 0 || length > end - pos) throw WireException("The bytes end at $pos")
        val at = pos
        pos += length
        return at
    }

    fun u8(): Int = bytes[take(1)].toInt() and 0xFF

    fun u16(): Int {
        val at = take(2)
        return (bytes[at].toInt() and 0xFF) or ((bytes[at + 1].toInt() and 0xFF) shl 8)
    }

    fun i32(): Int {
        val at = take(4)
        return (bytes[at].toInt() and 0xFF) or
            ((bytes[at + 1].toInt() and 0xFF) shl 8) or
            ((bytes[at + 2].toInt() and 0xFF) shl 16) or
            ((bytes[at + 3].toInt() and 0xFF) shl 24)
    }

    fun i64(): Long {
        val low = i32().toLong() and 0xFFFF_FFFFL
        val high = i32().toLong()
        return low or (high shl 32)
    }

    /** A count or a length, which must not be negative. Each counted item takes at least [itemSize] bytes. */
    fun count(itemSize: Int = 1): Int {
        val at = pos
        val count = i32()
        if (count < 0) throw WireException("Negative count at $at")
        if (itemSize > 0 && count > remaining / itemSize) throw WireException("The count at $at is longer than the bytes")
        return count
    }

    fun text(length: Int): String {
        val at = take(length)
        return String(bytes, at, length, StandardCharsets.UTF_8)
    }

    /** A counted list of numbers. */
    fun ints(): IntArray {
        val count = count(4)
        return IntArray(count) { i32() }
    }

    /** The tag of the next value, which stays unread. */
    fun peek(): Int {
        if (atEnd) throw WireException("The bytes end at $pos")
        return bytes[pos].toInt() and 0xFF
    }

    /** Passes one value without reading what it holds. */
    fun skip() = skip(0)

    private fun skip(depth: Int) {
        val at = pos
        if (depth > WireValue.MAX_DEPTH) throw WireException("Nesting deeper than ${WireValue.MAX_DEPTH} at $at")
        when (val tag = u8()) {
            0, 1, 2 -> Unit
            3 -> take(4)
            4, 5 -> take(8)
            6 -> take(count())
            7 -> repeat(count()) { skip(depth + 1) }
            8 -> repeat(count(3)) {
                take(2)
                skip(depth + 1)
            }

            9 -> take(16)
            10 -> repeat(count(5)) {
                take(count())
                skip(depth + 1)
            }

            11 -> take(count(4) * 4)
            12 -> {
                take(4)
                val changes = u16()
                if (changes > remaining / 6) throw WireException("The word changes at $at are longer than the bytes")
                take(changes * 6)
            }

            else -> throw WireException("Unknown tag $tag at $at")
        }
    }

    fun value(): WireValue = value(0)

    private fun value(depth: Int): WireValue {
        val at = pos
        if (depth > WireValue.MAX_DEPTH) throw WireException("Nesting deeper than ${WireValue.MAX_DEPTH} at $at")
        return when (val tag = u8()) {
            0 -> WireValue.Null
            1 -> WireValue.Bool(false)
            2 -> WireValue.Bool(true)
            3 -> WireValue.I32(i32())
            4 -> WireValue.I64(i64())
            5 -> WireValue.F64(Double.fromBits(i64()))
            6 -> WireValue.Str(text(count()))
            7 -> WireValue.Arr(List(count()) { value(depth + 1) })
            8 -> WireValue.Obj(List(count(3)) { u16() to value(depth + 1) })
            9 -> WireValue.Rect(f32(), f32(), f32(), f32())
            10 -> WireValue.Dict(List(count(5)) { text(count()) to value(depth + 1) })
            11 -> WireValue.Words(ints())
            12 -> {
                val list = i32()
                val changes = u16()
                if (changes > remaining / 6) throw WireException("The word changes at $at are longer than the bytes")
                WireValue.WordPatch(list, List(changes) { u16() to i32() })
            }

            else -> throw WireException("Unknown tag $tag at $at")
        }
    }

    private fun f32() = Float.fromBits(i32())
}

/** Writes values into a byte array that grows as needed. */
internal class WireWriter(capacity: Int = 256) {
    private var buffer = ByteArray(capacity.coerceAtLeast(16))

    var size = 0
        private set

    private fun room(more: Int) {
        if (size + more <= buffer.size) return
        buffer = buffer.copyOf(maxOf(buffer.size * 2, size + more))
    }

    fun u8(value: Int) {
        room(1)
        buffer[size++] = value.toByte()
    }

    fun u16(value: Int) {
        if (value !in 0..0xFFFF) throw IllegalArgumentException("$value doesn't fit in 16 bits")
        room(2)
        buffer[size++] = value.toByte()
        buffer[size++] = (value shr 8).toByte()
    }

    fun i32(value: Int) {
        room(4)
        buffer[size++] = value.toByte()
        buffer[size++] = (value shr 8).toByte()
        buffer[size++] = (value shr 16).toByte()
        buffer[size++] = (value shr 24).toByte()
    }

    fun i64(value: Long) {
        i32(value.toInt())
        i32((value shr 32).toInt())
    }

    fun bytes(source: ByteArray, from: Int = 0, to: Int = source.size) {
        room(to - from)
        System.arraycopy(source, from, buffer, size, to - from)
        size += to - from
    }

    /** A text with its length in 32 bits. */
    fun text(value: String) {
        val utf8 = value.toByteArray(StandardCharsets.UTF_8)
        i32(utf8.size)
        bytes(utf8)
    }

    /** A text with its length in 16 bits, as a view's kind has. */
    fun shortText(value: String) {
        val utf8 = value.toByteArray(StandardCharsets.UTF_8)
        u16(utf8.size)
        bytes(utf8)
    }

    fun ints(values: IntArray) {
        i32(values.size)
        values.forEach(::i32)
    }

    fun value(value: WireValue) {
        when (value) {
            WireValue.Null -> u8(0)
            is WireValue.Bool -> u8(if (value.value) 2 else 1)
            is WireValue.I32 -> {
                u8(3)
                i32(value.value)
            }

            is WireValue.I64 -> {
                u8(4)
                i64(value.value)
            }

            is WireValue.F64 -> {
                u8(5)
                i64(value.value.toRawBits())
            }

            is WireValue.Str -> {
                u8(6)
                text(value.value)
            }

            is WireValue.Arr -> {
                u8(7)
                i32(value.items.size)
                value.items.forEach(::value)
            }

            is WireValue.Obj -> {
                u8(8)
                i32(value.fields.size)
                for ((key, field) in value.fields) {
                    u16(key)
                    value(field)
                }
            }

            is WireValue.Rect -> {
                u8(9)
                listOf(value.left, value.top, value.right, value.bottom).forEach { i32(it.toRawBits()) }
            }

            is WireValue.Dict -> {
                u8(10)
                i32(value.entries.size)
                for ((key, entry) in value.entries) {
                    text(key)
                    value(entry)
                }
            }

            is WireValue.Words -> {
                u8(11)
                ints(value.words)
            }

            is WireValue.WordPatch -> {
                u8(12)
                i32(value.list)
                u16(value.changes.size)
                for ((index, word) in value.changes) {
                    u16(index)
                    i32(word)
                }
            }
        }
    }

    fun toByteArray(): ByteArray = buffer.copyOf(size)
}
