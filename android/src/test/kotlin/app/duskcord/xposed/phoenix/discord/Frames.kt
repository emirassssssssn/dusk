package app.duskcord.xposed.phoenix.discord

import app.duskcord.xposed.phoenix.wire.HostFrame
import app.duskcord.xposed.phoenix.wire.HostNames
import app.duskcord.xposed.phoenix.wire.WireValue
import app.duskcord.xposed.phoenix.wire.WireWriter

/** Frames as Phoenix's core writes them, for the tests of this package. */
internal object Frames {
    /** A small table of host names with the names that Duskcord reads, at places of its own. */
    val names = HostNames(
        listOf("-", "Networking", "", "Networking.cancel", "Networking.request", "@http", "@ws", "id", "method", "url", "headers", "Timing"),
    )

    val keys = RequestKeys.of(names)!!

    const val ID = 7
    const val SEND = "https://discord.com/api/v9/channels/123/messages"

    /** A secret that no test may find outside the frame it came in. */
    val secret = listOf("to", "ken", "-of-", "the-", "user").joinToString("")

    fun headers(vararg more: Pair<String, String>): WireValue = WireValue.Arr(
        (listOf("authorization" to secret, "content-type" to "application/json") + more).map { (name, value) ->
            WireValue.Arr(listOf(WireValue.of(name), WireValue.of(value)))
        },
    )

    /** A call of `Networking.request`. */
    fun request(
        method: String = "POST",
        url: String = SEND,
        body: String = """{"content":"hello","nonce":"99","tts":false,"flags":0}""",
        headers: WireValue = headers(),
        module: Int = keys.module,
        call: Int = keys.request,
        id: Int = 42,
    ): ByteArray {
        val args = WireValue.Obj(
            listOf(
                ID to WireValue.of(id),
                keys.method to WireValue.of(method),
                keys.url to WireValue.of(url),
                keys.headers to headers,
            ),
        )
        return frame(HostFrame.CALL, module, call, args, body.toByteArray())
    }

    fun frame(kind: Int, module: Int, method: Int, args: WireValue?, body: ByteArray): ByteArray {
        val record = WireWriter().apply { if (args != null) value(args) }.toByteArray()
        return WireWriter().apply {
            u8(kind)
            u8(0)
            u16(module)
            u16(method)
            u16(0)
            i32(5)
            i32(record.size)
            bytes(record)
            bytes(body)
        }.toByteArray()
    }

    /** A request for the messages of a channel, with the number [id]. */
    fun load(channel: String, id: Int, query: String = "?limit=50"): ByteArray =
        request(method = "GET", url = "https://discord.com/api/v9/channels/$channel/messages$query", body = "", id = id)

    /** A message as Discord's API writes it, with a text that no test may find in a log or in what Duskcord keeps. */
    fun message(
        id: String,
        channel: String,
        author: String,
        bot: Boolean = false,
        mentions: List<String> = emptyList(),
        everyone: Boolean = false,
        guild: String? = null,
    ): String {
        val users = mentions.joinToString(",") { """{"id":"$it","username":"someone"}""" }
        val server = guild?.let { ""","guild_id":"$it"""" } ?: ""
        val robot = if (bot) ""","bot":true""" else ""
        return """{"type":0,"content":"$TEXT","mentions":[$users],"mention_everyone":$everyone,""" +
            """"author":{"username":"writer","id":"$author"$robot},"attachments":[{"id":"5"}],""" +
            """"id":"$id","channel_id":"$channel"$server}"""
    }

    /** What a person wrote in the messages of the tests. */
    const val TEXT = "what a person wrote"

    fun body(frame: ByteArray): String {
        val head = HostFrame.read(frame)!!
        return String(frame, head.argsEnd, frame.size - head.argsEnd)
    }

    fun contains(bytes: ByteArray, text: String): Boolean {
        val needle = text.toByteArray()
        return (0..bytes.size - needle.size).any { at -> needle.indices.all { bytes[at + it] == needle[it] } }
    }
}
