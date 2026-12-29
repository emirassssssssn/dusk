import { describe, expect, test } from 'vitest'
import * as computer from '../../../scripts/link/protocol'
import { DefaultLinkPort, normalizeCode, readAddress } from '../address'

describe('readAddress', () => {
    test('reads an address with and without a port', () => {
        expect(readAddress('192.168.1.20')).toEqual({
            host: '192.168.1.20',
            port: DefaultLinkPort,
        })
        expect(readAddress(' 192.168.1.20:5000 ')).toEqual({
            host: '192.168.1.20',
            port: 5000,
        })
        expect(readAddress('192.168.1.20:65535')).toEqual({
            host: '192.168.1.20',
            port: 65535,
        })
    })

    test('takes the private ranges of IPv4 and the phone itself', () => {
        for (const host of [
            '10.0.0.1',
            '10.255.255.255',
            '172.16.0.1',
            '172.31.255.255',
            '192.168.0.1',
            '169.254.10.20',
            '127.0.0.1',
        ])
            expect(readAddress(host)).toEqual({ host, port: DefaultLinkPort })
    })

    test('refuses addresses outside of the own network', () => {
        for (const host of [
            '8.8.8.8',
            '172.15.255.255',
            '172.32.0.1',
            '192.169.0.1',
            '169.255.0.1',
            '11.0.0.1',
            // Shared by the phones of a carrier, so not the own network
            '100.64.0.1',
        ])
            expect(readAddress(host)).toBe('not-local')
    })

    test('refuses what is no address in numbers, or a wrong port', () => {
        for (const text of [
            '',
            '   ',
            'example.com',
            'my-computer.local',
            'localhost',
            '192.168.1',
            '192.168.1.256',
            '192.168.1.20.5',
            '192.168.1.20:',
            '192.168.1.20:0',
            '192.168.1.20:65536',
            '192.168.1.20:12a',
            '192.168.1.20:-1',
            '192.168.1.20:4041.0',
            '192.168.1.20:0x50',
            '192.168.1.20:1e3',
            '192.168.1.20: 4041',
            'http://192.168.1.20',
        ])
            expect(readAddress(text)).toBe('invalid')
    })

    test('reads IPv6, with brackets for a port', () => {
        expect(readAddress('fd00::1')).toEqual({
            host: 'fd00::1',
            port: DefaultLinkPort,
        })
        expect(readAddress('[FD12:3456::1]:4042')).toEqual({
            host: 'fd12:3456::1',
            port: 4042,
        })
        expect(readAddress('fc00:0:0:0:0:0:0:1')).toEqual({
            host: 'fc00:0:0:0:0:0:0:1',
            port: DefaultLinkPort,
        })
        expect(readAddress('::1')).toEqual({
            host: '::1',
            port: DefaultLinkPort,
        })
        expect(readAddress('[::1]')).toEqual({
            host: '::1',
            port: DefaultLinkPort,
        })
        expect(readAddress('::ffff:192.168.1.2')).toEqual({
            host: '::ffff:192.168.1.2',
            port: DefaultLinkPort,
        })
    })

    test('refuses IPv6 outside of the own network', () => {
        for (const host of [
            '2001:db8::1',
            'fe80::1',
            'fe00::1',
            '::',
            '::2',
            '::ffff:8.8.8.8',
        ])
            expect(readAddress(host)).toBe('not-local')
    })

    test('refuses broken IPv6', () => {
        for (const text of [
            'fd00::1::2',
            'fd00:12345::1',
            '1:2:3:4:5:6:7',
            '1:2:3:4:5:6:7:8:9',
            'fd00:1:2:3:4:5:6::7',
            '[fd00::1',
            '[fd00::1]:',
            '[fd00::1]4041',
            'fd0g::1',
            '::ffff:192.168.1.256',
        ])
            expect(readAddress(text)).toBe('invalid')
    })
})

describe('normalizeCode', () => {
    test('takes a code as shown, or typed in small letters and without dashes', () => {
        expect(normalizeCode('K7QM-2XR9-HT4P')).toBe('K7QM2XR9HT4P')
        expect(normalizeCode('k7qm2xr9ht4p')).toBe('K7QM2XR9HT4P')
        expect(normalizeCode(' k7qm 2xr9 ht4p ')).toBe('K7QM2XR9HT4P')
    })

    test('reads letters that look like digits as the digits', () => {
        expect(normalizeCode('OOOO-IIII-LLLL')).toBe('000011111111')
        expect(normalizeCode('oooo-iiii-llll')).toBe('000011111111')
    })

    test('refuses a text that is no code', () => {
        for (const text of [
            '',
            'K7QM-2XR9-HT4',
            'K7QM-2XR9-HT4PX',
            'K7QM-2XR9-HT4U',
            'K7QM_2XR9_HT4P',
            'K7QM.2XR9.HT4P',
        ])
            expect(normalizeCode(text)).toBeUndefined()
    })

    test('reads codes like the computer does', () => {
        const texts = [
            'K7QM-2XR9-HT4P',
            'k7qm 2xr9 ht4p',
            'OOOO-IIII-LLLL',
            'K7QM-2XR9-HT4U',
            'K7QM2XR9HT4',
            'ZZZZ-YYYY-XXXX',
            '',
            computer.formatCode(computer.createCode()),
        ]
        for (const text of texts)
            expect(normalizeCode(text)).toBe(computer.normalizeCode(text))
        expect(DefaultLinkPort).toBe(computer.DefaultLinkPort)
    })
})
