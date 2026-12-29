/** Discord's styles of <t:…> timestamps, in English and without Intl, which is slow on phones. */

const Months = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
]
const Days = [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
]

const pad = (value: number) => (value < 10 ? `0${value}` : String(value))

const Units: [seconds: number, name: string][] = [
    [365 * 24 * 3600, 'year'],
    [30 * 24 * 3600, 'month'],
    [24 * 3600, 'day'],
    [3600, 'hour'],
    [60, 'minute'],
    [1, 'second'],
]

export function formatRelative(seconds: number, now: number): string {
    const difference = Math.round(seconds - now / 1000)
    const size = Math.abs(difference)
    if (!size) return 'now'
    for (const [length, name] of Units) {
        if (size < length) continue
        const count = Math.floor(size / length)
        const text = `${count} ${name}${count === 1 ? '' : 's'}`
        return difference < 0 ? `${text} ago` : `in ${text}`
    }
    return 'now'
}

export function formatTime(seconds: number, style: string, now = Date.now()) {
    const date = new Date(seconds * 1000)
    if (Number.isNaN(date.getTime())) return 'Invalid date'

    const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`
    const day = `${date.getDate()} ${Months[date.getMonth()]} ${date.getFullYear()}`

    switch (style) {
        case 't':
            return clock
        case 'T':
            return `${clock}:${pad(date.getSeconds())}`
        case 'd':
            return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`
        case 'D':
            return day
        case 'F':
            return `${Days[date.getDay()]}, ${day} ${clock}`
        case 'R':
            return formatRelative(seconds, now)
        default:
            return `${day} ${clock}`
    }
}
