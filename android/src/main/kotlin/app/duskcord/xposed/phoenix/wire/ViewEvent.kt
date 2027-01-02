// The format of this file comes from Sunbird's crate phoenix_wire (https://github.com/sunbird-tools/sunbird),
// Copyright (C) 2026 Sunbird contributors, licensed under the EUPL-1.2. Duskcord distributes it under the GPL-3.0,
// as the compatibility clause of the EUPL-1.2 allows.

package app.duskcord.xposed.phoenix.wire

/**
 * An event of a view, such as a press, that Phoenix's Java side sends its core.
 *
 * [event] is a key of Phoenix's prop table.
 */
internal data class ViewEvent(val node: Int, val event: Int, val payload: WireValue) {
    companion object {
        /**
         * Reads the body that `GuestHost` gets before it adds its 4 zero bytes: `01 01`, the node in 32 bits, the event
         * in 16 bits and an optional value. Null for anything else.
         */
        fun decode(body: ByteArray): ViewEvent? {
            if (body.size < 8 || body[0].toInt() != 1 || body[1].toInt() != 1) return null
            return try {
                val reader = WireReader(body, 2)
                val node = reader.i32()
                val event = reader.u16()
                val payload = if (reader.atEnd) WireValue.Null else reader.value()
                ViewEvent(node, event, payload)
            } catch (_: WireException) {
                null
            }
        }

        /** The body of an event as [decode] reads it, for an event that Duskcord hands to the core itself. */
        fun encode(node: Int, event: Int, payload: WireValue): ByteArray {
            val writer = WireWriter(32)
            writer.u8(1)
            writer.u8(1)
            writer.i32(node)
            writer.u16(event)
            writer.value(payload)
            return writer.toByteArray()
        }
    }
}
