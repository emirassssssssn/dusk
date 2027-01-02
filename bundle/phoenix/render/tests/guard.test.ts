import { createElement, useEffect, useLayoutEffect, useReducer } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../host', () => import('../../native/tests/host'))

import { clear, draw, settle, texts } from '../../native/tests/screen'
import { Guard } from '../guard'
import type { ReactNode } from 'react'

const failed = vi.fn()

beforeEach(() => {
    vi.useFakeTimers()
    failed.mockClear()
    clear()
})
afterEach(() => void vi.useRealTimers())

const text = (text: string) => createElement('text', { text })
const guard = (child: ReactNode, more: object = {}) =>
    createElement(Guard, { failed, ...more }, child)

describe('a guard', () => {
    it('leaves out what fails, and tries again with each draw around it', () => {
        let data: { name: string } | undefined
        const Part = () => text(data!.name)
        const page = () => [text('first'), guard(createElement(Part))]

        const again = draw(page())
        expect(texts()).toEqual(['first'])
        again(page())
        expect(texts()).toEqual(['first'])
        // The same error at every try is one line in the log
        expect(failed).toHaveBeenCalledTimes(1)

        data = { name: 'the part' }
        again(page())
        expect(texts()).toEqual(['first', 'the part'])
    })

    it('tries again only for another value, if it has one', () => {
        let isBroken = true
        function Part() {
            if (isBroken) throw new Error('for the test')
            return text('the part')
        }
        const again = draw(guard(createElement(Part), { again: 1 }))
        isBroken = false
        again(guard(createElement(Part), { again: 1 }))
        expect(texts()).toEqual([])
        again(guard(createElement(Part), { again: 2 }))
        expect(texts()).toEqual(['the part'])
    })

    it('makes up for the draws that it let pass while it rested', async () => {
        let isBroken = true
        let draws = 0
        function Part() {
            draws++
            if (isBroken) throw new Error('for the test')
            return text('the part')
        }
        const page = (again: number) => guard(createElement(Part), { again })
        const again = draw(page(0))
        for (let count = 1; count < 8; count++) again(page(count))
        expect(texts()).toEqual([])
        // The data is there, but this is one failure too late for a try
        isBroken = false
        const before = draws
        again(page(8))
        expect([texts(), draws]).toEqual([[], before])

        await settle(990)
        expect(texts()).toEqual([])
        await settle(10)
        expect(texts()).toEqual(['the part'])
        await settle(100_000)
        expect(draws).toBe(before + 1)

        // Three more failures at once are as the first ones
        isBroken = true
        for (let count = 9; count < 13; count++) again(page(count))
        isBroken = false
        again(page(13))
        expect(texts()).toEqual([])
        await settle(1000)
        expect(texts()).toEqual(['the part'])
    })

    it('tries nothing by itself if no draw passed by', async () => {
        let draws = 0
        function Part(): ReactNode {
            draws++
            throw new Error('for the test')
        }
        const again = draw(guard(createElement(Part), { again: 0 }))
        for (const count of [1, 2])
            again(guard(createElement(Part), { again: count }))
        const before = draws
        await settle(600_000)
        expect([draws, vi.getTimerCount()]).toEqual([before, 0])
    })

    it('tries nothing once it left', async () => {
        function Part(): ReactNode {
            throw new Error('for the test')
        }
        const again = draw(guard(createElement(Part), { again: 0 }))
        for (const count of [1, 2, 3, 4, 5])
            again(guard(createElement(Part), { again: count }))
        expect(vi.getTimerCount()).toBe(1)
        again(null)
        await settle()
        expect(vi.getTimerCount()).toBe(0)
    })

    describe.each([
        ['as it comes', (tell: () => void) => useLayoutEffect(tell, [tell])],
        [
            'as it goes',
            (tell: () => void) => useLayoutEffect(() => tell, [tell]),
        ],
    ])('around a part that changes its surroundings %s', (_when, useTell) => {
        it.each([
            ['useEffect', useEffect],
            ['useLayoutEffect', useLayoutEffect],
        ])(
            'ends after a few failures in %s, and tries again less and less often',
            async (_name, use) => {
                let isBroken = true
                let draws = 0

                function Part({ tell }: { tell(): void }) {
                    draws++
                    useTell(tell)
                    use(() => {
                        if (isBroken) throw new Error('for the test')
                    }, [])
                    return text('the part')
                }
                function Around() {
                    const [, change] = useReducer(
                        (count: number) => count + 1,
                        0,
                    )
                    return guard(createElement(Part, { tell: change }), {
                        instead: () => text('failed'),
                    })
                }

                draw(createElement(Around))
                await settle()
                expect(texts()).toEqual(['failed'])
                expect(draws).toBeLessThan(10)

                // What fails asks for another draw each time. React draws a part up to two times for each try.
                const triesIn = async (seconds: number) => {
                    const before = draws
                    for (let second = 0; second < seconds; second++)
                        await settle(1000)
                    return draws - before
                }
                expect(await triesIn(60)).toBeLessThanOrEqual(12)
                expect(await triesIn(600)).toBeLessThanOrEqual(22)
                expect(texts()).toEqual(['failed'])

                isBroken = false
                await triesIn(61)
                expect(texts()).toEqual(['the part'])
                expect(await triesIn(600)).toBe(0)
            },
        )
    })
})
