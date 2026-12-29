import { describe, expect, test } from 'vitest'
import { createCardTable, readTap } from '../taps'

describe('readTap', () => {
    test('reads the event of the chat', () => {
        const event = {
            nativeEvent: {
                messageId: '1321000000000000001',
                index: 2,
                primary: true,
                secondary: false,
            },
        }

        expect(readTap(event)).toEqual({
            messageId: '1321000000000000001',
            index: 2,
        })
    })

    test('reads the data without an event around it', () => {
        expect(readTap({ messageId: '5', index: 0 })).toEqual({
            messageId: '5',
            index: 0,
        })
    })

    test('gives nothing for what is no tap on a card', () => {
        expect(readTap(undefined)).toBeUndefined()
        expect(readTap(null)).toBeUndefined()
        expect(readTap('tap')).toBeUndefined()
        expect(readTap({})).toBeUndefined()
        expect(readTap({ nativeEvent: null })).toBeUndefined()
        expect(readTap({ nativeEvent: { messageId: '5' } })).toBeUndefined()
        expect(readTap({ nativeEvent: { index: 1 } })).toBeUndefined()
        expect(
            readTap({ nativeEvent: { messageId: 5, index: 1 } }),
        ).toBeUndefined()
        expect(
            readTap({ nativeEvent: { messageId: '', index: 1 } }),
        ).toBeUndefined()
    })

    test('gives nothing for a place that is no place', () => {
        for (const index of [-1, 1.5, Number.NaN, '1', null])
            expect(
                readTap({ nativeEvent: { messageId: '5', index } }),
            ).toBeUndefined()
    })
})

describe('createCardTable', () => {
    test('finds our cards after the cards of Discord', () => {
        const table = createCardTable<string>()
        table.remember('m1', 2, ['notes', 'dice'])

        expect(table.find('m1', 2)).toBe('notes')
        expect(table.find('m1', 3)).toBe('dice')
    })

    test('leaves the cards of Discord alone', () => {
        const table = createCardTable<string>()
        table.remember('m1', 2, ['notes'])

        expect(table.find('m1', 0)).toBeUndefined()
        expect(table.find('m1', 1)).toBeUndefined()
        expect(table.find('m1', 3)).toBeUndefined()
    })

    test('knows nothing of other messages', () => {
        const table = createCardTable<string>()
        table.remember('m1', 0, ['notes'])

        expect(table.find('m2', 0)).toBeUndefined()
    })

    test('takes the newest cards of a message', () => {
        const table = createCardTable<string>()
        table.remember('m1', 0, ['notes'])
        table.remember('m1', 1, ['dice'])

        expect(table.find('m1', 0)).toBeUndefined()
        expect(table.find('m1', 1)).toBe('dice')
        expect(table.size).toBe(1)
    })

    test('forgets a message that lost its links', () => {
        const table = createCardTable<string>()
        table.remember('m1', 0, ['notes'])
        table.forget('m1')
        table.forget('m2')

        expect(table.find('m1', 0)).toBeUndefined()
        expect(table.size).toBe(0)
    })

    test('drops the messages that were drawn the longest ago', () => {
        const table = createCardTable<string>(3)
        for (const id of ['m1', 'm2', 'm3', 'm4']) table.remember(id, 0, [id])

        expect(table.size).toBe(3)
        expect(table.find('m1', 0)).toBeUndefined()
        expect(table.find('m2', 0)).toBe('m2')
        expect(table.find('m4', 0)).toBe('m4')
    })

    test('keeps a message that was drawn again', () => {
        const table = createCardTable<string>(3)
        for (const id of ['m1', 'm2', 'm3']) table.remember(id, 0, [id])

        table.remember('m1', 0, ['m1'])
        table.remember('m4', 0, ['m4'])

        expect(table.find('m1', 0)).toBe('m1')
        expect(table.find('m2', 0)).toBeUndefined()
    })

    test('never grows past its limit', () => {
        const table = createCardTable<number>(50)
        for (let i = 0; i < 500; i++) table.remember(`m${i}`, 0, [i])

        expect(table.size).toBe(50)
        expect(table.find('m499', 0)).toBe(499)
        expect(table.find('m449', 0)).toBeUndefined()
    })
})
