/** Minutes since midnight, or undefined for something that isn't a time. */
export function parseHour(text: string): number | undefined {
    const match = /^(\d{1,2})[:.](\d{2})$/.exec(text.trim())
    if (!match) return

    const [hours, minutes] = [Number(match[1]), Number(match[2])]
    return hours < 24 && minutes < 60 ? hours * 60 + minutes : undefined
}

/** Whether it is between the two times. The same time twice is the whole day. */
export function isBetween(now: Date, from: string, to: string): boolean {
    const [start, end] = [parseHour(from), parseHour(to)]
    if (start === undefined || end === undefined) return false

    const minute = now.getHours() * 60 + now.getMinutes()
    return start < end
        ? minute >= start && minute < end
        : minute >= start || minute < end
}
