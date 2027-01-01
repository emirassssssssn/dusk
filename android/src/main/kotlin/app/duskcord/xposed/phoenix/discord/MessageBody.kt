package app.duskcord.xposed.phoenix.discord

import java.nio.charset.StandardCharsets

/**
 * The body of the request that sends or edits a message: a JSON object with the text as `content`.
 *
 * Duskcord's scripts get the text and a few facts about the message, and may answer with another text. The new body
 * is the old one with only that value in another place, so every other byte of it stays as Phoenix wrote it.
 */
internal class MessageBody private constructor(
    private val bytes: ByteArray,
    private val contentAt: IntRange?,
    private val flagsAt: IntRange?,
    val content: String?,
    val flags: Long,
    val tts: Boolean,
    val nonce: String?,
    val replyTo: String?,
    val stickers: Int,
    val attachments: Int,
) {
    /** What Duskcord's scripts get of the message. Nothing else of the body goes to them. */
    fun fields(): Map<String, Any?> = mapOf(
        "content" to (content ?: ""),
        "flags" to flags.toDouble(),
        "tts" to tts,
        "nonce" to nonce,
        "replyTo" to replyTo,
        "stickers" to stickers.toDouble(),
        "attachments" to attachments.toDouble(),
    )

    /**
     * The body with [newContent] as its text and [newFlags] as its flags. Null for one of them keeps what the body
     * has. Returns the same bytes if nothing changes.
     */
    fun with(newContent: String?, newFlags: Long?): ByteArray {
        val text = newContent?.takeIf { it != (content ?: "") }
        val number = newFlags?.takeIf { it != flags }
        if (text == null && number == null) return bytes

        // A value that the body has changes in its place. One that it lacks comes as a new member.
        val changes = ArrayList<Triple<Int, Int, ByteArray>>()
        val added = ArrayList<String>()
        if (text != null) {
            val quoted = JsonScan.quote(text)
            if (contentAt != null) {
                changes += Triple(contentAt.first, contentAt.last + 1, quoted.toByteArray(StandardCharsets.UTF_8))
            } else {
                added += "\"content\":$quoted"
            }
        }
        if (number != null) {
            if (flagsAt != null) {
                changes += Triple(flagsAt.first, flagsAt.last + 1, number.toString().toByteArray(StandardCharsets.US_ASCII))
            } else {
                added += "\"flags\":$number"
            }
        }
        if (added.isNotEmpty()) {
            // Right behind the brace that opens the body, before its other members
            val at = bytes.indexOf('{'.code.toByte()) + 1
            val members = added.joinToString(",") + if (empty(at)) "" else ","
            changes += Triple(at, at, members.toByteArray(StandardCharsets.UTF_8))
        }
        // From the end of the body to its start, so the places before a change stay right
        changes.sortByDescending { it.first }

        var out = bytes
        for ((from, to, value) in changes) {
            val next = ByteArray(out.size - (to - from) + value.size)
            System.arraycopy(out, 0, next, 0, from)
            System.arraycopy(value, 0, next, from, value.size)
            System.arraycopy(out, to, next, from + value.size, out.size - to)
            out = next
        }
        return out
    }

    /** Whether the body has no member, from [from] behind its opening brace on. */
    private fun empty(from: Int): Boolean {
        var at = from
        while (at < bytes.size && bytes[at].toInt().toChar().isWhitespace()) at++
        return at < bytes.size && bytes[at] == '}'.code.toByte()
    }

    companion object {
        /** A body is never this long. A longer one is something else, and stays as it is. */
        const val MAX_BYTES = 256 * 1024

        /** Discord's flag for a message that notifies nobody. */
        const val SILENT = 4096L

        /** Reads [bytes], or gives null if they are no JSON object that Duskcord can change. */
        fun read(bytes: ByteArray): MessageBody? {
            if (bytes.isEmpty() || bytes.size > MAX_BYTES) return null
            return try {
                parse(bytes)
            } catch (e: JsonShapeException) {
                null
            } catch (e: IndexOutOfBoundsException) {
                null
            }
        }

        private fun parse(bytes: ByteArray): MessageBody? {
            val scan = JsonScan(bytes)
            if (!scan.atObject) return null

            var contentAt: IntRange? = null
            var flagsAt: IntRange? = null
            var content: String? = null
            var flags = 0L
            var tts = false
            var nonce: String? = null
            var replyTo: String? = null
            var stickers = 0
            var attachments = 0

            scan.members { name ->
                when (name) {
                    "content" -> if (scan.atString) {
                        // The check went past the space before the text
                        val from = scan.pos
                        content = scan.string()
                        contentAt = from until scan.pos
                    } else {
                        // A message without a text has null here
                        val from = scan.skip()
                        contentAt = from until scan.pos
                    }

                    "flags" -> {
                        val from = scan.skip()
                        val number = scan.textFrom(from).toLongOrNull()
                        if (number != null) {
                            flags = number
                            flagsAt = from until scan.pos
                        } else {
                            // null, which Discord reads as no flags
                            flagsAt = from until scan.pos
                        }
                    }

                    "tts" -> tts = scan.plain() == "true"
                    "nonce" -> nonce = if (scan.atString) scan.string() else scan.plain().takeIf { it != "null" }
                    "message_reference" -> if (scan.atObject) {
                        scan.members { part -> if (part == "message_id") replyTo = scan.stringOrNull() else scan.skip() }
                    } else {
                        scan.skip()
                    }

                    "sticker_ids" -> stickers = count(scan)
                    "attachments" -> attachments = count(scan)
                    else -> scan.skip()
                }
            }
            // Something behind the object means another format
            if (scan.peek() != -1) return null
            return MessageBody(bytes, contentAt, flagsAt, content, flags, tts, nonce, replyTo, stickers, attachments)
        }

        private fun count(scan: JsonScan): Int {
            if (!scan.atArray) {
                scan.skip()
                return 0
            }
            var items = 0
            scan.items {
                scan.skip()
                items++
            }
            return items
        }
    }
}
