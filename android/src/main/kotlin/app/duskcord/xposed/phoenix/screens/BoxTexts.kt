package app.duskcord.xposed.phoenix.screens

/**
 * The text of each message box, by the id of its view, as Phoenix's own field shows it.
 *
 * Phoenix's core tells every text back that the user typed, as the prop `value`. Phoenix's field leaves that prop out
 * until the core took all that the user typed, and so does this. A text in the prop `forceValue` counts at once. It
 * can name how often the text of the field had changed when the core chose it. If the user typed since, the field puts
 * both together, and tells what comes out of it as typed.
 *
 * The texts stay in memory. They never go to the log.
 */
internal class BoxTexts {
    /** A text of the core that more can follow, as the user typed since. If nothing does, it counts, see [settle]. */
    class Doubt(val text: String)

    private class Box {
        var text: String? = null

        /** What the user typed and the core may still tell back, the last one at the end. */
        val typed = ArrayDeque<String>()

        /** How often the text of Phoenix's field changed, as the field counts it. */
        var count = 0L

        var doubt: Doubt? = null
    }

    private val boxes = HashMap<Int, Box>()

    /** The text of the box [id], or null while nothing told it. */
    operator fun get(id: Int): String? = boxes[id]?.text

    /** The user typed, so the box [id] holds [text]. [count] is how often its text changed by then, if that is known. */
    fun typed(id: Int, text: String, count: Long?) {
        val box = boxOf(id)
        box.doubt = null
        count?.let { box.count = it }
        // The core doesn't tell a text again that the box has already
        if (box.text == text) return
        box.text = text
        box.typed += text
        if (box.typed.size > MAX_TYPED) box.typed.removeFirst()
    }

    /** The core told [text] for the box [id]. Returns whether the box holds another text now. */
    fun tell(id: Int, text: String): Boolean {
        val box = boxOf(id)
        // The same text can have been typed twice, so the first one counts
        val at = box.typed.indexOf(text)
        repeat(at + 1) { box.typed.removeFirst() }
        val isLast = box.typed.isEmpty()
        box.doubt = if (isLast) null else Doubt(text)
        // A text that the user never typed is the core's own
        return (isLast || at < 0) && put(box, text)
    }

    /** The core put [text] into the box [id], knowing [count] changes of its text. Returns whether it holds another one now. */
    fun force(id: Int, text: String, count: Long?): Boolean {
        val box = boxOf(id)
        box.doubt = null
        // The user typed since. What Phoenix's field makes of both comes as typed.
        if (count != null && count < box.count) return false
        box.typed.clear()
        return put(box, text)
    }

    /** The text that [tell] got last for the box [id], while more can follow it. */
    fun doubt(id: Int): Doubt? = boxes[id]?.doubt

    /** Some time went by since [doubt]. Returns whether the box [id] holds another text now, as nothing came after it. */
    fun settle(id: Int, doubt: Doubt): Boolean {
        val box = boxes[id]?.takeIf { it.doubt === doubt } ?: return false
        box.doubt = null
        box.typed.clear()
        return put(box, doubt.text)
    }

    fun remove(id: Int) {
        boxes.remove(id)
    }

    fun clear() = boxes.clear()

    private fun boxOf(id: Int) = boxes.getOrPut(id, ::Box)

    private fun put(box: Box, text: String): Boolean {
        if (box.text == text) return false
        box.text = text
        return true
    }

    private companion object {
        /** More than anyone types before the core answers. */
        const val MAX_TYPED = 64
    }
}
