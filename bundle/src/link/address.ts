/** Port of `deno run link`, unless the address names another. */
export const DefaultLinkPort = 4041

/** Letters of a code: Crockford's base 32, without I, L, O and U. */
const CodeAlphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const CodeLength = 12

/**
 * What is wrong with a typed address:
 * - `invalid`: no address in numbers, or no port from 1 to 65535.
 * - `not-local`: an address outside of the phone's own network.
 */
export type AddressProblem = 'invalid' | 'not-local'

const Ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
const Ipv6 = /^[0-9a-f:.]+$/

/** The four numbers of an IPv4 address, or `undefined`. */
function readIpv4(text: string) {
    const match = Ipv4.exec(text)
    if (!match) return
    const parts = match.slice(1).map(Number)
    return parts.every(part => part <= 255) ? parts : undefined
}

const isLocalIpv4 = ([a, b]: number[]) =>
    a === 10 ||
    a === 127 ||
    (a === 172 && b! >= 16 && b! <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)

/** The eight groups of an IPv6 address, or `undefined` for none. */
function expandIpv6(text: string): number[] | undefined {
    const halves = text.split('::')
    if (halves.length > 2) return

    const head = halves[0] ? halves[0].split(':') : []
    const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : []
    const groups = [...head, ...tail]
    if (groups.some(group => !/^[0-9a-f]{1,4}$/.test(group))) return

    const hex = (group: string) => Number.parseInt(group, 16)
    if (halves.length === 1)
        return groups.length === 8 ? groups.map(hex) : undefined
    if (groups.length > 7) return
    return [
        ...head.map(hex),
        ...new Array<number>(8 - groups.length).fill(0),
        ...tail.map(hex),
    ]
}

/** Whether an IPv6 address is this device or a unique local one (fc00::/7). `undefined` for no address. */
function isLocalIpv6(text: string): boolean | undefined {
    if (!text.includes(':') || !Ipv6.test(text)) return

    // An IPv4 address in IPv6 form, which the loader reads as IPv4
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(text)
    if (mapped) {
        const parts = readIpv4(mapped[1]!)
        return parts ? isLocalIpv4(parts) : undefined
    }

    const groups = expandIpv6(text)
    if (!groups) return
    const isLoopback =
        groups[7] === 1 && groups.slice(0, 7).every(group => group === 0)
    return isLoopback || (groups[0]! & 0xfe00) === 0xfc00
}

/**
 * Reads an address as typed: `192.168.1.20`, `192.168.1.20:4041`, `fd00::1` or `[fd00::1]:4041`. Only numbers,
 * and only addresses of the phone's own network. The Android loader checks again before it connects.
 */
export function readAddress(
    text: string,
): { host: string; port: number } | AddressProblem {
    const trimmed = text.trim().toLowerCase()
    let host = trimmed
    let port = DefaultLinkPort

    if (trimmed.startsWith('[')) {
        const match = /^\[([^\]]*)\](?::(\d+))?$/.exec(trimmed)
        if (!match) return 'invalid'
        host = match[1]!
        if (match[2] !== undefined) port = Number(match[2])
    } else if (trimmed.split(':').length === 2) {
        const [name, number] = trimmed.split(':') as [string, string]
        if (!/^\d+$/.test(number)) return 'invalid'
        host = name
        port = Number(number)
    }

    if (!Number.isInteger(port) || port < 1 || port > 65535) return 'invalid'

    const ipv4 = readIpv4(host)
    if (ipv4) return isLocalIpv4(ipv4) ? { host, port } : 'not-local'

    const isLocal = isLocalIpv6(host)
    if (isLocal === undefined) return 'invalid'
    return isLocal ? { host, port } : 'not-local'
}

/**
 * A code as typed, in the form both sides use: capitals, without dashes and spaces, with O as 0 and I or L as 1.
 * Returns `undefined` for a text that is no code.
 */
export function normalizeCode(text: string): string | undefined {
    const code = text
        .toUpperCase()
        .replace(/[\s-]/g, '')
        .replace(/O/g, '0')
        .replace(/[IL]/g, '1')
    if (code.length !== CodeLength) return
    for (const letter of code) if (!CodeAlphabet.includes(letter)) return
    return code
}
