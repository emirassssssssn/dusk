import { hostNow, hostWake } from '../host'

/**
 * Timers of the engine.
 *
 * The engine has none of its own. They live here, and the app only keeps one alarm for the next one that is due.
 */

interface Timer {
    due: number
    /** Milliseconds between runs, or a negative number for a timer that runs once. */
    every: number
    run: (...args: unknown[]) => void
    args: unknown[]
    /** The order of creation, which decides between timers that are due at the same time. */
    order: number
}

const timers = new Map<number, Timer>()
let nextId = 1
let nextOrder = 1
/** When the app's alarm rings, or infinity without one. */
let alarm = Number.POSITIVE_INFINITY
let running = false

function arm() {
    if (running) return

    let next = Number.POSITIVE_INFINITY
    for (const timer of timers.values()) if (timer.due < next) next = timer.due
    if (next === Number.POSITIVE_INFINITY || next >= alarm) return

    alarm = next
    hostWake(Math.max(0, next - hostNow()))
}

function add(
    run: unknown,
    ms: unknown,
    every: boolean,
    args: unknown[],
): number {
    if (typeof run !== 'function') return 0

    const delay = Math.max(0, Number(ms) || 0)
    const id = nextId++

    timers.set(id, {
        due: hostNow() + delay,
        every: every ? Math.max(1, delay) : -1,
        run: run as Timer['run'],
        args,
        order: nextOrder++,
    })
    arm()

    return id
}

function remove(id: unknown) {
    if (typeof id === 'number') timers.delete(id)
}

/** How many rounds of timers one pump runs, so timers that keep making new ones can't hold the engine. */
const MaxRounds = 50

/** Runs the timers that are due. Returns how many ran. */
export function runTimers(report: (error: unknown) => void): number {
    let count = 0
    running = true
    alarm = Number.POSITIVE_INFINITY

    try {
        for (let round = 0; round < MaxRounds; round++) {
            const now = hostNow()
            const due: Array<[number, Timer]> = []
            for (const entry of timers) if (entry[1].due <= now) due.push(entry)
            if (!due.length) break

            due.sort((a, b) => a[1].due - b[1].due || a[1].order - b[1].order)

            for (const [id, timer] of due) {
                // A timer that ran before this one may have cleared it
                if (timers.get(id) !== timer) continue

                if (timer.every < 0) timers.delete(id)
                else timer.due = now + timer.every

                count++
                try {
                    timer.run(...timer.args)
                } catch (error) {
                    report(error)
                }
            }
        }
    } finally {
        running = false
        arm()
    }

    return count
}

/** How many timers wait, for tests and diagnostics. */
export function pendingTimers(): number {
    return timers.size
}

export function installTimers(target: Record<string, unknown>) {
    target.setTimeout = (run: unknown, ms?: unknown, ...args: unknown[]) =>
        add(run, ms, false, args)
    target.setInterval = (run: unknown, ms?: unknown, ...args: unknown[]) =>
        add(run, ms, true, args)
    target.setImmediate = (run: unknown, ...args: unknown[]) =>
        add(run, 0, false, args)
    target.clearTimeout = remove
    target.clearInterval = remove
    target.clearImmediate = remove

    // There are no frames to wait for, so a frame is a short timer
    target.requestAnimationFrame = (run: (time: number) => void) =>
        add(() => run(hostNow()), 16, false, [])
    target.cancelAnimationFrame = remove
    target.requestIdleCallback = (run: (deadline: object) => void) =>
        add(
            () => run({ didTimeout: false, timeRemaining: () => 10 }),
            1,
            false,
            [],
        )
    target.cancelIdleCallback = remove

    target.queueMicrotask = (run: () => void) => {
        Promise.resolve().then(run)
    }
}
