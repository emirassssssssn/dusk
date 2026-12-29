package app.duskcord.xposed.link

import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.InetSocketAddress

/** Port of `deno run link`, unless the address names another. */
internal const val DEFAULT_LINK_PORT = 4041

/** What an address typed on the phone leads to. */
internal sealed interface LinkTarget {
    data class Valid(val address: InetSocketAddress) : LinkTarget

    /** No address in numbers, or no port from 1 to 65535. */
    data object Invalid : LinkTarget

    /** An address outside of the phone's own network. */
    data object NotLocal : LinkTarget
}

private val IPV4 = Regex("""(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})""")
private val IPV6 = Regex("""[0-9A-Fa-f:.]+""")

/**
 * Reads an address as typed: `192.168.1.20`, `192.168.1.20:4041`, `fd00::1` or `[fd00::1]:4041`. Only numbers,
 * so that no name lookup can lead somewhere else, and only addresses of the phone's own network.
 */
internal fun readLinkTarget(text: String): LinkTarget {
    val trimmed = text.trim()
    val host: String
    val port: Int

    when {
        trimmed.startsWith("[") -> {
            val end = trimmed.indexOf(']')
            if (end < 0) return LinkTarget.Invalid
            host = trimmed.substring(1, end)
            val rest = trimmed.substring(end + 1)
            port = when {
                rest.isEmpty() -> DEFAULT_LINK_PORT
                rest.startsWith(":") -> rest.substring(1).toIntOrNull() ?: return LinkTarget.Invalid
                else -> return LinkTarget.Invalid
            }
        }

        trimmed.count { it == ':' } == 1 -> {
            host = trimmed.substringBefore(':')
            port = trimmed.substringAfter(':').toIntOrNull() ?: return LinkTarget.Invalid
        }

        else -> {
            host = trimmed
            port = DEFAULT_LINK_PORT
        }
    }

    if (port !in 1..65535) return LinkTarget.Invalid
    val address = parseNumericAddress(host) ?: return LinkTarget.Invalid
    return if (address.isLocalNetwork) LinkTarget.Valid(InetSocketAddress(address, port)) else LinkTarget.NotLocal
}

private fun parseNumericAddress(host: String): InetAddress? {
    IPV4.matchEntire(host)?.let { match ->
        val parts = match.groupValues.drop(1).map { it.toInt() }
        if (parts.any { it > 255 }) return null
        return InetAddress.getByAddress(ByteArray(4) { parts[it].toByte() })
    }

    // Java reads a text with a colon as an IPv6 address and never looks it up
    if (':' !in host || !IPV6.matches(host)) return null
    return runCatching { InetAddress.getByName(host) }.getOrNull()
}

/**
 * Whether an address is on the phone's own network: this device, a private IPv4 range (10/8, 172.16/12,
 * 192.168/16), IPv4 link-local, or an IPv6 unique local address (fc00::/7).
 */
internal val InetAddress.isLocalNetwork: Boolean
    get() = when (this) {
        is Inet4Address -> isLoopbackAddress || isSiteLocalAddress || isLinkLocalAddress
        is Inet6Address -> isLoopbackAddress || (address[0].toInt() and 0xfe) == 0xfc
        else -> false
    }
