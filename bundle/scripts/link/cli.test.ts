import { join, resolve } from 'node:path'
import { Chalk } from 'chalk'
import { describe, expect, test } from 'vitest'
import {
    Commands,
    describeRefusal,
    describeRelayEvent,
    describeUnlink,
    describeWatchEvent,
    formatHelp,
    formatLogLine,
    formatResult,
    formatTime,
    listAddresses,
    parseDevToolsArgument,
    parseInput,
    showFolder,
} from './cli'
import type { NetworkInterfaceInfo } from 'node:os'

const plain = new Chalk({ level: 0 })

const info = (
    address: string,
    family: string | number,
    internal = false,
): NetworkInterfaceInfo =>
    ({
        address,
        family,
        internal,
        netmask: '',
        mac: '00:00:00:00:00:00',
        cidr: null,
    }) as unknown as NetworkInterfaceInfo

describe('parseInput', () => {
    test('reads commands after a dot', () => {
        expect(parseInput('.help')).toEqual({
            type: 'command',
            name: 'help',
            argument: '',
        })
        expect(parseInput('  .run  ./my plugin.js  ')).toEqual({
            type: 'command',
            name: 'run',
            argument: './my plugin.js',
        })
    })

    test('reads anything else as code, as typed', () => {
        expect(parseInput('.5 + 1')).toEqual({ type: 'code', code: '.5 + 1' })
        expect(parseInput('.nothing')).toEqual({
            type: 'code',
            code: '.nothing',
        })
        expect(parseInput('.constructor')).toEqual({
            type: 'code',
            code: '.constructor',
        })
        expect(parseInput('  duskcord.version ')).toEqual({
            type: 'code',
            code: '  duskcord.version ',
        })
    })

    test('skips empty lines', () => {
        expect(parseInput('')).toEqual({ type: 'empty' })
        expect(parseInput('   ')).toEqual({ type: 'empty' })
    })
})

describe('listAddresses', () => {
    test('lists the addresses that the phone takes, with the name of the network', () => {
        const found = listAddresses(
            {
                'Wi-Fi': [
                    info('192.168.1.20', 'IPv4'),
                    info('fe80::1', 'IPv6'),
                    info('fd12:3456::20', 'IPv6'),
                ],
                Ethernet: [info('10.0.0.5', 4), info('2001:db8::5', 6)],
                Loopback: [
                    info('127.0.0.1', 'IPv4', true),
                    info('10.9.9.9', 'IPv4', true),
                ],
                Internet: [
                    info('203.0.113.9', 'IPv4'),
                    info('100.64.0.2', 'IPv4'),
                ],
                Docker: [
                    info('172.17.0.1', 'IPv4'),
                    info('172.32.0.1', 'IPv4'),
                ],
            },
            4041,
            true,
        )
        expect(found).toEqual([
            { name: 'Wi-Fi', address: '192.168.1.20' },
            { name: 'Wi-Fi', address: 'fd12:3456::20' },
            { name: 'Ethernet', address: '10.0.0.5' },
            { name: 'Docker', address: '172.17.0.1' },
        ])
    })

    test('leaves out IPv6 when the computer listens only on IPv4', () => {
        const interfaces = {
            'Wi-Fi': [info('192.168.1.20', 'IPv4'), info('fd00::20', 'IPv6')],
        }
        expect(listAddresses(interfaces, 4041, false)).toEqual([
            { name: 'Wi-Fi', address: '192.168.1.20' },
        ])
    })

    test('takes only a first group of four digits as unique local', () => {
        const interfaces = {
            a: [
                info('fc::1', 'IPv6'),
                info('fd0::1', 'IPv6'),
                info('fcff::1', 'IPv6'),
                info('FD00::2', 'IPv6'),
            ],
        }
        expect(listAddresses(interfaces, 4041, true)).toEqual([
            { name: 'a', address: 'fcff::1' },
            { name: 'a', address: 'FD00::2' },
        ])
    })

    test('adds a port that is not the usual one', () => {
        expect(
            listAddresses(
                {
                    'Wi-Fi': [
                        info('192.168.1.20', 'IPv4'),
                        info('fd00::20', 'IPv6'),
                    ],
                },
                5000,
                true,
            ),
        ).toEqual([
            { name: 'Wi-Fi', address: '192.168.1.20:5000' },
            { name: 'Wi-Fi', address: '[fd00::20]:5000' },
        ])
    })

    test('lists an address once, and nothing without a network', () => {
        expect(
            listAddresses(
                {
                    a: [info('192.168.1.20', 'IPv4')],
                    b: [info('192.168.1.20', 'IPv4')],
                    c: undefined,
                },
                4041,
                true,
            ),
        ).toEqual([{ name: 'a', address: '192.168.1.20' }])
        expect(listAddresses({}, 4041, true)).toEqual([])
    })
})

describe('texts', () => {
    test('shows the time of a line on this clock', () => {
        const time = new Date(2026, 11, 26, 9, 5, 7, 42).getTime()
        expect(formatTime(time)).toBe('09:05:07.042')
    })

    test('shows a line with its plugin', () => {
        const time = new Date(2026, 11, 26, 9, 5, 7, 42).getTime()
        expect(
            formatLogLine(
                { time, level: 'warn', tag: 'my-plugin', text: 'careful' },
                plain,
            ),
        ).toBe('09:05:07.042 [my-plugin] careful')
        expect(
            formatLogLine({ time, level: 'info', text: 'hello' }, plain),
        ).toBe('09:05:07.042 hello')
    })

    test('colors a line by its level', () => {
        const color = new Chalk({ level: 1 })
        const line = { time: 0, text: 'text' }
        expect(formatLogLine({ ...line, level: 'error' }, color)).toContain(
            color.red('text'),
        )
        expect(formatLogLine({ ...line, level: 'warn' }, color)).toContain(
            color.yellow('text'),
        )
        expect(formatLogLine({ ...line, level: 'debug' }, color)).toContain(
            color.gray('text'),
        )
        expect(formatLogLine({ ...line, level: 'info' }, color)).toMatch(
            / text$/,
        )
    })

    test('shows a result with the time it took, and an error in red', () => {
        expect(
            formatResult(
                { type: 'result', id: 1, ok: true, text: '2', ms: 4 },
                plain,
            ),
        ).toBe('2 (4 ms)')
        const color = new Chalk({ level: 1 })
        expect(
            formatResult(
                { type: 'result', id: 2, ok: false, text: 'Error: no', ms: 1 },
                color,
            ),
        ).toContain(color.red('Error: no'))
    })

    test('says why a phone was refused or a link ended', () => {
        expect(describeRefusal('wrong-code')).toBe(describeRefusal('left'))
        for (const reason of [
            'not-local',
            'crowded',
            'busy',
            'unsupported',
            'protocol',
            'timeout',
        ] as const)
            expect(describeRefusal(reason)).toMatch(/\.$/)
        for (const reason of ['phone', 'lost', 'protocol', 'computer'] as const)
            expect(describeUnlink(reason)).toMatch(/\.$/)
    })

    test('lists every command in the help', () => {
        const help = formatHelp(plain)
        for (const name of Object.keys(Commands))
            expect(help).toContain(`.${name}`)
    })
})

describe('the commands of React DevTools and plugins', () => {
    test('are commands of the prompt', () => {
        expect(parseInput('.devtools 8098')).toEqual({
            type: 'command',
            name: 'devtools',
            argument: '8098',
        })
        expect(parseInput('.watch plugins/my plugin')).toEqual({
            type: 'command',
            name: 'watch',
            argument: 'plugins/my plugin',
        })
        expect(parseInput('.unwatch')).toEqual({
            type: 'command',
            name: 'unwatch',
            argument: '',
        })
        expect(formatHelp(plain)).toContain('.devtools')
        expect(Object.keys(Commands)).toEqual(
            expect.arrayContaining(['devtools', 'watch', 'unwatch']),
        )
    })

    test('.devtools takes nothing, a port or stop', () => {
        expect(parseDevToolsArgument('')).toEqual({ type: 'start' })
        expect(parseDevToolsArgument(' 8098 ')).toEqual({
            type: 'start',
            port: 8098,
        })
        expect(parseDevToolsArgument('stop')).toEqual({ type: 'stop' })
        for (const wrong of ['0', '65536', 'eight', '80.5', '-1', 'stop now'])
            expect(parseDevToolsArgument(wrong)).toBeUndefined()
    })
})

describe('describeRelayEvent', () => {
    test('says what React DevTools does', () => {
        expect(describeRelayEvent({ type: 'waiting' }, plain)).toContain(
            'goes to the phone',
        )
        expect(describeRelayEvent({ type: 'started' }, plain)).toContain(
            '.devtools stop',
        )
        expect(
            describeRelayEvent(
                { type: 'failed', text: 'Nothing answers.' },
                plain,
            ),
        ).toBe('Nothing answers.')
    })

    test('says who stopped it, and why', () => {
        expect(
            describeRelayEvent({ type: 'stopped', by: 'window' }, plain),
        ).toBe('React DevTools ended, as its window closed.')
        expect(
            describeRelayEvent(
                {
                    type: 'stopped',
                    by: 'phone',
                    text: 'A message was not checked.',
                },
                plain,
            ),
        ).toBe('The phone ended React DevTools. A message was not checked.')
        expect(
            describeRelayEvent({ type: 'stopped', by: 'link' }, plain),
        ).toContain('with the link')
        expect(
            describeRelayEvent({ type: 'stopped', by: 'computer' }, plain),
        ).toBe('React DevTools ended.')
    })
})

describe('describeWatchEvent', () => {
    const dir = resolve('plugins/my-plugin')

    test('says what happens to a watched plugin', () => {
        expect(describeWatchEvent({ type: 'building', dir }, plain)).toBe(
            `Building ${join('plugins', 'my-plugin')}...`,
        )
        expect(
            describeWatchEvent(
                { type: 'sent', id: 'dev.a', name: 'A', bytes: 2048 },
                plain,
            ),
        ).toBe('A (dev.a) went to the phone, 2 KB.')
        expect(
            describeWatchEvent(
                { type: 'waiting', id: 'dev.a', name: 'A' },
                plain,
            ),
        ).toContain('once one links')
        expect(
            describeWatchEvent(
                { type: 'build-failed', dir, text: '"name" is missing' },
                plain,
            ),
        ).toBe(`${join('plugins', 'my-plugin')}: "name" is missing`)
        expect(
            describeWatchEvent(
                { type: 'started', id: 'dev.a', text: 'Started.' },
                plain,
            ),
        ).toBe('dev.a: Started.')
        expect(
            describeWatchEvent(
                { type: 'failed', id: 'dev.a', text: 'TypeError: x' },
                plain,
            ),
        ).toBe("dev.a didn't start on the phone:\nTypeError: x")
    })

    test('says how a plugin turned off on the phone comes back', () => {
        expect(
            describeWatchEvent(
                {
                    type: 'stopped',
                    id: 'dev.a',
                    by: 'phone',
                    text: 'It was turned off on the phone.',
                },
                plain,
            ),
        ).toContain('.unwatch dev.a')
        expect(
            describeWatchEvent(
                {
                    type: 'stopped',
                    id: 'dev.a',
                    by: 'computer',
                    text: 'Stopped.',
                },
                plain,
            ),
        ).toBe('dev.a: Stopped.')
        expect(
            describeWatchEvent({ type: 'unwatched', dir, id: 'dev.a' }, plain),
        ).toBe(
            `${join('plugins', 'my-plugin')} isn't watched anymore, and dev.a stops on the phone.`,
        )
        expect(describeWatchEvent({ type: 'unwatched', dir }, plain)).toBe(
            `${join('plugins', 'my-plugin')} isn't watched anymore.`,
        )
    })
})

describe('showFolder', () => {
    test('shows a folder from where the link runs, or whole when it is elsewhere', () => {
        const from = resolve('work')
        expect(showFolder(join(from, 'plugins', 'a'), from)).toBe(
            join('plugins', 'a'),
        )
        expect(showFolder(resolve('elsewhere'), from)).toBe(
            resolve('elsewhere'),
        )
        expect(showFolder(from, from)).toBe(from)
    })
})
