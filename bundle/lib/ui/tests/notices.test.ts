import { describe, expect, test, vi } from 'vitest'
import {
    createNoticeStore,
    DefaultNoticeDuration,
    dropLeft,
    mergeShown,
} from '../src/notices/store'
import type { Notice, NoticeTimers } from '../src/notices/store'

/** Timers by hand: `run(ms)` lets that much time pass. */
function fakeTimers() {
    let now = 0
    let count = 0
    const pending = new Map<number, { at: number; run(): void }>()

    const timers: NoticeTimers = {
        set(run, ms) {
            pending.set(++count, { at: now + ms, run })
            return count
        },
        clear: timer => void pending.delete(timer as number),
    }

    return {
        timers,
        pending,
        run(ms: number) {
            now += ms
            for (const [id, timer] of [...pending])
                if (timer.at <= now) {
                    pending.delete(id)
                    timer.run()
                }
        },
    }
}

const titles = (notices: readonly Notice[]) => notices.map(({ title }) => title)

describe('notice store', () => {
    test('shows notices in the order they came, up to the limit', () => {
        const store = createNoticeStore(fakeTimers().timers, 2)

        store.show({ title: 'a' })
        store.show({ title: 'b' })
        store.show({ title: 'c' })

        expect(titles(store.getVisible())).toEqual(['a', 'b'])
        expect(titles(store.getAll())).toEqual(['a', 'b', 'c'])
    })

    test('gives a notice without an ID its own one', () => {
        const store = createNoticeStore(fakeTimers().timers)

        const first = store.show({ title: 'a' })
        const second = store.show({ title: 'b' })

        expect(first.id).not.toBe(second.id)
        expect(first.kind).toBe('info')
        expect(first.duration).toBe(DefaultNoticeDuration)
    })

    test('keeps the same list while nothing changes', () => {
        const store = createNoticeStore(fakeTimers().timers, 1)
        store.show({ title: 'a' })

        const visible = store.getVisible()
        store.show({ title: 'waits' })

        expect(store.getVisible()).toBe(visible)
    })

    test('tells listeners only about changes on screen', () => {
        const store = createNoticeStore(fakeTimers().timers, 1)
        const listener = vi.fn()
        const unsubscribe = store.subscribe(listener)

        store.show({ title: 'a' })
        store.show({ title: 'waits' })
        expect(listener).toHaveBeenCalledTimes(1)

        unsubscribe()
        store.dismissAll()
        expect(listener).toHaveBeenCalledTimes(1)
    })

    test('a listener that throws does not stop the others', () => {
        const store = createNoticeStore(fakeTimers().timers)
        const listener = vi.fn()
        store.subscribe(() => {
            throw new Error('broken')
        })
        store.subscribe(listener)

        expect(() => store.show({ title: 'a' })).not.toThrow()
        expect(listener).toHaveBeenCalledTimes(1)
    })

    test('runs no timer while nothing draws the notices', () => {
        const clock = fakeTimers()
        const store = createNoticeStore(clock.timers)

        store.show({ title: 'a', duration: 1000 })
        expect(clock.pending.size).toBe(0)

        store.setHeld(false)
        expect(clock.pending.size).toBe(1)

        clock.run(1000)
        expect(store.getAll()).toEqual([])
    })

    test('holds the timers again when the screen goes away', () => {
        const clock = fakeTimers()
        const store = createNoticeStore(clock.timers)
        store.setHeld(false)
        store.show({ title: 'a', duration: 1000 })

        store.setHeld(true)
        clock.run(5000)
        expect(titles(store.getVisible())).toEqual(['a'])

        store.setHeld(false)
        clock.run(999)
        expect(titles(store.getVisible())).toEqual(['a'])
        clock.run(1)
        expect(store.getVisible()).toEqual([])
    })

    test('a notice leaves after its time, with the reason', () => {
        const clock = fakeTimers()
        const store = createNoticeStore(clock.timers)
        store.setHeld(false)
        const onDismiss = vi.fn()

        store.show({ title: 'a', duration: 2000, onDismiss })
        clock.run(1999)
        expect(onDismiss).not.toHaveBeenCalled()

        clock.run(1)
        expect(onDismiss).toHaveBeenCalledExactlyOnceWith('timeout')
        expect(store.getVisible()).toEqual([])
    })

    test('a duration of 0 keeps the notice', () => {
        const clock = fakeTimers()
        const store = createNoticeStore(clock.timers)
        store.setHeld(false)

        store.show({ title: 'stays', duration: 0 })
        store.show({ title: 'wrong', duration: Number.NaN })
        store.show({ title: 'negative', duration: -5 })

        expect(clock.pending.size).toBe(0)
        clock.run(1e9)
        expect(store.getVisible()).toHaveLength(3)
    })

    test('the time of a waiting notice starts when it gets a place', () => {
        const clock = fakeTimers()
        const store = createNoticeStore(clock.timers, 1)
        store.setHeld(false)

        store.show({ title: 'a', duration: 1000 })
        store.show({ title: 'b', duration: 1000 })
        expect(clock.pending.size).toBe(1)

        clock.run(1000)
        expect(titles(store.getVisible())).toEqual(['b'])

        clock.run(999)
        expect(titles(store.getVisible())).toEqual(['b'])
        clock.run(1)
        expect(store.getVisible()).toEqual([])
    })

    test('a notice with the same ID takes the place of the old one', () => {
        const clock = fakeTimers()
        const store = createNoticeStore(clock.timers)
        store.setHeld(false)
        const onDismiss = vi.fn()

        store.show({ id: 'x', title: 'old', duration: 1000, onDismiss })
        store.show({ title: 'other' })
        clock.run(900)
        store.show({ id: 'x', title: 'new', duration: 1000 })

        expect(onDismiss).toHaveBeenCalledExactlyOnceWith('replaced')
        expect(titles(store.getVisible())).toEqual(['new', 'other'])

        // The time of the new notice started over
        clock.run(900)
        expect(titles(store.getVisible())).toContain('new')
        clock.run(100)
        expect(titles(store.getVisible())).not.toContain('new')
    })

    test('dismiss tells the reason once and says whether the notice was there', () => {
        const store = createNoticeStore(fakeTimers().timers)
        const onDismiss = vi.fn()
        const { id } = store.show({ title: 'a', onDismiss })

        expect(store.dismiss(id, 'user')).toBe(true)
        expect(store.dismiss(id, 'user')).toBe(false)
        expect(onDismiss).toHaveBeenCalledExactlyOnceWith('user')
    })

    test('dismiss stops the timer of the notice', () => {
        const clock = fakeTimers()
        const store = createNoticeStore(clock.timers)
        store.setHeld(false)

        const { id } = store.show({ title: 'a', duration: 1000 })
        store.dismiss(id)

        expect(clock.pending.size).toBe(0)
    })

    test('a callback that throws does not break the store', () => {
        const store = createNoticeStore(fakeTimers().timers)
        const { id } = store.show({
            title: 'a',
            onDismiss() {
                throw new Error('broken')
            },
        })

        expect(() => store.dismiss(id)).not.toThrow()
        expect(store.getAll()).toEqual([])
    })

    test('dismissAll returns what was there, and tells each one', () => {
        const clock = fakeTimers()
        const store = createNoticeStore(clock.timers, 1)
        store.setHeld(false)
        const onDismiss = vi.fn()

        store.show({ title: 'a', onDismiss })
        store.show({ title: 'b', onDismiss })

        expect(titles(store.dismissAll())).toEqual(['a', 'b'])
        expect(onDismiss).toHaveBeenCalledTimes(2)
        expect(onDismiss).toHaveBeenCalledWith('code')
        expect(clock.pending.size).toBe(0)
        expect(store.getVisible()).toEqual([])
    })

    test('update changes the text and keeps the time', () => {
        const clock = fakeTimers()
        const store = createNoticeStore(clock.timers)
        store.setHeld(false)
        const { id } = store.show({ title: 'a', duration: 1000 })

        clock.run(600)
        expect(store.update(id, { title: 'b', body: 'more' })).toBe(true)
        expect(store.getVisible()[0]).toMatchObject({
            id,
            title: 'b',
            body: 'more',
            duration: 1000,
        })

        clock.run(400)
        expect(store.getVisible()).toEqual([])
    })

    test('update with a duration starts the time again', () => {
        const clock = fakeTimers()
        const store = createNoticeStore(clock.timers)
        store.setHeld(false)
        const { id } = store.show({ title: 'a', duration: 1000 })

        clock.run(900)
        store.update(id, { duration: 1000 })
        clock.run(900)
        expect(store.getVisible()).toHaveLength(1)

        store.update(id, { duration: 0 })
        clock.run(1e9)
        expect(store.getVisible()).toHaveLength(1)
    })

    test('update of a notice that left does nothing', () => {
        const store = createNoticeStore(fakeTimers().timers)
        expect(store.update('gone', { title: 'b' })).toBe(false)
    })
})

describe('list on screen', () => {
    const notice = (id: string, title = id): Notice => ({
        id,
        title,
        kind: 'info',
        duration: 0,
    })
    const ids = (shown: ReturnType<typeof mergeShown>) =>
        shown.map(({ notice, isLeaving }) => notice.id + (isLeaving ? '-' : ''))

    test('adds new notices at the end', () => {
        const shown = mergeShown([], [notice('a'), notice('b')])
        expect(ids(shown)).toEqual(['a', 'b'])
    })

    test('keeps a notice that left in its place, marked as leaving', () => {
        const before = mergeShown([], [notice('a'), notice('b'), notice('c')])
        const after = mergeShown(before, [
            notice('a'),
            notice('c'),
            notice('d'),
        ])

        expect(ids(after)).toEqual(['a', 'b-', 'c', 'd'])
    })

    test('takes the newest text of a notice that stayed', () => {
        const before = mergeShown([], [notice('a', 'old')])
        const after = mergeShown(before, [notice('a', 'new')])

        expect(after[0]!.notice.title).toBe('new')
    })

    test('a new notice with the ID of a leaving one takes its place', () => {
        const before = mergeShown([], [notice('a'), notice('b')])
        const leaving = mergeShown(before, [notice('b')])
        expect(ids(leaving)).toEqual(['a-', 'b'])

        const back = mergeShown(leaving, [notice('b'), notice('a', 'again')])
        expect(ids(back)).toEqual(['b', 'a'])
        expect(back[1]!.notice.title).toBe('again')
    })

    test('drops a notice only after it left', () => {
        const before = mergeShown([], [notice('a'), notice('b')])
        const after = mergeShown(before, [notice('b')])

        expect(ids(dropLeft(after, 'a'))).toEqual(['b'])
        expect(ids(dropLeft(after, 'b'))).toEqual(['a-', 'b'])
    })

    test('never has the same ID twice', () => {
        let shown = mergeShown([], [notice('a'), notice('b'), notice('c')])
        shown = mergeShown(shown, [notice('c')])
        shown = mergeShown(shown, [notice('c'), notice('a'), notice('b')])

        const all = shown.map(({ notice }) => notice.id)
        expect(new Set(all).size).toBe(all.length)
    })
})
