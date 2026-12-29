import { describe, expect, test } from 'vitest'
import {
    MaxDevToolsMessages,
    parseComputerMessage,
    readComputerMessage,
} from '../protocol'

describe('parseComputerMessage', () => {
    test('reads code to run', () => {
        expect(
            parseComputerMessage('{"type":"run","id":3,"code":"1 + 1"}'),
        ).toEqual({ type: 'run', id: 3, code: '1 + 1' })
        expect(
            parseComputerMessage('{"type":"run","id":0,"code":"","more":1}'),
        ).toEqual({ type: 'run', id: 0, code: '' })
    })

    test('leaves out what the app has no use for', () => {
        for (const text of [
            '',
            'run',
            'null',
            '42',
            '"run"',
            '[]',
            '{"type":"ping"}',
            '{"type":"welcome","name":"desk"}',
            '{"type":"run","code":"1"}',
            '{"type":"run","id":"3","code":"1"}',
            '{"type":"run","id":1.5,"code":"1"}',
            '{"type":"run","id":9007199254740993,"code":"1"}',
            '{"type":"run","id":3}',
            '{"type":"run","id":3,"code":{"text":"1"}}',
            '{"type":"Run","id":3,"code":"1"}',
        ])
            expect(parseComputerMessage(text)).toBeUndefined()
    })
})

describe('readComputerMessage', () => {
    test('reads the messages of React DevTools', () => {
        expect(
            readComputerMessage({ type: 'devtools-start', backend: 'code' }),
        ).toEqual({ type: 'devtools-start', backend: 'code' })
        expect(
            readComputerMessage({
                type: 'devtools-start',
                backend: 'code',
                filters: [{ type: 1 }],
            }),
        ).toEqual({
            type: 'devtools-start',
            backend: 'code',
            filters: [{ type: 1 }],
        })
        expect(
            readComputerMessage({
                type: 'devtools',
                messages: [
                    { event: 'a', payload: [1], more: true },
                    { event: 'b' },
                ],
            }),
        ).toEqual({
            type: 'devtools',
            messages: [
                { event: 'a', payload: [1] },
                { event: 'b', payload: undefined },
            ],
        })
        expect(readComputerMessage({ type: 'devtools-stop' })).toEqual({
            type: 'devtools-stop',
        })
    })

    test('reads the messages of plugins from the computer', () => {
        expect(
            readComputerMessage({
                type: 'plugin',
                manifest: { id: 'a.b' },
                script: '({})',
            }),
        ).toEqual({ type: 'plugin', manifest: { id: 'a.b' }, script: '({})' })
        expect(readComputerMessage({ type: 'plugin-stop', id: 'a.b' })).toEqual(
            {
                type: 'plugin-stop',
                id: 'a.b',
            },
        )
    })

    test.each([
        ['DevTools without code', { type: 'devtools-start' }],
        ['DevTools with empty code', { type: 'devtools-start', backend: '' }],
        [
            'filters that are no list',
            { type: 'devtools-start', backend: 'code', filters: {} },
        ],
        [
            'DevTools messages that are no list',
            { type: 'devtools', messages: {} },
        ],
        [
            'a DevTools message without event',
            { type: 'devtools', messages: [{}] },
        ],
        [
            'a DevTools message that is a list',
            { type: 'devtools', messages: [[]] },
        ],
        [
            'too many DevTools messages',
            {
                type: 'devtools',
                messages: Array.from(
                    { length: MaxDevToolsMessages + 1 },
                    () => ({
                        event: 'a',
                    }),
                ),
            },
        ],
        ['a plugin without script', { type: 'plugin', manifest: {} }],
        [
            'a plugin whose manifest is a list',
            { type: 'plugin', manifest: [], script: '' },
        ],
        [
            'a plugin without manifest',
            { type: 'plugin', manifest: null, script: '' },
        ],
        ['a stop without ID', { type: 'plugin-stop', id: 3 }],
        ['a list', [{ type: 'devtools-stop' }]],
    ])('leaves out %s', (_, message) => {
        expect(readComputerMessage(message)).toBeUndefined()
    })
})
