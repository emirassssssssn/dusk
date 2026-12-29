import { describe, expect, test } from 'vitest'
import { compareNewest, hasTag, screenshotsOf, tagsOf } from '../browse'

const entry = (updated?: string, tags?: string[]) => ({
    listing: { updated, tags },
})

describe('the newest first', () => {
    test('orders by the day, with plugins without one last', () => {
        const entries = [
            entry(undefined),
            entry('2026-12-20'),
            entry('2026-12-26T10:00:00Z'),
            entry('2026-12-26'),
            entry('2025-01-01'),
        ]

        expect(
            entries
                .toSorted(compareNewest)
                .map(({ listing }) => listing.updated),
        ).toEqual([
            '2026-12-26T10:00:00Z',
            '2026-12-26',
            '2026-12-20',
            '2025-01-01',
            undefined,
        ])
    })

    test('leaves plugins of the same day for the next order', () => {
        expect(compareNewest(entry('2026-12-26'), entry('2026-12-26'))).toBe(0)
        expect(compareNewest(entry(), entry())).toBe(0)
    })
})

describe('tags', () => {
    test('are the most common first, then by their letters', () => {
        const entries = [
            entry(undefined, ['voice', 'chat']),
            entry(undefined, ['voice', 'fun']),
            // A tag twice in one plugin counts once
            entry(undefined, ['voice', 'chat', 'chat', 'art']),
            entry(undefined),
        ]

        expect(tagsOf(entries)).toEqual(['voice', 'chat', 'art', 'fun'])
    })

    test('pick the plugins that have them', () => {
        expect(hasTag(entry(undefined, ['chat']), 'chat')).toBe(true)
        expect(hasTag(entry(undefined, ['chat']), 'fun')).toBe(false)
        expect(hasTag(entry(undefined), 'fun')).toBe(false)
        expect(hasTag(entry(undefined), null)).toBe(true)
    })
})

test('screenshots are only https pictures', () => {
    expect(
        screenshotsOf({
            screenshots: [
                'https://a.com/b/one.png',
                'http://a.com/b/two.png',
                'file:///sdcard/three.png',
            ],
        }),
    ).toEqual(['https://a.com/b/one.png'])
    expect(screenshotsOf({})).toEqual([])
})
