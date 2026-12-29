package app.duskcord.xposed.phoenix.js

import kotlin.io.encoding.Base64

/**
 * A `data:` address, which carries its content in itself, such as a picture that a plugin ships in its script.
 * Phoenix's image views only read files and links, so Duskcord saves the content to a file.
 */
internal class DataUri(val mime: String, val bytes: ByteArray) {
    /** The ending of a file for the content, by its type. Empty for a type that isn't a picture Duskcord knows. */
    val extension: String
        get() = when (mime) {
            "image/png" -> ".png"
            "image/jpeg", "image/jpg" -> ".jpg"
            "image/webp" -> ".webp"
            "image/gif" -> ".gif"
            "image/bmp" -> ".bmp"
            "image/svg+xml" -> ".svg"
            else -> ""
        }

    companion object {
        /** Tolerant, as scripts write these addresses by hand: line breaks and a missing `=` at the end are fine. */
        private val lenient = Base64.Mime.withPadding(Base64.PaddingOption.PRESENT_OPTIONAL)

        /** Reads `data:[type][;base64],content`. Null if [uri] is no such address or its content can't be read. */
        fun parse(uri: String): DataUri? {
            if (!uri.startsWith("data:", ignoreCase = true)) return null
            val comma = uri.indexOf(',')
            if (comma < 0) return null

            val head = uri.substring(5, comma).split(';').map { it.trim() }
            val mime = head.first().lowercase().ifEmpty { "text/plain" }
            val content = uri.substring(comma + 1)
            val bytes = if (head.drop(1).any { it.equals("base64", ignoreCase = true) }) {
                runCatching { lenient.decode(content) }.getOrNull() ?: return null
            } else {
                percentDecode(content) ?: return null
            }
            return DataUri(mime, bytes)
        }

        /** Content that isn't base64 is written like the query of a link: `%3C` for `<`. */
        private fun percentDecode(text: String): ByteArray? {
            val out = java.io.ByteArrayOutputStream(text.length)
            var at = 0
            while (at < text.length) {
                if (text[at] != '%') {
                    val end = text.indexOf('%', at).let { if (it < 0) text.length else it }
                    out.write(text.substring(at, end).toByteArray(Charsets.UTF_8))
                    at = end
                    continue
                }
                if (at + 3 > text.length) return null
                out.write(text.substring(at + 1, at + 3).toIntOrNull(16) ?: return null)
                at += 3
            }
            return out.toByteArray()
        }
    }
}
