import { addTo, findMonth, findUnit, findWeekday, fold } from './words'

/** Discord's formats, such as `R` for "in 2 hours". */
export type Style = 't' | 'T' | 'd' | 'D' | 'f' | 'F' | 'R'

interface Time {
    date: Date
    style: Style
}

interface Clock {
    hours: number
    minutes: number
    seconds: number
}

type Day = [year: number, month: number, date: number]
type Take = (regex: RegExp) => RegExpExecArray | null

const BraceRegex = /\{([^{}\n]{1,60})\}/g
const CodeRegex = /(```[\s\S]*?```|`[^`\n]+`)/

const SpanRegex = /^(?:\d+(?:\.\d+)?\s*[a-z]+\s*)+$/
const SpanPartRegex = /(\d+(?:\.\d+)?)\s*([a-z]+)/g

const FillerWords = ['at', 'on', 'saat']

const StyleNames: Record<string, Style> = {
    time: 't',
    date: 'D',
    full: 'F',
    relative: 'R',
}

/** Replaces times in braces, such as `{tomorrow 18:30}`, outside of code. */
export function replaceTimes(
    text: string,
    now: Date,
    addRelative = false,
): string {
    return text
        .split(CodeRegex)
        .map((part, index) =>
            index % 2
                ? part
                : part.replace(
                      BraceRegex,
                      (match, inner: string) =>
                          toTimestamp(inner, now, addRelative) ?? match,
                  ),
        )
        .join('')
}

function toTimestamp(text: string, now: Date, addRelative: boolean) {
    const [expression, name, ...rest] = text.split('|').map(part => part.trim())
    const time = rest.length ? undefined : parseTime(expression, now)
    const style = name === undefined ? time?.style : findStyle(name)
    if (!time || !style) return

    const seconds = Math.floor(time.date.getTime() / 1000)
    const stamp = `<t:${seconds}:${style}>`
    return addRelative && style !== 'R' ? `${stamp} (<t:${seconds}:R>)` : stamp
}

function findStyle(name: string): Style | undefined {
    return /^[tTdDfFR]$/.test(name)
        ? (name as Style)
        : StyleNames[name.toLowerCase()]
}

/** Reads a time in English or Turkish, in the time zone of the phone. */
export function parseTime(input: string, now: Date): Time | undefined {
    const text = fold(input)
    return parseSpan(text, now) ?? parseMoment(text, now)
}

/** Reads a time from now, such as `in 2h 30m` or `2 saat`. */
function parseSpan(text: string, now: Date): Time | undefined {
    const isPast = /^-|\s(?:ago|once)$/.test(text)
    const body = text
        .replace(/^(?:in\s|[-+])/, '')
        .replace(/\s(?:ago|once|later|sonra)$/, '')
        .trim()
    if (!SpanRegex.test(body)) return

    const date = new Date(now)
    for (const [, amount, name] of body.matchAll(SpanPartRegex)) {
        const unit = findUnit(name)
        const signed = Number(amount) * (isPast ? -1 : 1)
        if (!unit || !addTo(date, unit, signed)) return
    }

    return Number.isNaN(date.getTime()) ? undefined : { date, style: 'R' }
}

/** Reads a day, a time, or both. */
function parseMoment(text: string, now: Date): Time | undefined {
    if (text === 'now' || text === 'simdi') return { date: now, style: 't' }

    // Every word gets its own spaces, so patterns only match whole words
    let rest = ` ${text
        .replace(/^(\d{4}-\d{1,2}-\d{1,2})t(?=\d)/, '$1 ')
        .split(/[\s,]+/)
        .filter(word => !FillerWords.includes(word))
        .join('  ')} `

    const take: Take = regex => {
        const match = regex.exec(rest)
        if (match) rest = rest.replace(match[0], '')
        return match
    }

    const clock = takeClock(take)
    const day = clock === null ? null : takeDay(take, now, clock)
    if (clock === null || day === null || rest.trim() || !(clock || day)) return

    const [year, month, date] = day ?? dayOf(now)
    const { hours, minutes, seconds } = clock ?? {
        hours: 0,
        minutes: 0,
        seconds: 0,
    }

    return {
        date: new Date(year, month, date, hours, minutes, seconds),
        style: day ? (clock ? 'f' : 'D') : 't',
    }
}

/** Reads `18:30` or `6 pm`. Null for a time that doesn't exist, such as `25:00`. */
function takeClock(take: Take): Clock | null | undefined {
    const match =
        take(/ (\d{1,2}):(\d{2})(?::(\d{2}))?(?: *(am|pm))? /) ??
        take(/ (\d{1,2})()() *(am|pm) /)
    if (!match) return

    const minutes = Number(match[2] || 0)
    const seconds = Number(match[3] || 0)
    let hours = Number(match[1])

    if (match[4]) {
        if (hours < 1 || hours > 12) return null
        hours = (hours % 12) + (match[4] === 'pm' ? 12 : 0)
    }

    return hours < 24 && minutes < 60 && seconds < 60
        ? { hours, minutes, seconds }
        : null
}

/** Reads a day. Null for a day that doesn't exist. */
function takeDay(
    take: Take,
    now: Date,
    clock: Clock | undefined,
): Day | null | undefined {
    if (take(/ (?:today|bugun) /)) return dayIn(now, 0)
    if (take(/ (?:tomorrow|yarin) /)) return dayIn(now, 1)
    if (take(/ (?:yesterday|dun) /)) return dayIn(now, -1)

    const iso = take(/ (\d{4})-(\d{1,2})-(\d{1,2}) /)
    if (iso) return toDay(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))

    const dotted = take(/ (\d{1,2})\.(\d{1,2})(?:\.(\d{4})|\.)? /)
    if (dotted) {
        const [, date, month, year] = dotted
        // `1.5` alone is a number
        return year || clock
            ? nextDay(now, year, Number(month) - 1, Number(date))
            : null
    }

    const dayFirst = take(/ (\d{1,2})\.? +([a-z]{3,})(?: +(\d{4}))? /)
    if (dayFirst) {
        const [, date, month, year] = dayFirst
        return nextDay(now, year, findMonth(month), Number(date))
    }

    const monthFirst = take(/ ([a-z]{3,}) +(\d{1,2})(?: +(\d{4}))? /)
    if (monthFirst) {
        const [, month, date, year] = monthFirst
        return nextDay(now, year, findMonth(month), Number(date))
    }

    const weekday = take(/ ([a-z]{3,}) /)
    if (!weekday) return

    const index = findWeekday(weekday[1])
    if (index === -1) return null

    const days = (index - now.getDay() + 7) % 7
    return dayIn(now, days || (clock && isOver(now, clock) ? 7 : 0))
}

function isOver(now: Date, { hours, minutes }: Clock) {
    return now.getHours() * 60 + now.getMinutes() > hours * 60 + minutes
}

function dayOf(date: Date): Day {
    return [date.getFullYear(), date.getMonth(), date.getDate()]
}

function dayIn(now: Date, days: number): Day {
    const date = new Date(now)
    date.setDate(date.getDate() + days)
    return dayOf(date)
}

/** The day in the year, or without a year the next one. */
function nextDay(
    now: Date,
    year: string | undefined,
    month: number,
    date: number,
): Day | null {
    if (year) return toDay(Number(year), month, date)

    const day = toDay(now.getFullYear(), month, date)
    return day && new Date(...day) >= new Date(...dayOf(now))
        ? day
        : toDay(now.getFullYear() + 1, month, date)
}

/** Null for a day that doesn't exist, such as February 30. */
function toDay(year: number, month: number, date: number): Day | null {
    const day = new Date(year, month, date)
    return day.getMonth() === month && day.getDate() === date
        ? [year, month, date]
        : null
}
