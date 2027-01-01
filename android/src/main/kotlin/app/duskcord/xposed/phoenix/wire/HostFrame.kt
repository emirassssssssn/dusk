// The format of this file comes from Sunbird's crate phoenix_wire (https://github.com/sunbird-tools/sunbird),
// Copyright (C) 2026 Sunbird contributors, licensed under the EUPL-1.2. Duskcord distributes it under the GPL-3.0,
// as the compatibility clause of the EUPL-1.2 allows.

package app.duskcord.xposed.phoenix.wire

/**
 * The head of a frame between Phoenix's core and a module of its Java side: a call of the core into a module, through
 * `GuestHost.invoke`, or an event of a module for the core. See `docs/phoenix.md`.
 *
 * The frame is a kind, a zero, the module and the method as 16-bit numbers, two zeros, a 32-bit number of the call and
 * the 32-bit length of the arguments. Then come the arguments as one value, then a body of raw bytes. The module and
 * the method are places in Phoenix's table of host names, see [HostNames].
 */
internal class HostFrame private constructor(val kind: Int, val module: Int, val method: Int, val argsEnd: Int) {
    val argsStart get() = HEADER

    /** Whether the frame has arguments. A call without any has no bytes for them. */
    val hasArgs get() = argsEnd > HEADER

    companion object {
        const val HEADER = 16

        /** A call of the core into a module. */
        const val CALL = 1

        /** An event of a module for the core. Its number is in the place of the method. */
        const val EVENT = 3

        private const val KINDS = 4

        /** Whether [frame] is a call of [method] of [module]. Reads six bytes, as every call of the core comes by. */
        fun calls(frame: ByteArray, module: Int, method: Int): Boolean =
            frame.size >= HEADER && frame[0].toInt() == CALL && u16(frame, 2) == module && u16(frame, 4) == method

        /** The head of [frame], or null if it is no frame of a module. A batch of views starts with four zeros. */
        fun read(frame: ByteArray): HostFrame? {
            if (frame.size < HEADER) return null
            val kind = frame[0].toInt()
            if (kind !in 1..KINDS) return null
            val length = i32(frame, 12)
            if (length < 0 || length > frame.size - HEADER) return null
            return HostFrame(kind, u16(frame, 2), u16(frame, 4), HEADER + length)
        }

        /** [frame] with other arguments and another body. The rest of the head stays. */
        fun rebuild(frame: ByteArray, args: ByteArray, body: ByteArray): ByteArray {
            val out = ByteArray(HEADER + args.size + body.size)
            System.arraycopy(frame, 0, out, 0, HEADER)
            out[12] = args.size.toByte()
            out[13] = (args.size shr 8).toByte()
            out[14] = (args.size shr 16).toByte()
            out[15] = (args.size shr 24).toByte()
            System.arraycopy(args, 0, out, HEADER, args.size)
            System.arraycopy(body, 0, out, HEADER + args.size, body.size)
            return out
        }

        private fun u16(bytes: ByteArray, at: Int) = (bytes[at].toInt() and 0xFF) or ((bytes[at + 1].toInt() and 0xFF) shl 8)

        private fun i32(bytes: ByteArray, at: Int) = u16(bytes, at) or (u16(bytes, at + 2) shl 16)
    }
}

/**
 * Phoenix's table of host names: the modules of its Java side, their methods as `Module.method`, their events as
 * `@event`, and the fields of their arguments. A name's place in the table is its number, and Discord gives new
 * numbers with any update, so the table is read from the app that runs.
 *
 * A name that has two places counts as unknown, as nothing says which one is meant.
 */
internal class HostNames(names: List<String>) {
    private val places = HashMap<String, Int>(names.size * 2)

    /** How many places hold a name. */
    val size: Int

    init {
        val twice = HashSet<String>()
        var named = 0
        names.forEachIndexed { place, name ->
            if (name.isEmpty()) return@forEachIndexed
            named++
            if (places.put(name, place) != null) twice += name
        }
        twice.forEach(places::remove)
        size = named
    }

    fun number(name: String): Int? = places[name]

    /** The numbers of a method: its module and the method itself. */
    fun method(name: String): Pair<Int, Int>? {
        val module = number(name.substringBefore('.')) ?: return null
        return module to (number(name) ?: return null)
    }

    /** Whether this is the table: it holds one of the names of [ANCHORS]. */
    val known: Boolean
        get() = ANCHORS.any { it.trim() in places }

    companion object {
        /**
         * Pieces of the text that Discord's code builds the table from: names with the line breaks around them.
         * Discord's compiler cuts the text into a few long ones where it wants, also inside a name, so one piece can
         * be missing. The others are whole then.
         */
        val ANCHORS = listOf("\nNetworking.request\n", "\nNetworking.cancel\n", "\nWebSocket.sendText\n", "\nWebSocket.open\n")
    }
}
