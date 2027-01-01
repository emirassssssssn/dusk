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
    ): ByteArray {
        val args = WireValue.Obj(
            listOf(
                ID to WireValue.of(42),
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

    fun body(frame: ByteArray): String {
        val head = HostFrame.read(frame)!!
        return String(frame, head.argsEnd, frame.size - head.argsEnd)
    }

    fun contains(bytes: ByteArray, text: String): Boolean {
        val needle = text.toByteArray()
        return (0..bytes.size - needle.size).any { at -> needle.indices.all { bytes[at + it] == needle[it] } }
    }
}
