package app.duskcord.xposed.phoenix.style

import app.duskcord.xposed.phoenix.discord.MessageFactsReader

/**
 * What plugins put on the row of a message in Phoenix's chat: a color behind it, and a line at its left edge. In the
 * other client Discord asks its own code for both when it draws a row, and plugins change the answer.
 *
 * [PhoenixStyler] puts them on, as it follows a row also when Phoenix shows another message in it.
 */
internal data class MessageMark(
    /** The 32 bits of an ARGB value, or null for no color. */
    val background: Long?,
    val edge: Long?,
) {
    companion object {
        /** Marks at one time. A chat shows some dozen messages, and the scripts keep the ones of before. */
        const val MAX = 1000

        /** How wide the line at the edge is. */
        const val EDGE_WIDTH = 2

        /**
         * Reads what the scripts hand over: for each message a list with its id, the color behind it and the color of
         * the line, where null stands for none. What isn't built like this is left out.
         */
        fun read(value: Any?): Map<Long, MessageMark> {
            val out = HashMap<Long, MessageMark>()
            for (item in value as? List<*> ?: return out) {
                if (out.size >= MAX) break
                val parts = item as? List<*> ?: continue
                val id = MessageFactsReader.id(parts.getOrNull(0) as? String)
                val mark = MessageMark(color(parts.getOrNull(1)), color(parts.getOrNull(2)))
                if (id != 0L && (mark.background != null || mark.edge != null)) out[id] = mark
            }
            return out
        }

        private fun color(value: Any?): Long? = (value as? Number)?.toLong()?.takeIf { it in 0..0xFFFF_FFFFL }
    }
}
