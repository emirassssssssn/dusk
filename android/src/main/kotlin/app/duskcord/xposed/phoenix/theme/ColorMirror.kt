package app.duskcord.xposed.phoenix.theme

import app.duskcord.xposed.phoenix.wire.WireWriter

/**
 * The colors of the views that are on screen, as they came before any theme changed them.
 *
 * A view keeps its colors until Phoenix's core sends new ones. So when the theme changes, Duskcord sends the colors of
 * every view again, in the new theme. For that it keeps each prop that holds colors, by the view that has it.
 *
 * Phoenix's Java side passes over a change of a view it doesn't have, and the core names every view it takes away. So a
 * view that is still kept here by mistake does no harm.
 *
 * Only the thread of Phoenix's core uses this.
 */
internal class ColorMirror(private val maxBytes: Int = MAX_BYTES) {
    /** A prop of a view: its value as it came, and where the colors are in it. */
    private class Held(val key: Int, val value: ByteArray, val siteAt: IntArray, val siteColor: IntArray, val siteUse: ByteArray) {
        val cost get() = value.size + siteAt.size * 9 + HELD_COST
    }

    private val nodes = HashMap<Int, ArrayList<Held>>()

    /** About how many bytes the kept props take. */
    var bytes = 0
        private set

    /**
     * True once there were more views than fit. Their colors were let go then, so a change of the theme can't reach
     * the views from before. The views that come after are kept again.
     */
    var overflowed = false
        private set

    val views get() = nodes.size

    /** Forgets everything, as when Phoenix's core starts again and its views start from nothing. */
    fun clear() {
        nodes.clear()
        bytes = 0
        overflowed = false
    }

    /**
     * Takes in what a batch did, from its scan. [source] holds the batch. [keeps] tells whose views to keep, by the id
     * of a view.
     */
    fun apply(scan: BatchScan, source: ByteArray, keeps: (node: Int) -> Boolean) {
        for (i in 0 until scan.events) {
            val node = scan.eventNode[i]
            when (scan.eventKind[i]) {
                BatchScan.CREATED, BatchScan.DELETED -> forget(node)
                BatchScan.PROP -> if (keeps(node)) hold(scan, source, i)
            }
        }

        if (bytes > maxBytes) {
            nodes.clear()
            bytes = 0
            overflowed = true
        }
    }

    /** Gives [each] the colors of the kept views that [of] names by their ids, as they came. */
    fun eachColor(of: (node: Int) -> Boolean, each: (color: Int) -> Unit) {
        for ((node, held) in nodes) {
            if (!of(node)) continue
            for (prop in held) for (color in prop.siteColor) each(color)
        }
    }

    private fun forget(node: Int) {
        val held = nodes.remove(node) ?: return
        for (prop in held) bytes -= prop.cost
    }

    private fun hold(scan: BatchScan, source: ByteArray, event: Int) {
        val node = scan.eventNode[event]
        val key = scan.eventKey[event]
        val count = scan.eventSites[event]

        var held = nodes[node]
        if (held != null) {
            val at = held.indexOfFirst { it.key == key }
            if (at >= 0) bytes -= held.removeAt(at).cost
        }
        // The prop holds no color now, so there is nothing to send again
        if (count == 0) {
            if (held != null && held.isEmpty()) nodes.remove(node)
            return
        }

        val start = scan.eventStart[event]
        val first = scan.eventSite[event]
        val prop = Held(
            key = key,
            value = source.copyOfRange(start, scan.eventEnd[event]),
            siteAt = IntArray(count) { scan.siteAt[first + it] - start },
            siteColor = scan.siteColor.copyOfRange(first, first + count),
            siteUse = scan.siteUse.copyOfRange(first, first + count),
        )
        if (held == null) {
            held = ArrayList(2)
            nodes[node] = held
        }
        held += prop
        bytes += prop.cost
    }

    /**
     * The batches that change the kept views from the colors of [before] to the colors of [after]. Each of the two
     * tells the palette for a view by its id, with null where Discord's own colors show.
     *
     * A prop goes into a batch only if one of its colors changes.
     */
    fun repaint(before: (node: Int) -> Palette?, after: (node: Int) -> Palette?): List<ByteArray> {
        val batches = ArrayList<ByteArray>()
        var writer = newBatch()
        var updates = 0
        val changed = ArrayList<Held>(4)

        for ((node, held) in nodes) {
            val old = before(node)
            val new = after(node)
            if (old === new) continue

            changed.clear()
            for (prop in held) if (differs(prop, old, new)) changed += prop
            if (changed.isEmpty()) continue

            writer.u8(OP_UPDATE)
            writer.i32(node)
            writer.u16(changed.size)
            for (prop in changed) {
                writer.u16(prop.key)
                writer.bytes(painted(prop, new))
            }

            updates++
            if (updates >= BATCH_UPDATES || writer.size >= BATCH_BYTES) {
                batches += writer.toByteArray()
                writer = newBatch()
                updates = 0
            }
        }

        if (updates > 0) batches += writer.toByteArray()
        return batches
    }

    private fun differs(prop: Held, old: Palette?, new: Palette?): Boolean {
        for (i in prop.siteColor.indices) {
            val color = prop.siteColor[i]
            val use = ColorUse.entries[prop.siteUse[i].toInt()]
            if ((old?.paint(use, color) ?: color) != (new?.paint(use, color) ?: color)) return true
        }
        return false
    }

    /** The value of a kept prop in the colors of [palette], or as it came with null. */
    private fun painted(prop: Held, palette: Palette?): ByteArray {
        if (palette == null) return prop.value
        val value = prop.value.copyOf()
        for (i in prop.siteColor.indices) {
            val color = prop.siteColor[i]
            val new = palette.paint(ColorUse.entries[prop.siteUse[i].toInt()], color)
            if (new != color) BatchPaint.put(value, prop.siteAt[i], new)
        }
        return value
    }

    private fun newBatch() = WireWriter(1024).apply { u8(BatchPaint.VERSION) }

    private companion object {
        /** Enough for the views of the screens that are open, with the texts of a long chat. */
        const val MAX_BYTES = 12 * 1024 * 1024

        /** What a kept prop takes besides its bytes, roughly. */
        const val HELD_COST = 96

        const val OP_UPDATE = 2
        const val BATCH_UPDATES = 64
        const val BATCH_BYTES = 48 * 1024
    }
}

/** Changes colors in the bytes of a batch. */
internal object BatchPaint {
    const val VERSION = 1

    /**
     * Puts [color] in the place of the color whose tag is at [at].
     *
     * The number keeps its kind and its length, so nothing else of the batch moves. Phoenix reads a color from the low
     * 32 bits of either kind, and the high bits of the long kind are zero for every color.
     */
    fun put(bytes: ByteArray, at: Int, color: Int) {
        bytes[at + 1] = color.toByte()
        bytes[at + 2] = (color shr 8).toByte()
        bytes[at + 3] = (color shr 16).toByte()
        bytes[at + 4] = (color shr 24).toByte()
    }
}
