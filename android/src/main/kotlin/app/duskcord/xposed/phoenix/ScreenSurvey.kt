package app.duskcord.xposed.phoenix

/**
 * Notes the names that Phoenix gives the views of its own screens.
 *
 * A plugin or a style can only change a view of Phoenix that Duskcord finds again. Phoenix names a part of its views
 * for screen readers and tests, such as `settings.row.logout`, and those names are the only thing a view can be found
 * by. Which names its screens have is only known on a phone. So Duskcord writes each name once to Phoenix's log
 * file, which the user can share.
 *
 * A name comes out of Discord's code. Still, only names of small letters, digits, dots, dashes, underscores and
 * colons count, with a letter in them, and a long number becomes `#`. So the name of a part of a message, which ends
 * with a colon and the id of the message, shows as `message.content:#`. A text that the user wrote or sees is never
 * read: in a batch a prop is its key, then its value, and only a text behind the key of the name counts.
 */
internal class ScreenSurvey(private val accessibilityId: Int, private val note: (String) -> Unit) {
    private val seen = HashSet<String>()
    private var lines = 0

    /** Names that the list didn't take, as they hold other letters. */
    private var refused = 0

    /** Whether the list still takes names. Once it is full, a batch costs nothing. */
    val open: Boolean get() = lines < MAX_LINES && seen.size < MAX_NAMES

    /** Looks at one batch of Phoenix's core, the first [length] bytes. Costs one pass over them. */
    fun look(bytes: ByteArray, length: Int) {
        if (!open) return

        val fresh = ArrayList<String>()
        refused += names(bytes, length, accessibilityId) { name ->
            if (seen.size < MAX_NAMES && seen.add(name)) fresh += name
        }
        for (line in fresh.chunked(NAMES_PER_LINE)) {
            if (lines >= MAX_LINES) break
            lines++
            note("Phoenix names views in a batch of $length bytes: ${line.joinToString(" ")}")
        }
        if (!open) note("The list of Phoenix's view names is full and ends here. It left out $refused names with other letters")
    }

    companion object {
        const val MAX_NAMES = 600
        const val MAX_LINES = 120
        const val NAMES_PER_LINE = 12

        /** The longest name that counts. */
        private const val MAX_LENGTH = 80

        /** What a text value starts with in a batch, before its length in 32 bits. */
        private const val TEXT_TAG: Byte = 6

        private val LONG_NUMBER = Regex("[0-9]{4,}")

        /**
         * Gives [take] every name in the first [length] bytes, in order, with long numbers as `#`. Returns how many
         * names it left out for their letters.
         */
        fun names(bytes: ByteArray, length: Int, accessibilityId: Int, take: (String) -> Unit): Int {
            val end = minOf(length, bytes.size)
            var refused = 0
            // A value starts 7 bytes into its prop: 2 of the key, 1 of the tag, 4 of the length
            var at = 7
            while (at < end) {
                if (bytes[at - 5] != TEXT_TAG) {
                    at++
                    continue
                }
                val key = (bytes[at - 7].toInt() and 0xFF) or ((bytes[at - 6].toInt() and 0xFF) shl 8)
                val size = (bytes[at - 4].toInt() and 0xFF) or
                    ((bytes[at - 3].toInt() and 0xFF) shl 8) or
                    ((bytes[at - 2].toInt() and 0xFF) shl 16) or
                    ((bytes[at - 1].toInt() and 0xFF) shl 24)
                if (key != accessibilityId || size !in 1..MAX_LENGTH || at + size > end) {
                    at++
                    continue
                }

                if (plain(bytes, at, size)) {
                    take(String(bytes, at, size, Charsets.US_ASCII).replace(LONG_NUMBER, "#"))
                } else {
                    refused++
                }
                at += size
            }
            return refused
        }

        /**
         * Whether the bytes hold only small letters, digits, dots, dashes, underscores and colons, and at least one
         * letter.
         */
        private fun plain(bytes: ByteArray, at: Int, size: Int): Boolean {
            var letters = 0
            for (i in at until at + size) {
                val char = bytes[i].toInt().toChar()
                if (char in 'a'..'z') letters++ else if (!other(char)) return false
            }
            return letters > 0
        }

        private fun other(char: Char) = char in '0'..'9' || char == '.' || char == '-' || char == '_' || char == ':'

        /**
         * The name as it may go to the log, by the same rule as the list of names: with long numbers as `#`, or null
         * for a name with other letters, which could be a text of the user.
         */
        fun printable(name: String): String? {
            if (name.isEmpty() || name.length > MAX_LENGTH) return null
            var letters = 0
            for (char in name) {
                if (char in 'a'..'z') letters++ else if (!other(char)) return null
            }
            return if (letters > 0) name.replace(LONG_NUMBER, "#") else null
        }
    }
}
