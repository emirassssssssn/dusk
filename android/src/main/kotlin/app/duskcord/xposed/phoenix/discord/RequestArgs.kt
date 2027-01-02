// How Phoenix's core asks its Java side for a request comes from Sunbird's crate phoenix_runtime_mobile
// (https://github.com/sunbird-tools/sunbird), Copyright (C) 2026 Sunbird contributors, licensed under the EUPL-1.2.
// Duskcord distributes it under the GPL-3.0, as the compatibility clause of the EUPL-1.2 allows.

package app.duskcord.xposed.phoenix.discord

import app.duskcord.xposed.phoenix.wire.HostFrame
import app.duskcord.xposed.phoenix.wire.HostNames
import app.duskcord.xposed.phoenix.wire.WireException
import app.duskcord.xposed.phoenix.wire.WireReader
import app.duskcord.xposed.phoenix.wire.WireValue
import app.duskcord.xposed.phoenix.wire.WireWriter

/**
 * The numbers of `Networking.request` and of the fields that Duskcord reads of it, in the Discord that runs. [id] is
 * the field with the number that the core gives a request, which its reply names again. Null if this Discord names
 * that field another way, and no reply finds its request then.
 */
internal class RequestKeys(val module: Int, val request: Int, val method: Int, val url: Int, val headers: Int, val id: Int? = null) {
    companion object {
        /** Null if this Discord names one of them another way. */
        fun of(names: HostNames): RequestKeys? {
            val (module, request) = names.method("Networking.request") ?: return null
            return RequestKeys(
                module,
                request,
                names.number("method") ?: return null,
                names.number("url") ?: return null,
                names.number("headers") ?: return null,
                names.number("id"),
            )
        }
    }
}

/**
 * The method and the address of a request, and the number that the core gave it, for code that has no business with
 * its headers or its body, see [RequestArgs.line].
 */
internal class RequestLine(val method: String, val url: String, val id: Int? = null)

/**
 * The arguments of a request that Phoenix's core hands to its Java side: a record with the method, the address and
 * the headers, with the body behind it.
 *
 * The headers hold the user's sign-in. Duskcord reads the names of the headers and never a value: it passes every
 * value by its length. What it writes again is a copy of the bytes as they came.
 */
internal class RequestArgs private constructor(
    private val frame: ByteArray,
    private val head: HostFrame,
    private val keys: RequestKeys,
    private val fields: List<Field>,
    private val pairs: List<HeaderPair>?,
    val method: String,
    val url: String,
) {
    private class Field(val key: Int, val start: Int, val end: Int)

    private class HeaderPair(val start: Int, val end: Int, val name: String?)

    /** Whether a header says that the body is packed, so it is no plain JSON. */
    val packed: Boolean
        get() = pairs?.any { it.name == "content-encoding" } == true

    /** A copy of the body. */
    fun body(): ByteArray = frame.copyOfRange(head.argsEnd, frame.size)

    /**
     * The frame with [body] in place of its own. A header with the length of the old body goes, so Phoenix's Java
     * side counts the new one.
     */
    fun withBody(body: ByteArray): ByteArray {
        val stale = pairs?.count { it.name == LENGTH } ?: 0
        if (stale == 0) return HostFrame.rebuild(frame, frame.copyOfRange(head.argsStart, head.argsEnd), body)
        return HostFrame.rebuild(frame, args { field, out -> if (field.key == keys.headers) headers(out, keep = true) else copy(out, field) }, body)
    }

    /**
     * A frame for the same request that can't reach Discord: without any header, without a body, and to an address on
     * the phone where nothing listens. Phoenix's Java side then tells the core that the request failed, as it does
     * without a connection.
     */
    fun heldBack(): ByteArray {
        val args = args { field, out ->
            when (field.key) {
                keys.headers -> headers(out, keep = false)
                keys.url -> {
                    out.u16(field.key)
                    out.value(WireValue.of(NOWHERE))
                }

                else -> copy(out, field)
            }
        }
        return HostFrame.rebuild(frame, args, ByteArray(0))
    }

    private inline fun args(write: (Field, WireWriter) -> Unit): ByteArray {
        val out = WireWriter(head.argsEnd - head.argsStart + 64)
        out.u8(RECORD)
        out.i32(fields.size)
        for (field in fields) write(field, out)
        return out.toByteArray()
    }

    private fun copy(out: WireWriter, field: Field) = out.bytes(frame, field.start, field.end)

    /** The headers without the length of the body, or with [keep] false without any. Every pair is copied as it came. */
    private fun headers(out: WireWriter, keep: Boolean) {
        val kept = if (keep) pairs.orEmpty().filter { it.name != LENGTH } else emptyList()
        out.u16(keys.headers)
        out.u8(LIST)
        out.i32(kept.size)
        for (pair in kept) out.bytes(frame, pair.start, pair.end)
    }

    companion object {
        private const val WHOLE = 3
        private const val TEXT = 6
        private const val LIST = 7
        private const val RECORD = 8
        private const val LENGTH = "content-length"

        /** No record of a request has this many fields. */
        private const val MAX_FIELDS = 64

        /** Port 9 of the phone itself, where nothing listens. No name has to be looked up for it. */
        const val NOWHERE = "https://127.0.0.1:9/duskcord-held-back"

        /** Reads the arguments of [frame], or gives null if they have another shape than a request has. */
        fun read(frame: ByteArray, head: HostFrame, keys: RequestKeys): RequestArgs? = try {
            parse(frame, head, keys)
        } catch (e: WireException) {
            null
        }

        private fun parse(frame: ByteArray, head: HostFrame, keys: RequestKeys): RequestArgs? {
            if (!head.hasArgs) return null
            val reader = WireReader(frame, head.argsStart, head.argsEnd)
            if (reader.peek() != RECORD) return null
            reader.u8()
            val count = reader.count(3)
            if (count > MAX_FIELDS) return null

            val fields = ArrayList<Field>(count)
            var method: String? = null
            var url: String? = null
            var pairs: List<HeaderPair>? = null
            repeat(count) {
                val start = reader.pos
                val key = reader.u16()
                when (key) {
                    keys.method -> method = text(reader)
                    keys.url -> url = text(reader)
                    keys.headers -> pairs = headers(reader)
                    else -> reader.skip()
                }
                fields += Field(key, start, reader.pos)
            }
            if (!reader.atEnd) return null
            return RequestArgs(frame, head, keys, fields, pairs, method ?: return null, url ?: return null)
        }

        /**
         * Reads the method and the address of the request in [frame] and nothing else, or gives null if the arguments
         * have another shape than a request has. The headers are passed over as one value: neither a name nor a value
         * of them is read.
         */
        fun line(frame: ByteArray, head: HostFrame, keys: RequestKeys): RequestLine? = try {
            parseLine(frame, head, keys)
        } catch (e: WireException) {
            null
        }

        private fun parseLine(frame: ByteArray, head: HostFrame, keys: RequestKeys): RequestLine? {
            if (!head.hasArgs) return null
            val reader = WireReader(frame, head.argsStart, head.argsEnd)
            if (reader.peek() != RECORD) return null
            reader.u8()
            val count = reader.count(3)
            if (count > MAX_FIELDS) return null

            var method: String? = null
            var url: String? = null
            var id: Int? = null
            repeat(count) {
                val key = reader.u16()
                when {
                    key == keys.method -> method = text(reader)
                    key == keys.url -> url = text(reader)
                    key == keys.id && reader.peek() == WHOLE -> id = (reader.value() as WireValue.I32).value
                    else -> reader.skip()
                }
            }
            if (!reader.atEnd) return null
            return RequestLine(method ?: return null, url ?: return null, id)
        }

        private fun text(reader: WireReader): String? {
            if (reader.peek() != TEXT) {
                reader.skip()
                return null
            }
            return (reader.value() as WireValue.Str).value
        }

        /** The pairs of the headers with their names in small letters. The value of a pair is passed, never read. */
        private fun headers(reader: WireReader): List<HeaderPair>? {
            if (reader.peek() != LIST) {
                reader.skip()
                return null
            }
            reader.u8()
            val count = reader.count()
            val pairs = ArrayList<HeaderPair>(count)
            repeat(count) {
                val start = reader.pos
                var name: String? = null
                if (reader.peek() == LIST) {
                    reader.u8()
                    val parts = reader.count()
                    repeat(parts) { part ->
                        if (part == 0 && reader.peek() == TEXT) {
                            name = (reader.value() as WireValue.Str).value.lowercase()
                        } else {
                            reader.skip()
                        }
                    }
                } else {
                    reader.skip()
                }
                pairs += HeaderPair(start, reader.pos, name)
            }
            return pairs
        }
    }
}
