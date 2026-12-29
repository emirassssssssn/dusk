import { describe, expect, test } from 'vitest'
import { formatDay, formatMoment } from '../format'

describe('formatDay', () => {
    test('writes a day the way the language does', () => {
        expect(formatDay('2026-12-25', 'en')).toBe('December 25, 2026')
        expect(formatDay('2026-12-25', 'tr')).toBe('25 Aralık 2026')
    })

    test('keeps the day whatever the time zone is', () => {
        expect(formatDay('2026-01-01', 'en')).toBe('January 1, 2026')
        expect(formatDay('2026-12-31', 'en')).toBe('December 31, 2026')
    })

    test('gives back a text that is no day', () => {
        expect(formatDay('', 'en')).toBe('')
        expect(formatDay('soon', 'en')).toBe('soon')
        expect(formatDay('25.12.2026', 'en')).toBe('25.12.2026')
    })

    test('gives back the day for a language that the phone does not know', () => {
        expect(formatDay('2026-12-25', 'not a language')).toBe('2026-12-25')
    })
})

describe('formatMoment', () => {
    test('writes a moment with its day and its time', () => {
        const text = formatMoment(Date.UTC(2026, 11, 25, 12, 30), 'en')

        expect(text).toContain('2026')
        expect(text).toMatch(/\d{1,2}:\d{2}/)
    })

    test('still writes for a language that the phone does not know', () => {
        expect(formatMoment(0, 'not a language')).not.toBe('')
    })
})
