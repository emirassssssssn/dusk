export interface Stats {
    total: number
    /** Messages by day, such as `2026-12-31`. */
    days: Record<string, number>
    /** Messages by hour of the day. */
    hours: number[]
}

export const EmptyStats: Stats = {
    total: 0,
    days: {},
    hours: Array(24).fill(0),
}

const MaxDays = 366

export function addMessage(stats: Stats, now: Date): Stats {
    const key = dayKey(now)
    const days = { ...stats.days, [key]: (stats.days[key] ?? 0) + 1 }

    return {
        total: stats.total + 1,
        days: Object.fromEntries(Object.entries(days).sort().slice(-MaxDays)),
        hours: stats.hours.map((count, hour) =>
            hour === now.getHours() ? count + 1 : count,
        ),
    }
}

/** The last days with their messages, starting with today. */
export function lastDays(
    stats: Stats,
    now: Date,
    count: number,
): { date: Date; messages: number }[] {
    return Array.from({ length: count }, (_, i) => {
        const date = dayBefore(now, i)
        return { date, messages: stats.days[dayKey(date)] ?? 0 }
    })
}

/** Days in a row with a message. Today can still be empty. */
export function countStreak(stats: Stats, now: Date): number {
    const first = stats.days[dayKey(now)] ? 0 : 1

    let streak = 0
    while (stats.days[dayKey(dayBefore(now, first + streak))]) streak++
    return streak
}

/** The hour with the most messages, or undefined without any. */
export function busiestHour({ hours }: Stats): number | undefined {
    const most = Math.max(...hours)
    return most ? hours.indexOf(most) : undefined
}

const dayBefore = (date: Date, days: number) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate() - days)

function dayKey(date: Date) {
    const pad = (value: number) => String(value).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
