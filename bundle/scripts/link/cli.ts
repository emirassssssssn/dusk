import { relative } from 'node:path'
import { DefaultLinkPort } from './protocol'
import type { NetworkInterfaceInfo } from 'node:os'
import type { ChalkInstance } from 'chalk'
import type { RelayEvent } from './devtools'
import type { LogLine, PhoneMessage } from './protocol'
import type { RefusalReason, UnlinkReason } from './server'
import type { WatchEvent } from './watch'

/** Commands of the prompt, with what they do. */
export const Commands = {
    help: 'Shows the commands.',
    logs: "Shows or hides the console's lines.",
    paste: 'Takes code of many lines, until a line with .end.',
    run: 'Runs a file on the phone: .run path/to/file.js',
    devtools:
        'Shows the screens of the phone in React DevTools: .devtools, or .devtools 8098 for another port, .devtools stop to end it.',
    watch: 'Runs a plugin from its folder on the phone, again at each change: .watch plugins/my-plugin',
    unwatch:
        'Stops a plugin of .watch: .unwatch my-plugin, or .unwatch for every one.',
    code: 'Makes a new code. A linked phone stays linked.',
    unlink: 'Ends the link with the phone.',
    exit: 'Ends the link and quits.',
} as const

export type CommandName = keyof typeof Commands

export type Input =
    | { type: 'empty' }
    | { type: 'command'; name: CommandName; argument: string }
    | { type: 'code'; code: string }

/** Reads a line of the prompt. A known name after a dot is a command, so that `.5 + 1` still runs. */
export function parseInput(line: string): Input {
    const text = line.trim()
    if (!text) return { type: 'empty' }

    const match = /^\.([a-z]+)(?:\s+(.*))?$/s.exec(text)
    if (match && Object.hasOwn(Commands, match[1]!))
        return {
            type: 'command',
            name: match[1] as CommandName,
            argument: match[2]?.trim() ?? '',
        }
    return { type: 'code', code: line }
}

const isPrivateIpv4 = (address: string) => {
    const [a, b] = address.split('.').map(Number) as [number, number]
    return (
        a === 10 ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 169 && b === 254)
    )
}

/** fc00::/7, whose first group has four digits, as `fc::1` is `00fc::1`. */
const isUniqueLocalIpv6 = (address: string) =>
    /^f[cd][0-9a-f]{2}:/i.test(address)

/**
 * The addresses of this computer that a phone on the same network can link to, as the phone takes them: with the
 * port only when it isn't the usual one. The phone refuses other addresses, so they aren't shown.
 */
export function listAddresses(
    interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
    port: number,
    withIpv6: boolean,
) {
    const found: { name: string; address: string }[] = []
    const seen = new Set<string>()

    for (const [name, infos] of Object.entries(interfaces))
        for (const info of infos ?? []) {
            if (info.internal) continue
            // A number in some versions of Node
            const family = String(info.family)

            let address: string
            if (
                (family === 'IPv4' || family === '4') &&
                isPrivateIpv4(info.address)
            )
                address =
                    port === DefaultLinkPort
                        ? info.address
                        : `${info.address}:${port}`
            else if (
                withIpv6 &&
                (family === 'IPv6' || family === '6') &&
                isUniqueLocalIpv6(info.address)
            )
                address =
                    port === DefaultLinkPort
                        ? info.address
                        : `[${info.address}]:${port}`
            else continue

            if (seen.has(address)) continue
            seen.add(address)
            found.push({ name, address })
        }
    return found
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0')

/** Time of day of a line, on this computer's clock. */
export function formatTime(time: number) {
    const date = new Date(time)
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`
}

/** A line of the phone's console, colored by its level. */
export function formatLogLine(line: LogLine, paint: ChalkInstance) {
    const level =
        line.level === 'error'
            ? paint.red
            : line.level === 'warn'
              ? paint.yellow
              : line.level === 'debug'
                ? paint.gray
                : (text: string) => text
    const tag = line.tag ? `${paint.cyan(`[${line.tag}]`)} ` : ''
    return `${paint.gray(formatTime(line.time))} ${tag}${level(line.text)}`
}

/** What the code typed here gave on the phone. */
export function formatResult(
    result: Extract<PhoneMessage, { type: 'result' }>,
    paint: ChalkInstance,
) {
    const text = result.ok ? result.text : paint.red(result.text)
    return `${text} ${paint.gray(`(${result.ms} ms)`)}`
}

const RefusalTexts: Record<RefusalReason, string> = {
    'not-local':
        'Something outside of the own network connected, and was sent away.',
    crowded: 'Too many phones tried to link at once, so one was sent away.',
    busy: 'A phone tried to link while another one is linked.',
    unsupported:
        'A phone speaks another version of the link. Update Duskcord or its source.',
    'wrong-code': 'A phone tried a wrong code.',
    left: 'A phone tried a wrong code.',
    protocol:
        'Something that is no phone of Duskcord connected, and was sent away.',
    timeout: "A phone didn't finish the check in time.",
}

export const describeRefusal = (reason: RefusalReason) => RefusalTexts[reason]

const UnlinkTexts: Record<UnlinkReason, string> = {
    phone: 'The phone ended the link.',
    lost: 'The phone stopped answering, so the link ended.',
    protocol: 'The phone sent a frame that did not open, so the link ended.',
    computer: 'The link ended.',
}

export const describeUnlink = (reason: UnlinkReason) => UnlinkTexts[reason]

/** Reads the argument of `.devtools`: a port, `stop`, or nothing for the usual port. */
export function parseDevToolsArgument(
    argument: string,
): { type: 'start'; port?: number } | { type: 'stop' } | undefined {
    const text = argument.trim()
    if (!text) return { type: 'start' }
    if (text === 'stop') return { type: 'stop' }
    if (!/^\d+$/.test(text)) return
    const port = Number(text)
    return port >= 1 && port <= 65535 ? { type: 'start', port } : undefined
}

export function describeRelayEvent(event: RelayEvent, paint: ChalkInstance) {
    switch (event.type) {
        case 'waiting':
            return paint.gray(
                'React DevTools goes to the phone, which starts it...',
            )
        case 'started':
            return paint.green(
                "React DevTools shows the phone's app. Close its window, or type .devtools stop, to end it.",
            )
        case 'failed':
            return paint.red(event.text)
        case 'stopped': {
            const text = {
                computer: 'React DevTools ended.',
                window: 'React DevTools ended, as its window closed.',
                phone: 'The phone ended React DevTools.',
                link: 'React DevTools ended with the link.',
            }[event.by]
            return paint.yellow(event.text ? `${text} ${event.text}` : text)
        }
    }
}

/** A folder as it shows: from where the link runs, when it is in there. */
export function showFolder(dir: string, from = process.cwd()) {
    const path = relative(from, dir)
    return path && !path.startsWith('..') && !/^[a-z]:/i.test(path) ? path : dir
}

export function describeWatchEvent(event: WatchEvent, paint: ChalkInstance) {
    switch (event.type) {
        case 'building':
            return paint.gray(`Building ${showFolder(event.dir)}...`)
        case 'sent':
            return paint.gray(
                `${event.name} (${event.id}) went to the phone, ${Math.ceil(event.bytes / 1024)} KB.`,
            )
        case 'waiting':
            return paint.yellow(
                `${event.name} (${event.id}) is built. It goes to the phone once one links.`,
            )
        case 'build-failed':
            return paint.red(`${showFolder(event.dir)}: ${event.text}`)
        case 'started':
            return paint.green(`${event.id}: ${event.text}`)
        case 'failed':
            return paint.red(
                `${event.id} didn't start on the phone:\n${event.text}`,
            )
        case 'stopped':
            return event.by === 'phone'
                ? paint.yellow(
                      `${event.id}: ${event.text} The next change of its folder sends it again, .unwatch ${event.id} stops watching it.`,
                  )
                : paint.gray(`${event.id}: ${event.text}`)
        case 'unwatched':
            return paint.gray(
                `${showFolder(event.dir)} isn't watched anymore${event.id ? `, and ${event.id} stops on the phone` : ''}.`,
            )
    }
}

export function formatHelp(paint: ChalkInstance) {
    const width = Math.max(...Object.keys(Commands).map(name => name.length))
    const lines = Object.entries(Commands).map(
        ([name, text]) => `  ${paint.bold(`.${name.padEnd(width)}`)}  ${text}`,
    )
    return [
        'Type code and press Enter to run it on the phone. `duskcord` is the plugin API there.',
        '',
        ...lines,
    ].join('\n')
}
